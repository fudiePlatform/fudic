/**
 * Where an upload waits in a Worker (SDD-92 §4.6): in R2, never whole in memory. Each file goes up
 * in parts of 10 MB — one part in memory at a time — and the handler gets a `File` whose bytes stay
 * in R2: its size, name and type without reading anything, its bytes when it reads them. What the
 * request put there goes when it ends, also when it was cancelled half way.
 */

import type { Spool } from '@fudic/http/server';

/** The size of every part but the last: R2 wants them all equal. */
export const PART_SIZE = 10 * 1024 * 1024;

/** What of an R2 object body this reads. */
interface R2Body {
  readonly body: ReadableStream<Uint8Array>;
}

/** What of a multipart upload this uses. */
interface R2Upload {
  uploadPart(part: number, value: Uint8Array): Promise<{ readonly partNumber: number; readonly etag: string }>;
  complete(parts: readonly { readonly partNumber: number; readonly etag: string }[]): Promise<unknown>;
  abort(): Promise<void>;
}

/** What of an R2 bucket binding this uses: `R2Bucket` fits. */
export interface R2BucketLike {
  put(key: string, value: Uint8Array, options?: { readonly httpMetadata?: { readonly contentType?: string } }): Promise<unknown>;
  get(key: string, options?: { readonly range?: { readonly offset: number; readonly length: number } }): Promise<R2Body | null>;
  delete(keys: string | string[]): Promise<void>;
  createMultipartUpload(key: string, options?: { readonly httpMetadata?: { readonly contentType?: string } }): Promise<R2Upload>;
}

/** Where `n` points in a blob of `size`, as `Blob.slice` reads its arguments. */
const at = (n: number | undefined, size: number, fallback: number): number =>
  n === undefined ? fallback : n < 0 ? Math.max(size + n, 0) : Math.min(n, size);

/** A file whose bytes are in R2, from `offset`, `size` of them. */
class R2File extends File {
  readonly #bucket: R2BucketLike;
  readonly #key: string;
  readonly #offset: number;
  readonly #size: number;

  constructor(bucket: R2BucketLike, key: string, offset: number, size: number, name: string, type: string) {
    super([], name, { type });
    this.#bucket = bucket;
    this.#key = key;
    this.#offset = offset;
    this.#size = size;
  }

  override get size(): number {
    return this.#size;
  }

  override stream(): ReadableStream<Uint8Array<ArrayBuffer>> {
    const bucket = this.#bucket;
    const key = this.#key;
    const range = { offset: this.#offset, length: this.#size };
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    return new ReadableStream<Uint8Array<ArrayBuffer>>({
      async pull(controller) {
        if (reader === undefined) {
          if (range.length === 0) {
            controller.close();
            return;
          }
          const object = await bucket.get(key, { range });
          if (object === null) throw new Error(`the upload ${key} is no longer in R2`);
          reader = object.body.getReader();
        }
        const next = await reader.read();
        if (next.done) controller.close();
        else controller.enqueue(next.value as Uint8Array<ArrayBuffer>);
      },
      cancel: (reason) => reader?.cancel(reason),
    });
  }

  override arrayBuffer(): Promise<ArrayBuffer> {
    return new Response(this.stream()).arrayBuffer();
  }

  override async bytes(): Promise<Uint8Array<ArrayBuffer>> {
    return new Uint8Array(await this.arrayBuffer());
  }

  override text(): Promise<string> {
    return new Response(this.stream()).text();
  }

  override slice(start?: number, end?: number, contentType?: string): Blob {
    const from = at(start, this.#size, 0);
    const to = at(end, this.#size, this.#size);
    return new R2File(this.#bucket, this.#key, this.#offset + from, Math.max(to - from, 0), this.name, contentType ?? '');
  }
}

/** The bytes of `stream`, handed over in pieces of exactly `PART_SIZE` (the last one shorter). */
async function inParts(stream: ReadableStream<Uint8Array>, each: (part: Uint8Array, last: boolean) => Promise<void>): Promise<number> {
  const reader = stream.getReader();
  let part = new Uint8Array(PART_SIZE);
  let filled = 0;
  let total = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    let chunk = next.value;
    total += chunk.length;
    while (chunk.length > 0) {
      const taken = Math.min(chunk.length, PART_SIZE - filled);
      part.set(chunk.subarray(0, taken), filled);
      filled += taken;
      chunk = chunk.subarray(taken);
      if (filled === PART_SIZE) {
        await each(part, false);
        part = new Uint8Array(PART_SIZE);
        filled = 0;
      }
    }
  }
  await each(part.subarray(0, filled), true);
  return total;
}

/** A spool of one request, in `bucket`. */
export function r2Spool(bucket: R2BucketLike): Spool {
  const keys: string[] = [];
  const open = new Set<R2Upload>();
  return {
    async put(bytes, meta) {
      const key = `uploads/${crypto.randomUUID()}`;
      keys.push(key);
      const options = { httpMetadata: { contentType: meta.type } };
      let upload: R2Upload | undefined;
      const parts: { partNumber: number; etag: string }[] = [];
      try {
        const size = await inParts(bytes, async (part, last) => {
          // One part and no more: a plain put. Otherwise, a multipart upload, opened at the first.
          if (last && upload === undefined) {
            await bucket.put(key, part, options);
            return;
          }
          if (upload === undefined) {
            upload = await bucket.createMultipartUpload(key, options);
            open.add(upload);
          }
          if (part.length > 0 || parts.length === 0) parts.push(await upload.uploadPart(parts.length + 1, part));
          if (last) {
            await upload.complete(parts);
            open.delete(upload);
          }
        });
        return new R2File(bucket, key, 0, size, meta.name, meta.type);
      } catch (error) {
        if (upload !== undefined) {
          open.delete(upload);
          await upload.abort();
        }
        throw error;
      }
    },
    async release() {
      await Promise.all([...open].map((upload) => upload.abort()));
      open.clear();
      if (keys.length > 0) await bucket.delete(keys.splice(0));
    },
  };
}

/**
 * SDD-92 §4.6, criterion 28: uploads wait in R2, in `workerd` with the R2 Wrangler simulates. Each
 * file goes up in parts of 10 MB, the handler gets a `File` that reads when it is used, and what a
 * request put there is gone when it ends — also when it was cancelled half way.
 */

import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PART_SIZE, r2Spool, type R2BucketLike } from '../../src/worker/r2-spool.js';

/** The real binding, with `list` to see what is left. */
type Bucket = R2BucketLike & { list(): Promise<{ readonly objects: readonly { readonly key: string }[] }> };
const bucket = env['FUDIC_UPLOADS'] as Bucket;

const MB = 1024 * 1024;

/** `size` bytes, the same for the same size: byte `i` is `(i * 31 + 7) % 251`, in chunks of `chunk`. */
function bytes(size: number, chunk = MB, failAt?: number): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (failAt !== undefined && sent >= failAt) {
        controller.error(new Error('the client went away'));
        return;
      }
      if (sent >= size) {
        controller.close();
        return;
      }
      const n = Math.min(chunk, size - sent);
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) out[i] = ((sent + i) * 31 + 7) % 251;
      sent += n;
      controller.enqueue(out);
    },
  });
}

/** The SHA-256 of a stream, read without holding it. */
async function sha(stream: ReadableStream<Uint8Array>): Promise<string> {
  const digest = new crypto.DigestStream('SHA-256');
  await stream.pipeTo(digest);
  return [...new Uint8Array(await digest.digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const left = async (): Promise<readonly string[]> => (await bucket.list()).objects.map((o) => o.key);

afterEach(async () => {
  const keys = await left();
  if (keys.length > 0) await bucket.delete([...keys]);
});

describe('r2Spool', () => {
  it('a small file: one put; size, name and type without reading; its bytes when read', async () => {
    const spool = r2Spool(bucket);
    const put = vi.spyOn(bucket, 'put');
    const file = await spool.put(new Blob(['hola, mundo']).stream(), { name: 'a.txt', type: 'text/plain' });
    expect(put).toHaveBeenCalledOnce();
    put.mockRestore();
    expect(file).toBeInstanceOf(File);
    expect([file.size, file.name, file.type]).toEqual([11, 'a.txt', 'text/plain']);
    expect(await file.text()).toBe('hola, mundo');
    expect(new TextDecoder().decode(await file.arrayBuffer())).toBe('hola, mundo');
    expect(new TextDecoder().decode(await file.bytes())).toBe('hola, mundo');
    expect(await new Response(file.stream()).text()).toBe('hola, mundo');
    expect((await left()).length).toBe(1);
    await spool.release();
    expect(await left()).toEqual([]);
  });

  it('an empty file', async () => {
    const spool = r2Spool(bucket);
    const file = await spool.put(new Blob([]).stream(), { name: 'e', type: '' });
    expect(file.size).toBe(0);
    expect(await file.text()).toBe('');
    await spool.release();
  });

  it('25 MB in three parts of a multipart upload; slices read their range, as Blob.slice', async () => {
    const spool = r2Spool(bucket);
    const multipart = vi.spyOn(bucket, 'createMultipartUpload');
    const size = 25 * MB + 3;
    const file = await spool.put(bytes(size, 3 * MB + 1), { name: 'big.bin', type: 'application/octet-stream' });
    expect(multipart).toHaveBeenCalledOnce();
    multipart.mockRestore();
    expect(file.size).toBe(size);
    expect(await sha(file.stream())).toBe(await sha(bytes(size)));
    const byte = (i: number): number => (i * 31 + 7) % 251;
    const middle = file.slice(PART_SIZE - 2, PART_SIZE + 2, 'x/y');
    expect(middle.size).toBe(4);
    expect(middle.type).toBe('x/y');
    expect([...new Uint8Array(await middle.arrayBuffer())]).toEqual([0, 1, 2, 3].map((k) => byte(PART_SIZE - 2 + k)));
    // Negative ends count from the end; a slice of a slice keeps its offset.
    const tail = file.slice(-3);
    expect([...new Uint8Array(await tail.arrayBuffer())]).toEqual([3, 2, 1].map((k) => byte(size - k)));
    expect([...new Uint8Array(await tail.slice(1).arrayBuffer())]).toEqual([2, 1].map((k) => byte(size - k)));
    expect(file.slice(-size * 2, 2).size).toBe(2);
    expect(file.slice(size + 5).size).toBe(0);
    expect(file.slice(10, 5).size).toBe(0);
    // A slice of nothing reads nothing.
    const get = vi.spyOn(bucket, 'get');
    expect(await file.slice(4, 4).text()).toBe('');
    expect(get).not.toHaveBeenCalled();
    get.mockRestore();
    await spool.release();
    expect(await left()).toEqual([]);
  });

  it('an exact multiple of the part: no empty last part', async () => {
    const spool = r2Spool(bucket);
    const file = await spool.put(bytes(2 * PART_SIZE), { name: 'two', type: '' });
    expect(file.size).toBe(2 * PART_SIZE);
    expect(await sha(file.stream())).toBe(await sha(bytes(2 * PART_SIZE)));
    await spool.release();
  });

  it('criterion 28: 200 MB arrive as a File with its size and its hash, and the bucket is empty after', async () => {
    const spool = r2Spool(bucket);
    const size = 200 * MB;
    const file = await spool.put(bytes(size), { name: 'video.mp4', type: 'video/mp4' });
    expect(file.size).toBe(size);
    expect(await sha(file.stream())).toBe(await sha(bytes(size)));
    await spool.release();
    expect(await left()).toEqual([]);
  }, 300_000);

  it('criterion 28: cancelled half way, the upload is aborted and the bucket is empty', async () => {
    const spool = r2Spool(bucket);
    const aborts: unknown[] = [];
    const create = bucket.createMultipartUpload.bind(bucket);
    const spy = vi.spyOn(bucket, 'createMultipartUpload').mockImplementation(async (key, options) => {
      const upload = await create(key, options);
      const abort = upload.abort.bind(upload);
      return Object.assign(upload, { abort: () => (aborts.push(key), abort()) });
    });
    await expect(spool.put(bytes(30 * MB, MB, 15 * MB), { name: 'x', type: '' })).rejects.toThrow('the client went away');
    expect(aborts).toHaveLength(1);
    spy.mockRestore();
    // Before the first part filled, nothing was opened: nothing to abort.
    await expect(spool.put(bytes(30 * MB, MB, 2 * MB), { name: 'y', type: '' })).rejects.toThrow('the client went away');
    await spool.release();
    expect(await left()).toEqual([]);
  });

  it('release aborts an upload still open, deletes once, and twice is nothing', async () => {
    const spool = r2Spool(bucket);
    let opened: { abort(): Promise<void> } | undefined;
    const aborted = vi.fn();
    const create = bucket.createMultipartUpload.bind(bucket);
    vi.spyOn(bucket, 'createMultipartUpload').mockImplementation(async (key, options) => {
      const upload = await create(key, options);
      const abort = upload.abort.bind(upload);
      const wrapped = Object.assign(upload, { abort: () => (aborted(), abort()) });
      opened = wrapped;
      return wrapped;
    });
    // A put still running: its first part is up, the rest has not come.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let sent = 0;
    const slow = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (sent >= PART_SIZE + MB) {
          await gate;
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(MB));
        sent += MB;
      },
    });
    const running = spool.put(slow, { name: 'slow', type: '' });
    await vi.waitFor(() => expect(opened).toBeDefined());
    await spool.release();
    expect(aborted).toHaveBeenCalledOnce();
    release();
    await running.catch(() => undefined);
    vi.restoreAllMocks();
    const del = vi.spyOn(bucket, 'delete');
    await spool.release();
    expect(del).not.toHaveBeenCalled();
    del.mockRestore();
  });

  it('a file whose object is gone errors when read; a stream cancelled lets go of R2', async () => {
    const spool = r2Spool(bucket);
    const file = await spool.put(bytes(3 * MB), { name: 'gone', type: '' });
    const reader = file.stream().getReader();
    expect((await reader.read()).done).toBe(false);
    await reader.cancel('enough');
    await spool.release();
    await expect(file.text()).rejects.toThrow(/no longer in R2/u);
    // Cancelled before reading anything: nothing to let go of.
    await file.stream().cancel('never mind');
  });

  it('nothing put: release deletes nothing', async () => {
    const del = vi.spyOn(bucket, 'delete');
    await r2Spool(bucket).release();
    expect(del).not.toHaveBeenCalled();
    del.mockRestore();
  });
});

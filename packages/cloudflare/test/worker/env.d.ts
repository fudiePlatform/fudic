/** What the tests that run in `workerd` read of it, without the whole of Cloudflare's types. */

declare module 'cloudflare:workers' {
  export const env: Record<string, unknown>;
}

/** workerd's streaming digest: the hash of what is written to it, at `digest`. */
declare class DigestStream extends WritableStream<Uint8Array> {
  constructor(algorithm: string);
  readonly digest: Promise<ArrayBuffer>;
}

interface Crypto {
  readonly DigestStream: typeof DigestStream;
}

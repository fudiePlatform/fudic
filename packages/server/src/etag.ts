/**
 * Whether a request's `If-None-Match` names `etag`. A `GET` compares weakly (RFC 9110 §13.1.2):
 * `W/"x"` and `"x"` are the same, as a compressing host turns one into the other.
 */
export function noneMatch(header: string | null, etag: string): boolean {
  if (header === null) return false;
  const bare = (tag: string): string => tag.trim().replace(/^W\//u, '');
  return header.split(',').some((tag) => tag.trim() === '*' || bare(tag) === bare(etag));
}

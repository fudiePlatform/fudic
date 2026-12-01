/**
 * What comes back from a call, as a value or as the error it was on the server (SDD-56 §4.7,
 * step 4; SDD-67 §4.1, step 5). Both are read with the function's own format; a problem in JSON
 * is read too, without its codec, since a URL that names no function answers in JSON to whoever
 * asks for it.
 */

import { CODE_HEADER, HttpError, Redirect, ValidationError, type Problem } from '../errors.js';
import { markHtml } from '../wire/html.js';
import type { Ty } from '../wire/ty.js';
import type { Wire } from '../wire/wire.js';
import type { Download } from './download.js';

/** What `decode` needs of a function. */
export interface Returns {
  readonly wire: Wire;
  readonly returns?: Ty;
  /** The text of each `fails` code in the language of the page (SDD-74): what a problem with that code says. */
  readonly fails?: Readonly<Record<string, string>>;
  /** Present only when `->` reaches a `file`: how the files of the value are read (`http/files`). */
  readonly download?: Download;
}

const JSON_PROBLEM = 'application/problem+json';

/** The same class the server threw, rebuilt from the `Problem` it sent. */
export function fromProblem(problem: Problem): HttpError {
  if (problem.status === 422) return new ValidationError(problem);
  if (problem.location !== undefined && problem.status >= 300 && problem.status < 400) {
    return new Redirect({ ...problem, location: problem.location });
  }
  return new HttpError(problem);
}

const bytesOf = async (response: Response): Promise<Uint8Array> => new Uint8Array(await response.arrayBuffer());

/** A 2xx is the value (`undefined` for a 204 or a function without `->`); anything else is thrown. */
export async function decode(response: Response, spec: Returns): Promise<unknown> {
  if (response.ok) {
    if (response.status === 204 || spec.returns === undefined) return undefined;
    // `-> file`, or a value that carries files (SDD-81 §3.3).
    const withFiles = spec.download?.read(response, spec.returns, spec.wire);
    if (withFiles !== undefined) return withFiles;
    // What the contract calls `html` reaches the page marked, as the data of a `load` does (hallazgo 40).
    return markHtml(spec.returns, spec.wire.decodeValue(spec.returns, await bytesOf(response)));
  }
  const problem = await problemOf(response, spec.wire);
  // The server names the failure by its code; the words are the page's, in its language.
  const code = response.headers.get(CODE_HEADER) ?? undefined;
  const text = code !== undefined && spec.fails !== undefined && Object.hasOwn(spec.fails, code) ? spec.fails[code] : undefined;
  const coded = code === undefined ? problem : { ...problem, code };
  throw fromProblem(text === undefined ? coded : { ...coded, detail: text });
}

/** The body of a failed response by its type, or a `Problem` made of its status when it is neither. */
async function problemOf(response: Response, wire: Wire): Promise<Problem> {
  const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim();
  try {
    if (type === wire.problemType) return wire.decodeProblem(await bytesOf(response));
    if (type === JSON_PROBLEM) return (await response.json()) as Problem;
  } catch {
    // A body that says it is a problem and is not one: as if it carried nothing.
  }
  return { status: response.status, title: response.statusText };
}

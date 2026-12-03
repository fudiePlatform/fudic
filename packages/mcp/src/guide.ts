/**
 * The guide: one markdown file per topic, published with the package, and every fudic code as a
 * topic of its own, read from the diagnostics catalogue.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FUD1403, type FudDiagnostic } from '@fudic/diagnostics';
import { explain } from '@fudic/diagnostics/explain';

export const TOPICS = ['overview', 'workflow', 'components', 'pages', 'view', 'fudapi', 'fudspec', 'testing', 'html-css', 'config'] as const;

export type Topic = (typeof TOPICS)[number];

/** `guide/` sits beside `src/` in the workspace and beside `dist/` once built. */
export function guideDir(from: string = import.meta.url): string {
  return fileURLToPath(new URL('../guide/', from));
}

/** What a guide answer carries besides the common fields. */
export interface GuidePage {
  readonly topic: string;
  /** The topics, and the sections of a topic (`components#events`), that say more about it. */
  readonly related: readonly string[];
  readonly body: string;
  /** For a topic or a section of it: the sections of the topic, to ask for one of them. */
  readonly sections?: readonly { readonly name: string; readonly summary: string }[];
  /** For a code: its parts, as the catalogue splits them. */
  readonly title?: string;
  readonly severity?: string;
  readonly why?: string;
  readonly fix?: string;
  readonly replacedBy?: string;
}

export type GuideResult = { readonly page: GuidePage } | { readonly error: FudDiagnostic };

/** A section of a topic: a `##` or `###` heading and what follows, up to the next heading of its level or above. */
export interface GuideSection {
  /** What `topic#name` asks for: the heading in lower case, its words joined by `-`. */
  readonly name: string;
  /** Its first sentence: what a model reads to choose it. */
  readonly summary: string;
  /** The heading and its text. */
  readonly text: string;
}

/** The name of a heading: `Instead of… (React habits)` is `instead-of-react-habits`. */
export function sectionName(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-|-$/gu, '');
}

/** The most a summary keeps. */
const SUMMARY_LENGTH = 140;

/**
 * The first sentence of the first paragraph of prose — not a code block, a table or a heading —,
 * without its bold: up to its first `. ` outside backticks. None: the heading says it all.
 */
function firstSentence(text: string): string {
  const prose = text
    .replace(/```[\s\S]*?```/gu, '')
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.trim())
    .find((paragraph) => paragraph !== '' && !paragraph.startsWith('|') && !paragraph.startsWith('#'));
  if (prose === undefined) return '';
  const flat = prose.replace(/^(\d+\.|-) /u, '').replace(/\*\*/gu, '').replace(/\s+/gu, ' ');
  let quoted = false;
  let end = flat.length;
  for (let i = 0; i < flat.length; i += 1) {
    if (flat[i] === '`') quoted = !quoted;
    else if (!quoted && flat[i] === '.' && (flat[i + 1] === ' ' || i + 1 === flat.length)) {
      end = i + 1;
      break;
    }
  }
  const sentence = flat.slice(0, end);
  return sentence.length > SUMMARY_LENGTH ? `${sentence.slice(0, SUMMARY_LENGTH - 1)}…` : sentence;
}

/** The sections of a topic's body, in order; a heading inside a code block is not one. */
export function sectionsOf(body: string): readonly GuideSection[] {
  const lines = body.split('\n');
  const headings: { readonly at: number; readonly level: number; readonly title: string }[] = [];
  let fenced = false;
  lines.forEach((line, at) => {
    if (line.startsWith('```')) fenced = !fenced;
    const match = fenced ? null : /^(#{2,3}) (.+)$/u.exec(line);
    if (match !== null) headings.push({ at, level: match[1]!.length, title: match[2]! });
  });
  return headings.map((heading, i) => {
    const end = headings.slice(i + 1).find((h) => h.level <= heading.level)?.at ?? lines.length;
    return {
      name: sectionName(heading.title),
      summary: firstSentence(lines.slice(heading.at + 1, end).join('\n')),
      text: lines.slice(heading.at, end).join('\n').trimEnd(),
    };
  });
}

const isTopic = (topic: string): topic is Topic => (TOPICS as readonly string[]).includes(topic);

export class Guide {
  readonly #dir: string;
  readonly #bodies = new Map<Topic, string>();

  constructor(dir: string = guideDir()) {
    this.#dir = dir;
  }

  #body(topic: Topic): string {
    let body = this.#bodies.get(topic);
    if (body === undefined) {
      body = readFileSync(`${this.#dir}${topic}.md`, 'utf8').replace(/\r\n/gu, '\n');
      this.#bodies.set(topic, body);
    }
    return body;
  }

  /** The topics whose text names `word`, in the order of the list. */
  #naming(word: string, except?: Topic): readonly Topic[] {
    return TOPICS.filter((t) => t !== except && this.#body(t).includes(word));
  }

  /** What a text names between backticks: the topics and the sections of a topic, but not `own`. */
  #related(text: string, own: string): readonly string[] {
    const topics = TOPICS.filter((t) => t !== own && text.includes(`\`${t}\``));
    const sections = [...text.matchAll(/`([a-z-]+#[a-z0-9-]+)`/gu)].map((m) => m[1]!).filter((ref) => ref !== own);
    return [...topics, ...new Set(sections)];
  }

  read(asked: string): GuideResult {
    const topic = asked.trim();
    const lower = topic.toLowerCase();
    const [name, section] = lower.split('#', 2) as [string, string | undefined];
    if (isTopic(name)) {
      const body = this.#body(name);
      const sections = sectionsOf(body);
      const listed = sections.map((s) => ({ name: s.name, summary: s.summary }));
      if (section === undefined) return { page: { topic: name, related: this.#related(body, name), body, sections: listed } };
      const found = sections.find((s) => s.name === section);
      if (found === undefined) return { error: FUD1403({ topic, topics: sections.map((s) => `${name}#${s.name}`) }) };
      const own = `${name}#${found.name}`;
      return { page: { topic: own, related: this.#related(found.text, own), body: `# ${name}\n\n${found.text}\n`, sections: listed } };
    }
    const code = topic.toUpperCase();
    if (/^TS\d+$/u.test(code)) {
      return {
        page: {
          topic: code,
          related: [],
          body: `${code} is a TypeScript error, not a fudic one: it has no explanation of its own. Its message says what is wrong, and its position is already in the .fud file.`,
        },
      };
    }
    const explained = /^FUD\d{4}$/u.test(code) ? explain(code) : undefined;
    if (explained === undefined) return { error: FUD1403({ topic, topics: TOPICS }) };
    const closing = explained.fix !== undefined ? `**Fix:** ${explained.fix}` : `**Replaced by:** ${explained.replacedBy ?? ''}`;
    return {
      page: {
        topic: code,
        related: this.#naming(code),
        body: `# ${code} — ${explained.title}\n**${explained.severity}**\n\n${explained.why}\n\n${closing}\n`,
        title: explained.title,
        severity: explained.severity,
        why: explained.why,
        ...(explained.fix !== undefined ? { fix: explained.fix } : {}),
        ...(explained.replacedBy !== undefined ? { replacedBy: explained.replacedBy } : {}),
      },
    };
  }
}

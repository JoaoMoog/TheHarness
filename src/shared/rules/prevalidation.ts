import type { FindingSection } from '../domain';
import type { PrevalidationAnswer, PrevalidationInput } from '../engine/services';
import { cleanText, compact, isRecord, jsonIn } from './answers';
import { redactSecrets } from './redact';

/**
 * What the AI answered after reading a task's code, checked before anything
 * shows it: a repository it names must be one it was given, a path must be a
 * plain path inside it, a note must be one it was sent, and anything that
 * looks like a secret it may have read in the code is taken out.
 */

const MAX_UNDERSTANDING = 1500;
const MAX_FINDING = 600;
const MAX_WHY = 300;
const MAX_PATH = 300;
const MAX_FINDINGS = 30;

const SECTIONS: readonly FindingSection[] = ['where', 'changes', 'questions', 'risks'];
const SIZES = ['small', 'medium', 'large'] as const;
const CONFIDENCES = ['low', 'medium', 'high'] as const;

const oneOf = <T extends string>(value: unknown, options: readonly T[]): T | undefined =>
  options.includes(value as T) ? (value as T) : undefined;

/** A path inside a repository, with forward slashes. Anything that could point outside it is dropped. */
export function plainRepositoryPath(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const path = value
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^\.\//, '');
  if (!path || path.length > MAX_PATH) return undefined;
  // Absolute, with a drive letter, or going up a folder: not a path inside the repository.
  if (path.startsWith('/') || /^[a-z]:/i.test(path) || path.split('/').includes('..')) return undefined;
  if (/[\u0000-\u001f]/.test(path)) return undefined;
  return path;
}

/** The answer, checked; `null` when it cannot be read at all. Credits and model come from the session, not from the answer. */
export function readPrevalidationAnswer(
  raw: unknown,
  input: Pick<PrevalidationInput, 'repositories' | 'notes'>,
): Omit<PrevalidationAnswer, 'credits' | 'model'> | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const said = (value: unknown, max: number): string => redactSecrets(cleanText(value, max));
  const understanding = said(answer['understanding'], MAX_UNDERSTANDING);
  if (!understanding) return null;

  const repositories = new Set(input.repositories.map((repository) => repository.name));
  const notes = new Set(input.notes.map((note) => note.id));
  const findings = (Array.isArray(answer['findings']) ? answer['findings'] : [])
    .flatMap((finding): PrevalidationAnswer['findings'] => {
      if (!isRecord(finding)) return [];
      const section = oneOf(finding['section'], SECTIONS);
      const text = said(finding['text'], MAX_FINDING);
      if (!section || !text) return [];
      const repository = typeof finding['repository'] === 'string' && repositories.has(finding['repository']) ? finding['repository'] : undefined;
      return [compact({ section, text, repository, path: plainRepositoryPath(finding['path']) })];
    })
    .slice(0, MAX_FINDINGS);

  return {
    understanding,
    size: oneOf(answer['size'], SIZES) ?? 'medium',
    sizeWhy: said(answer['sizeWhy'], MAX_WHY),
    // Not saying how sure it is counts as not very sure.
    confidence: oneOf(answer['confidence'], CONFIDENCES) ?? 'low',
    findings,
    usedNoteIds: (Array.isArray(answer['usedNoteIds']) ? answer['usedNoteIds'] : []).filter(
      (id): id is string => typeof id === 'string' && notes.has(id),
    ),
  };
}

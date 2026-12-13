import type { Snapshot } from '../snapshot';
import type { BrainNote, NoteKind } from '../model';
import { t } from '../../presentation/textos';
import { systemSummary } from './brain-search';

/**
 * As páginas que o app escreve na pasta do Cérebro para quem abrir: o que é a
 * pasta, e todas as notas em uso, por sistema. Elas não dizem nada que mude
 * sozinho (nada de contagem de usos, nada de datas), então só são escritas de
 * novo quando as notas mudam.
 */

const KIND_ORDER: readonly NoteKind[] = ['where', 'how-it-works', 'how-to', 'careful', 'who', 'preference'];
const LONGEST = 140;

/** A primeira linha da nota, curta. */
function line(note: BrainNote): string {
  const first = note.text.split('\n').find((each) => each.trim())?.trim() ?? '';
  const short = first.length > LONGEST ? `${first.slice(0, LONGEST - 1).trimEnd()}…` : first;
  return `${t.brain.kinds[note.kind]}: ${short} \`${note.id}\``;
}

const byKind = (a: BrainNote, b: BrainNote): number =>
  KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.text.localeCompare(b.text, 'pt-BR');

function readme(snapshot: Pick<Snapshot, 'brain' | 'systems'>): string {
  const words = t.brain.readme;
  const lines = [`# ${words.title}`, '', words.intro, '', ...words.rules.map((rule) => `- ${rule}`), ''];
  const active = snapshot.brain.filter((note) => note.status === 'active');
  lines.push(`## ${words.active(active.length)}`, '');
  if (active.length === 0) lines.push(words.none, '');
  const named = new Map(snapshot.systems.map((system) => [system.id, system.name]));
  const groups = new Map<string, BrainNote[]>();
  for (const note of active) {
    const group = note.systemId ? (named.get(note.systemId) ?? note.systemId) : '';
    groups.set(group, [...(groups.get(group) ?? []), note]);
  }
  const order = [...groups.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, 'pt-BR')));
  for (const group of order) {
    lines.push(`### ${group || words.everySystem}`, '', ...groups.get(group)!.sort(byKind).map((note) => `- ${line(note)}`), '');
  }

  const review = snapshot.brain.filter((note) => note.status === 'review');
  if (review.length > 0) {
    lines.push(`## ${words.review(review.length)}`, '');
    for (const note of review.sort(byKind)) {
      const why =
        note.review?.why === 'conflict'
          ? words.conflict(note.review.with)
          : note.review?.why === 'missing-path'
            ? words.missingPath(note.review.path)
            : note.review?.why === 'suggested'
              ? words.suggested(note.review.agent)
              : '';
      lines.push(`- ${line(note)}${why ? ` (${why})` : ''}`);
    }
    lines.push('');
  }

  const archived = snapshot.brain.filter((note) => note.status === 'archived').length;
  const replaced = snapshot.brain.filter((note) => note.status === 'replaced').length;
  if (archived + replaced > 0) {
    lines.push(`## ${words.resting}`, '');
    if (archived > 0) lines.push(`- ${words.archived(archived)}`);
    if (replaced > 0) lines.push(`- ${words.replaced(replaced)}`);
    lines.push('');
  }
  return lines.join('\n');
}

/** A página de um sistema: o resumo, que vai com todo pedido do sistema, e depois todas as notas dele em uso. */
function systemPage(snapshot: Pick<Snapshot, 'brain' | 'systems'>, systemId: string, name: string): string {
  const words = t.brain.readme;
  const active = snapshot.brain.filter((note) => note.status === 'active' && note.systemId === systemId).sort(byKind);
  const summary = systemSummary(snapshot.brain, systemId);
  return [
    `# ${name}`,
    '',
    ...(summary.length > 0 ? [words.summary, '', ...summary.map((note) => `- ${line(note)}`), ''] : []),
    `## ${words.systemAll(active.length)}`,
    '',
    ...(active.length > 0 ? active.map((note) => `- ${line(note)}`) : [words.none]),
    '',
  ].join('\n');
}

export function brainPages(snapshot: Pick<Snapshot, 'brain' | 'systems'>): BrainPage[] {
  const withNotes = snapshot.systems.filter((system) => snapshot.brain.some((note) => note.systemId === system.id));
  return [
    { path: 'LEIA-ME.md', text: readme(snapshot) },
    ...withNotes.map((system) => ({ path: `sistemas/${system.id}.md`, text: systemPage(snapshot, system.id, system.name) })),
  ];
}

/** Uma página que o app escreve para as pessoas lerem na pasta: o índice, o resumo de um sistema. */
export interface BrainPage {
  /** Para onde ela vai, dentro da pasta do Cérebro: "LEIA-ME.md", "sistemas/portal.md". */
  path: string;
  text: string;
}

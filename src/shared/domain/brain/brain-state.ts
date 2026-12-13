import type { Snapshot } from '../snapshot';
import type { NoteInput, ReviewChoice } from '../../contracts/api';
import type { BrainAction, BrainActor, BrainEvent, BrainNote, BrainNoteFile, Finding, FindingVerdict, NoteKind, NoteReview, NoteSource, NoteTrust, Task } from '../model';
import type { RememberIdea } from './brain-judge';
import { newestFirst, withoutWords } from './journal';
import type { BrainOutside } from './journal';
import { compact } from '../checkin/answers';
import { KIND_OF_SECTION } from './brain';
import { faithful } from './brain-ai';
import type { PairToCheck, PairVerdict } from './brain-ai';
import { fileOf } from './brain-file';
import { sayTheSame } from './brain-search';
import { TRUST_ORDER, judge } from './brain-judge';
import type { Candidate, DiscardReason } from './brain-judge';
import { t } from '../../presentation/textos';
import { changeTask } from '../connections/connected-state';
import type { ChangeContext, Changed } from '../tasks/transitions';

/**
 * As mudanças no segundo cérebro, e o diário dele. Cada mudança diz quem a fez
 * (a pessoa, ou um dos agentes) e por quê, e guarda a nota como ela estava, para
 * poder ser desfeita; uma nota removida também tira as palavras dela do diário.
 */

/** Por quanto tempo o diário fica na tela: o que o segundo cérebro aprendeu nesta semana, e como desfazer. */
export const LOG_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** O momento mais antigo que a tela ainda mostra. */
export const logSince = (now: string): string => new Date(new Date(now).getTime() - LOG_DAYS * DAY_MS).toISOString();

/** Uma linha do diário. */
export function brainEvent(
  context: ChangeContext,
  action: BrainAction,
  by: BrainActor,
  why: string,
  extra: Omit<Partial<BrainEvent>, 'id' | 'at' | 'action' | 'by' | 'why'> = {},
): BrainEvent {
  return compact({ id: context.newId('be'), at: context.now, action, by, why, ...extra });
}

/** Põe linhas no diário da tela, as mais novas primeiro, largando as que têm mais de uma semana. */
export function logged(snapshot: Snapshot, events: readonly BrainEvent[], now: string): Snapshot {
  if (events.length === 0) return snapshot;
  const since = logSince(now);
  return { ...snapshot, brainLog: [...events, ...snapshot.brainLog].filter((event) => event.at >= since).sort(newestFirst) };
}

/** O diário da tela sem as palavras de uma nota: ela foi removida. */
export function forgetWords(log: readonly BrainEvent[], noteId: string): BrainEvent[] {
  return log.map((event) => (event.noteId === noteId && (event.before || event.after || event.text) ? withoutWords(event) : event));
}

/** Uma nota a partir do arquivo dela, com as contagens que ela já tinha. */
export function withCounts(file: BrainNoteFile, had?: Partial<Pick<BrainNote, 'uses' | 'lastUsedAt' | 'checkedAt' | 'goodUses' | 'apart'>>): BrainNote {
  return compact<BrainNote>({ ...file, uses: had?.uses ?? 0, lastUsedAt: had?.lastUsedAt, checkedAt: had?.checkedAt, goodUses: had?.goodUses, apart: had?.apart });
}

const sameFile = (a: BrainNote, b: BrainNoteFile): boolean => JSON.stringify(fileOf(a)) === JSON.stringify(b);

/** Põe uma nota no cérebro, no lugar da que tem o mesmo id, se houver uma. */
export function putNote(snapshot: Snapshot, note: BrainNote): Snapshot {
  const had = snapshot.brain.some((each) => each.id === note.id);
  return { ...snapshot, brain: had ? snapshot.brain.map((each) => (each.id === note.id ? note : each)) : [note, ...snapshot.brain] };
}

/**
 * Esquece uma nota: o arquivo dela vai embora, e as palavras dela saem do diário.
 * O achado de onde ela veio guarda o que a pessoa disse, sem a ligação.
 */
export function removeNote(snapshot: Snapshot, noteId: string): Snapshot {
  if (!snapshot.brain.some((note) => note.id === noteId)) return snapshot;
  return {
    ...snapshot,
    brain: snapshot.brain.filter((note) => note.id !== noteId),
    brainLog: forgetWords(snapshot.brainLog, noteId),
    tasks: snapshot.tasks.map((task) =>
      task.prevalidation?.findings.some((finding) => finding.noteId === noteId)
        ? {
            ...task,
            prevalidation: {
              ...task.prevalidation,
              findings: task.prevalidation.findings.map((finding) => (finding.noteId === noteId ? { ...finding, noteId: undefined } : finding)),
            },
          }
        : task,
    ),
  };
}

/** A pessoa remove uma nota no app. */
export function forgetNote(snapshot: Snapshot, noteId: string, context: ChangeContext, why: string = t.brain.log.removed): Snapshot {
  if (!snapshot.brain.some((note) => note.id === noteId)) return snapshot;
  return logged(removeNote(snapshot, noteId), [brainEvent(context, 'removed', 'person', why, { noteId })], context.now);
}

/** As palavras que um veredito traz, que viram uma nota. */
const wordsOf = (verdict: FindingVerdict | null): string | null =>
  verdict?.kind === 'wrong' ? verdict.correction.trim() : verdict?.kind === 'answered' ? verdict.answer.trim() : null;

/**
 * O que a pessoa diz sobre um achado. Uma correção, ou a resposta a uma das
 * perguntas da IA, vira uma nota (ou muda a nota que ela já virou); qualquer
 * outra coisa desfaz essa nota.
 */
export function judgeFinding(
  snapshot: Snapshot,
  taskId: string,
  findingId: string,
  verdict: FindingVerdict | null,
  context: ChangeContext,
): Changed<BrainNote | undefined> {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  const finding = task?.prevalidation?.findings.find((candidate) => candidate.id === findingId);
  if (!task?.prevalidation || !finding) throw new Error(`Unknown finding "${findingId}".`);

  const words = wordsOf(verdict);
  let next = snapshot;
  let note: BrainNote | undefined;
  const events: BrainEvent[] = [];
  if (words) {
    const repositoryIds = snapshot.repositories
      .filter((repository) => finding.repository && repository.name.toLowerCase() === finding.repository.toLowerCase())
      .map((repository) => repository.id);
    const existing = finding.noteId ? snapshot.brain.find((candidate) => candidate.id === finding.noteId) : undefined;
    const source: NoteSource = { kind: verdict?.kind === 'answered' ? 'answer' : 'correction', taskId, findingId, said: finding.text };
    note = existing
      ? { ...existing, text: words, source, trust: 'high', updatedAt: context.now }
      : {
          id: context.newId('nt'),
          text: words,
          kind: KIND_OF_SECTION[finding.section],
          systemId: task.systemId,
          repositoryIds,
          paths: finding.path ? [finding.path] : [],
          source,
          trust: 'high',
          status: 'active',
          createdAt: context.now,
          updatedAt: context.now,
          uses: 0,
        };
    next = putNote(next, note);
    const why = verdict?.kind === 'answered' ? t.brain.log.answered : t.brain.log.corrected;
    events.push(
      existing
        ? brainEvent(context, 'edited', 'person', why, { noteId: note.id, before: fileOf(existing), after: fileOf(note) })
        : brainEvent(context, 'added', 'person', why, { noteId: note.id, after: fileOf(note) }),
    );
  } else if (finding.noteId && snapshot.brain.some((candidate) => candidate.id === finding.noteId)) {
    next = removeNote(next, finding.noteId);
    events.push(brainEvent(context, 'removed', 'person', t.brain.log.takenBack, { noteId: finding.noteId }));
  }

  const findings = task.prevalidation.findings.map(
    (candidate): Finding => (candidate.id === findingId ? { ...candidate, verdict: verdict ?? undefined, noteId: note?.id } : candidate),
  );
  next = changeTask(next, taskId, (current) => ({ ...current, prevalidation: { ...current.prevalidation!, findings } }));
  next = weighUsedNotes(next, task.prevalidation.usedNoteIds, verdict, context);
  return { snapshot: logged(next, events, context.now), result: note };
}

/**
 * O que um veredito sobre um achado diz das notas que foram junto com o pedido.
 * "Está certo" as confirma. "Não é isso" impede que as que ainda não têm
 * confiança contem este uso como bom: elas começam a contar de novo.
 */
function weighUsedNotes(snapshot: Snapshot, usedNoteIds: readonly string[], verdict: FindingVerdict | null, context: ChangeContext): Snapshot {
  if (usedNoteIds.length === 0 || (verdict?.kind !== 'right' && verdict?.kind !== 'wrong')) return snapshot;
  const used = new Set(usedNoteIds);
  return {
    ...snapshot,
    brain: snapshot.brain.map((note) => {
      if (!used.has(note.id)) return note;
      if (verdict.kind === 'right') return { ...note, checkedAt: context.now };
      return note.trust === 'high' || !note.goodUses ? note : { ...note, goodUses: 0 };
    }),
  };
}

/** A pessoa escreve uma nota, ou muda uma. */
export function saveNote(snapshot: Snapshot, input: NoteInput, context: ChangeContext): Changed<BrainNote> {
  const text = input.text.trim();
  if (!text) throw new Error('A note needs some text.');
  const existing = input.id ? snapshot.brain.find((note) => note.id === input.id) : undefined;
  if (input.id && !existing) throw new Error(`Unknown note "${input.id}".`);
  // Seja o que for que a nota dizia antes, quem a escreve agora responde por ela; uma nota que esperava pela pessoa fica resolvida.
  const note: BrainNote = existing
    ? compact({
        ...existing,
        text,
        kind: input.kind ?? existing.kind,
        systemId: input.systemId,
        repositoryIds: input.repositoryIds ?? existing.repositoryIds,
        paths: input.paths ?? existing.paths,
        trust: 'high',
        status: existing.status === 'review' ? 'active' : existing.status,
        review: undefined,
        updatedAt: context.now,
      })
    : {
        id: context.newId('nt'),
        text,
        kind: input.kind ?? 'how-it-works',
        systemId: input.systemId,
        repositoryIds: input.repositoryIds ?? [],
        paths: input.paths ?? [],
        source: { kind: 'taught' },
        trust: 'high',
        status: 'active',
        createdAt: context.now,
        updatedAt: context.now,
        uses: 0,
      };
  const event = existing
    ? brainEvent(context, 'edited', 'person', t.brain.log.edited, { noteId: note.id, before: fileOf(existing), after: fileOf(note) })
    : brainEvent(context, 'added', 'person', t.brain.log.taught, { noteId: note.id, after: fileOf(note) });
  return { snapshot: logged(putNote(snapshot, note), [event], context.now), result: note };
}

/** Diz quais arquivos da pasta do cérebro não podem ser lidos, ou para de dizer. */
export function withUnreadable(snapshot: Snapshot, files: readonly string[]): Snapshot {
  const others = snapshot.problems.filter((problem) => problem.kind !== 'brain-unreadable');
  const problems = files.length > 0 ? [...others, { kind: 'brain-unreadable' as const, files: [...files].sort() }] : others;
  return JSON.stringify(problems) === JSON.stringify(snapshot.problems) ? snapshot : { ...snapshot, problems };
}

/**
 * O que a pessoa mudou na pasta do cérebro, fora do app. É da pessoa: o arquivo
 * diz o que a nota é agora.
 */
export function brainFromOutside(snapshot: Snapshot, outside: BrainOutside, context: ChangeContext): Snapshot {
  let next = snapshot;
  const events: BrainEvent[] = [];
  for (const file of outside.notes) {
    const had = next.brain.find((note) => note.id === file.id);
    if (had && sameFile(had, file)) continue;
    next = putNote(next, withCounts(file, had));
    events.push(
      had
        ? brainEvent(context, 'edited', 'person', t.brain.log.editedFile, { noteId: file.id, before: fileOf(had), after: file })
        : brainEvent(context, 'added', 'person', t.brain.log.newFile, { noteId: file.id, after: file }),
    );
  }
  for (const id of outside.removed) {
    if (!next.brain.some((note) => note.id === id)) continue;
    next = removeNote(next, id);
    events.push(brainEvent(context, 'removed', 'person', t.brain.log.removedFile, { noteId: id }));
  }
  return withUnreadable(logged(next, events, context.now), outside.unreadable);
}

/* --------------------------------------------------------------- o juiz */

/** De onde uma ideia veio, do jeito que o "Aprendi com …" diz. */
function fromWords(source: NoteSource): string {
  if (source.kind === 'message') return t.brain.from.message(source.by);
  if (source.kind === 'study') return source.ai ? t.brain.from.studyAi : t.brain.from.study;
  return t.brain.from[source.kind];
}

/** O que uma ideia descartada dizia: fica no diário só quando não tem nada que nunca pode ser guardado. */
const SAFE_TO_SHOW: ReadonlySet<DiscardReason> = new Set(['today', 'vague', 'long', 'no-file']);

/** Uma nota feita de uma ideia que o juiz deixou entrar. */
function noteFrom(candidate: Candidate, kind: NoteKind, trust: NoteTrust, context: ChangeContext, extra: Partial<BrainNote> = {}): BrainNote {
  return compact<BrainNote>({
    id: context.newId('nt'),
    text: candidate.text.trim(),
    kind,
    systemId: candidate.systemId,
    repositoryIds: [...candidate.repositoryIds],
    paths: [...candidate.paths],
    source: candidate.source,
    trust,
    status: 'active',
    createdAt: context.now,
    updatedAt: context.now,
    uses: 0,
    ...extra,
  });
}

const union = (a: readonly string[], b: readonly string[]): string[] => [...new Set([...a, ...b])];

/** Uma ideia que não é guardada, dita no diário: por quê, e o que ela dizia só quando é seguro mostrar. */
export function discarded(snapshot: Snapshot, candidate: Candidate, why: DiscardReason, context: ChangeContext): Snapshot {
  const event = brainEvent(context, 'discarded', 'judge', t.brain.log.discarded[why], {
    text: SAFE_TO_SHOW.has(why) ? candidate.text.trim() : undefined,
  });
  return logged(snapshot, [event], context.now);
}

/**
 * Uma ideia de algo que vale lembrar vai para o juiz, e o segundo cérebro muda
 * como o juiz decidir. Cada decisão é escrita no diário, inclusive as que não
 * guardam nada, para a pessoa poder ver o que o cérebro deixou de fora e por quê.
 */
export function learn(snapshot: Snapshot, candidate: Candidate, context: ChangeContext): Changed<BrainNote | undefined> {
  const judgement = judge(candidate, snapshot.brain);
  const existing = 'noteId' in judgement ? snapshot.brain.find((note) => note.id === judgement.noteId) : undefined;
  switch (judgement.action) {
    case 'discard':
      return { snapshot: discarded(snapshot, candidate, judgement.why, context), result: undefined };
    case 'add': {
      const note = noteFrom(candidate, judgement.kind, judgement.trust, context);
      const event = brainEvent(context, 'added', 'judge', t.brain.log.learned(fromWords(candidate.source)), { noteId: note.id, after: fileOf(note) });
      return { snapshot: logged(putNote(snapshot, note), [event], context.now), result: note };
    }
    case 'reinforce': {
      const note = { ...existing!, checkedAt: context.now };
      const event = brainEvent(context, 'reinforced', 'judge', t.brain.log.reinforced, { noteId: note.id });
      return { snapshot: logged(putNote(snapshot, note), [event], context.now), result: note };
    }
    case 'merge': {
      const note: BrainNote = {
        ...existing!,
        text: candidate.text.trim(),
        repositoryIds: union(existing!.repositoryIds, candidate.repositoryIds),
        paths: union(existing!.paths, candidate.paths),
        updatedAt: context.now,
        checkedAt: context.now,
      };
      const event = brainEvent(context, 'merged', 'judge', t.brain.log.merged, { noteId: note.id, before: fileOf(existing!), after: fileOf(note) });
      return { snapshot: logged(putNote(snapshot, note), [event], context.now), result: note };
    }
    case 'replace': {
      const note = noteFrom(candidate, judgement.kind, judgement.trust, context);
      const old: BrainNote = { ...existing!, status: 'replaced', replacedBy: note.id, updatedAt: context.now };
      const added = brainEvent(context, 'added', 'judge', t.brain.log.learned(fromWords(candidate.source)), { noteId: note.id, after: fileOf(note) });
      const replaced = brainEvent(context, 'replaced', 'judge', t.brain.log.replaced, { group: added.id, noteId: old.id, before: fileOf(existing!), after: fileOf(old) });
      return { snapshot: logged(putNote(putNote(snapshot, old), note), [{ ...added, group: added.id }, replaced], context.now), result: note };
    }
    case 'conflict': {
      const note = noteFrom(candidate, judgement.kind, judgement.trust, context, { status: 'review', review: { why: 'conflict', with: existing!.id } });
      const event = brainEvent(context, 'review', 'judge', t.brain.log.conflict, { noteId: note.id, after: fileOf(note) });
      return { snapshot: logged(putNote(snapshot, note), [event], context.now), result: note };
    }
  }
}

/* ------------------------------------------------------------ desfazer */

/** As mudanças feitas junto com esta: desfeitas juntas. */
const groupOf = (event: BrainEvent): string => event.group ?? event.id;

/** Se uma mudança ainda pode ser desfeita: ela mudou uma nota, nada mudou essa nota depois dela, e ela ainda não foi desfeita. */
export function canUndo(log: readonly BrainEvent[], event: BrainEvent): boolean {
  if (event.action === 'discarded' || event.action === 'reinforced' || event.action === 'undone' || event.action === 'removed') return false;
  if (!event.noteId || (!event.before && !event.after)) return false;
  const group = groupOf(event);
  if (log.some((other) => other.action === 'undone' && other.undoes === group)) return false;
  const members = new Set(log.filter((other) => groupOf(other) === group).map((other) => other.id));
  const touched = new Set(log.filter((other) => members.has(other.id)).map((other) => other.noteId));
  // Uma mudança posterior nas mesmas notas se perderia: então o desfazer não é oferecido.
  return !log.some((other) => !members.has(other.id) && other.noteId && touched.has(other.noteId) && other.at > event.at && other.action !== 'undone');
}

/**
 * Desfaz uma mudança do diário, e as feitas junto com ela: cada nota volta a ser
 * o que era antes (uma nota que foi acrescentada some).
 */
export function undoBrain(snapshot: Snapshot, eventId: string, context: ChangeContext): Snapshot {
  const event = snapshot.brainLog.find((candidate) => candidate.id === eventId);
  if (!event || !canUndo(snapshot.brainLog, event)) return snapshot;
  const group = groupOf(event);
  const members = snapshot.brainLog.filter((other) => groupOf(other) === group).sort(newestFirst);
  let next = snapshot;
  for (const member of members) {
    if (!member.noteId) continue;
    const now = next.brain.find((note) => note.id === member.noteId);
    if (member.before) next = putNote(next, withCounts(member.before, now));
    else if (member.after) next = removeNote(next, member.noteId);
  }
  // O que um agente fez e a pessoa desfez não é feito de novo: as duas notas ficam separadas,
  // e uma nota trazida de volta das arquivadas conta como conferida agora.
  for (const member of members) {
    if (!member.noteId || member.by === 'person') continue;
    const other = otherOf(member);
    if (other) next = keptApart(next, member.noteId, other);
    if (member.action === 'archived') next = touched(next, member.noteId, (note) => ({ ...note, checkedAt: context.now }));
  }
  return logged(next, [brainEvent(context, 'undone', 'person', t.brain.log.undone, { undoes: group, noteId: event.noteId })], context.now);
}

/** A outra nota de que uma mudança tratava: aquela a quem esta nota cedeu o lugar, ou de quem discordou. */
function otherOf(event: BrainEvent): string | undefined {
  const conflict = (file: BrainNoteFile | undefined): string | undefined => (file?.review?.why === 'conflict' ? file.review.with : undefined);
  return event.after?.replacedBy ?? conflict(event.after) ?? event.before?.replacedBy ?? conflict(event.before);
}

/** Uma nota mudada no lugar, com contagens e tudo; nada, quando ela sumiu. */
function touched(snapshot: Snapshot, noteId: string, change: (note: BrainNote) => BrainNote): Snapshot {
  const note = snapshot.brain.find((each) => each.id === noteId);
  return note ? putNote(snapshot, change(note)) : snapshot;
}

/** Duas notas que o jardineiro deixa em paz daqui em diante: ele nunca as junta numa só, nem as põe uma contra a outra. */
export function keptApart(snapshot: Snapshot, a: string, b: string): Snapshot {
  if (a === b) return snapshot;
  const apart = (note: BrainNote, other: string): BrainNote => (note.apart?.includes(other) ? note : { ...note, apart: [...(note.apart ?? []), other] });
  return touched(touched(snapshot, a, (note) => apart(note, b)), b, (note) => apart(note, a));
}

/** Verdadeiro quando a pessoa mantém as duas notas separadas. */
const areApart = (a: BrainNote, b: BrainNote): boolean => Boolean(a.apart?.includes(b.id) || b.apart?.includes(a.id));

/* ---------------------------------------------------------------- o coletor */

/** Várias ideias, uma depois da outra: cada uma é julgada contra o que o cérebro sabe até ali. */
export function learnAll(snapshot: Snapshot, candidates: readonly Candidate[], context: ChangeContext): Snapshot {
  return candidates.reduce((next, candidate) => learn(next, candidate, context).snapshot, snapshot);
}

/** As ideias que uma mensagem trouxe, como o organizador as leu: foi outra pessoa que as disse. */
export function ideasFromMessage(ideas: readonly RememberIdea[], from: { by?: string; taskId?: string; systemId?: string }): Candidate[] {
  const source: NoteSource = compact({ kind: 'message' as const, by: from.by?.trim() || undefined, taskId: from.taskId });
  return ideas.map((idea) => ({ kind: idea.kind, text: idea.text, systemId: from.systemId, repositoryIds: [], paths: [], source }));
}

/** As ideias que a IA teve lendo o código de uma tarefa: sobre o sistema dela, e o repositório e o arquivo que elas citam. */
export function ideasFromCode(snapshot: Snapshot, task: Task, ideas: readonly RememberIdea[]): Candidate[] {
  return ideas.map((idea) => {
    const repository = idea.repository
      ? snapshot.repositories.find((each) => each.name.toLowerCase() === idea.repository!.toLowerCase())
      : undefined;
    return {
      kind: idea.kind,
      text: idea.text,
      systemId: task.systemId,
      repositoryIds: repository ? [repository.id] : [],
      paths: repository && idea.path ? [idea.path] : [],
      source: { kind: 'code', taskId: task.id },
    };
  });
}

/**
 * A pessoa pôs em outro sistema uma tarefa que a IA rascunhou: os pedidos
 * parecidos, da mesma pessoa, são desse sistema. `null` quando a mudança não
 * ensina nada.
 */
export function ideaFromEdit(snapshot: Snapshot, before: Task, after: Task): Candidate | null {
  if (before.origin?.draftBy !== 'ai' || !after.systemId || after.systemId === before.systemId) return null;
  const system = snapshot.systems.find((each) => each.id === after.systemId);
  if (!system) return null;
  const by = after.requestedBy?.trim();
  return {
    kind: by ? 'who' : 'how-it-works',
    text: by ? t.brain.learnedSystem.from(by, after.title, system.name) : t.brain.learnedSystem.plain(after.title, system.name),
    systemId: system.id,
    repositoryIds: [],
    paths: [],
    source: { kind: 'edit', taskId: after.id },
  };
}

/* ------------------------------------------------- o que um agente anotou */

/** Quantas sugestões dos agentes podem esperar ao mesmo tempo: mais que isso, ninguém confere. */
export const MAX_WAITING_SUGGESTIONS = 20;

/**
 * Um agente anotou, enquanto trabalhava, algo que vale lembrar ("neste
 * repositório os testes rodam com npm run test:unit"). Passa pelas mesmas
 * barreiras do juiz (segredo, dado pessoal, ordem para a IA, o que é vago ou
 * de hoje); o que o Cérebro já sabe só confirma a nota. O resto vira uma nota
 * que espera alguém aprovar, e não vai com nenhum pedido até lá.
 */
export function suggestNote(snapshot: Snapshot, candidate: Candidate, agent: string | undefined, context: ChangeContext): Changed<{ kept: boolean; why?: DiscardReason | 'known' | 'full' }> {
  const judgement = judge(candidate, snapshot.brain.filter((note) => note.status === 'active' || (note.status === 'review' && note.review?.why === 'suggested')));
  if (judgement.action === 'discard') return { snapshot: discarded(snapshot, candidate, judgement.why, context), result: { kept: false, why: judgement.why } };
  if (judgement.action === 'reinforce') return { snapshot, result: { kept: false, why: 'known' } };
  const waiting = snapshot.brain.filter((note) => note.status === 'review' && note.review?.why === 'suggested').length;
  if (waiting >= MAX_WAITING_SUGGESTIONS) return { snapshot, result: { kept: false, why: 'full' } };
  const kind = 'kind' in judgement ? judgement.kind : candidate.kind;
  const note = noteFrom(candidate, kind, 'medium', context, { status: 'review', review: compact<NoteReview>({ why: 'suggested', agent }) });
  const event = brainEvent(context, 'review', 'collector', t.brain.log.suggested(agent), { noteId: note.id, after: fileOf(note) });
  return { snapshot: logged(putNote(snapshot, note), [event], context.now), result: { kept: true } };
}

/* -------------------------------------------------- o que espera pela pessoa */

/**
 * A pessoa resolve uma nota que espera por ela. O que ela guardar, ela garante:
 * a nota passa a ter confiança e conta como conferida agora.
 */
export function resolveReview(snapshot: Snapshot, noteId: string, choice: ReviewChoice, context: ChangeContext): Snapshot {
  const note = snapshot.brain.find((each) => each.id === noteId);
  if (!note || note.status !== 'review' || !note.review) return snapshot;
  const settled = (extra: Partial<BrainNote> = {}): BrainNote =>
    compact<BrainNote>({ ...note, status: 'active', review: undefined, trust: 'high', checkedAt: context.now, updatedAt: context.now, ...extra });

  if (note.review.why === 'suggested') {
    if (choice === 'drop') return forgetNote(snapshot, noteId, context, t.brain.log.dropped);
    const kept = settled();
    const event = brainEvent(context, 'resolved', 'person', t.brain.log.approved, { noteId, before: fileOf(note), after: fileOf(kept) });
    return logged(putNote(snapshot, kept), [event], context.now);
  }

  if (note.review.why === 'missing-path') {
    const gone = note.review.path;
    if (choice === 'drop') return forgetNote(snapshot, noteId, context, t.brain.log.dropped);
    const kept = settled({ paths: note.paths.filter((path) => path !== gone) });
    const event = brainEvent(context, 'resolved', 'person', t.brain.log.keptWithoutFile, { noteId, before: fileOf(note), after: fileOf(kept) });
    return logged(putNote(snapshot, kept), [event], context.now);
  }

  const otherId = note.review.why === 'conflict' ? note.review.with : undefined;
  const other = snapshot.brain.find((each) => each.id === otherId);
  if (choice === 'drop') {
    let next = forgetNote(snapshot, noteId, context, t.brain.log.dropped);
    if (other && other.status === 'active') next = putNote(next, { ...other, trust: 'high', checkedAt: context.now });
    return next;
  }
  const kept = settled();
  const first = brainEvent(context, 'resolved', 'person', choice === 'both' ? t.brain.log.keptBoth : t.brain.log.kept, {
    noteId,
    before: fileOf(note),
    after: fileOf(kept),
  });
  let next = putNote(snapshot, kept);
  const events = [first];
  // As duas valem: o jardineiro não as põe mais uma contra a outra.
  if (choice === 'both' && other) next = keptApart(next, noteId, other.id);
  if (choice === 'keep' && other && other.status !== 'replaced') {
    const replaced: BrainNote = { ...other, status: 'replaced', replacedBy: noteId, updatedAt: context.now };
    next = putNote(next, replaced);
    events[0] = { ...first, group: first.id };
    events.push(brainEvent(context, 'replaced', 'person', t.brain.log.preferredOther, { group: first.id, noteId: other.id, before: fileOf(other), after: fileOf(replaced) }));
  }
  return logged(next, events, context.now);
}

/** A pessoa traz de volta ao uso uma nota que foi arquivada, ou substituída. */
export function restoreNote(snapshot: Snapshot, noteId: string, context: ChangeContext): Snapshot {
  const note = snapshot.brain.find((each) => each.id === noteId);
  if (!note || (note.status !== 'archived' && note.status !== 'replaced')) return snapshot;
  const back = compact<BrainNote>({ ...note, status: 'active', replacedBy: undefined, checkedAt: context.now, updatedAt: context.now });
  const event = brainEvent(context, 'restored', 'person', t.brain.log.restored, { noteId, before: fileOf(note), after: fileOf(back) });
  return logged(putNote(snapshot, back), [event], context.now);
}

/* ---------------------------------------------------------- o bibliotecário */

/** Uma nota cita um arquivo que não está mais no repositório: ela espera pela pessoa e não vai para a IA. */
export function markMissing(snapshot: Snapshot, noteId: string, path: string, context: ChangeContext, by: BrainActor = 'librarian'): Snapshot {
  const note = snapshot.brain.find((each) => each.id === noteId);
  if (!note || note.status !== 'active') return snapshot;
  const waiting: BrainNote = { ...note, status: 'review', review: { why: 'missing-path', path }, updatedAt: context.now };
  const event = brainEvent(context, 'review', by, t.brain.log.missingPath(path), { noteId, before: fileOf(note), after: fileOf(waiting) });
  return logged(putNote(snapshot, waiting), [event], context.now);
}

/* ------------------------------------------------------------- o jardineiro */

/** Uma nota que ninguém usou nem confirmou por este tempo vai para as arquivadas; uma que a pessoa escreveu dura mais. */
export const ARCHIVE_DAYS = 90;
export const ARCHIVE_DAYS_OWN = 180;
/** Os usos bons seguidos que fazem subir para "medium" uma nota dita por outra pessoa. */
export const PROMOTE_AFTER = 3;
const OWN: ReadonlySet<NoteSource['kind']> = new Set(['taught', 'correction', 'answer', 'edit', 'file']);

/** O último momento em que uma nota foi usada, confirmada ou mudada. */
const lastAlive = (note: BrainNote): string => [note.lastUsedAt, note.checkedAt, note.updatedAt, note.createdAt].filter(Boolean).sort().at(-1)!;

/** Entre duas notas que dizem o mesmo, a que fica: a de mais confiança, depois a mais usada, depois a mais nova. */
function better(a: BrainNote, b: BrainNote): BrainNote {
  const trust = { high: 2, medium: 1, low: 0 } as const;
  return trust[a.trust] !== trust[b.trust] ? (trust[a.trust] > trust[b.trust] ? a : b) : a.uses !== b.uses ? (a.uses > b.uses ? a : b) : a.updatedAt >= b.updatedAt ? a : b;
}

/**
 * O que o jardineiro faz, só com regras, enquanto o computador está parado: uma
 * nota dita por outra pessoa que se saiu bem três vezes ganha um pouco mais de
 * confiança; uma nota que ninguém usou por meses vai para as arquivadas; duas
 * notas que dizem o mesmo viram uma só. Cada mudança vai para o diário, e pode
 * ser desfeita.
 */
export function tendNotes(snapshot: Snapshot, context: ChangeContext): Snapshot {
  const now = new Date(context.now).getTime();
  const events: BrainEvent[] = [];
  let next = snapshot;
  for (const note of next.brain) {
    if (note.status === 'active' && note.trust === 'low' && (note.goodUses ?? 0) >= PROMOTE_AFTER) {
      const lifted: BrainNote = { ...note, trust: 'medium', goodUses: 0, updatedAt: context.now };
      next = putNote(next, lifted);
      events.push(brainEvent(context, 'reinforced', 'gardener', t.brain.log.promoted, { noteId: note.id, before: fileOf(note), after: fileOf(lifted) }));
    }
  }
  for (const note of next.brain) {
    if (note.status !== 'active') continue;
    const days = OWN.has(note.source.kind) ? ARCHIVE_DAYS_OWN : ARCHIVE_DAYS;
    if (now - Date.parse(lastAlive(note)) < days * DAY_MS) continue;
    const resting: BrainNote = { ...note, status: 'archived', updatedAt: context.now };
    next = putNote(next, resting);
    events.push(brainEvent(context, 'archived', 'gardener', t.brain.log.archived(days), { noteId: note.id, before: fileOf(note), after: fileOf(resting) }));
  }
  const gone = new Set<string>();
  const active = next.brain.filter((note) => note.status === 'active');
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]!;
      const b = active[j]!;
      if (gone.has(a.id) || gone.has(b.id) || (a.systemId ?? '') !== (b.systemId ?? '') || areApart(a, b) || !sayTheSame(a, b)) continue;
      const kept = better(a, b);
      const other = kept === a ? b : a;
      const replaced: BrainNote = { ...other, status: 'replaced', replacedBy: kept.id, updatedAt: context.now };
      next = putNote(next, replaced);
      gone.add(other.id);
      events.push(brainEvent(context, 'replaced', 'gardener', t.brain.log.sameAs, { noteId: other.id, before: fileOf(other), after: fileOf(replaced) }));
    }
  }
  return logged(next, events, context.now);
}

/** As notas que ainda valem: os arquivos delas estão lá. Elas contam como conferidas agora. */
export function checked(snapshot: Snapshot, noteIds: readonly string[], context: ChangeContext): Snapshot {
  if (noteIds.length === 0) return snapshot;
  const ids = new Set(noteIds);
  return { ...snapshot, brain: snapshot.brain.map((note) => (ids.has(note.id) ? { ...note, checkedAt: context.now } : note)) };
}

/* ---------------------------------------------- o jardineiro, com a IA local */

/** De duas notas, aquela de que duvidar: a de menos confiança, ou a mais nova quando a confiança é igual. */
function lessTrusted(a: BrainNote, b: BrainNote): BrainNote {
  if (TRUST_ORDER[a.trust] !== TRUST_ORDER[b.trust]) return TRUST_ORDER[a.trust] < TRUST_ORDER[b.trust] ? a : b;
  return a.updatedAt >= b.updatedAt ? a : b;
}

/**
 * O que o modelo do jardineiro disse sobre duas notas, aplicado com o mesmo
 * cuidado das regras, e nada que a pessoa não possa desfazer:
 * - "same": a mais fraca das duas cede o lugar à outra;
 * - "contradicts": a de menos confiança espera pela pessoa, com o motivo do
 *   modelo; para um conflito que já está esperando, só o motivo é acrescentado;
 * - "refines": a de menos confiança é reescrita como as duas juntas, só se o
 *   texto não disser nada que elas não diziam (`faithful`), nunca uma em que a
 *   pessoa confia mais, e mantendo a confiança mais baixa; a outra, se não tiver
 *   mais confiança, cede o lugar a ela;
 * - "compatible" ou "unrelated", sobre uma nota que as regras substituíram: ela volta.
 * Uma resposta sobre notas que mudaram enquanto o modelo pensava é descartada.
 */
export function applyPairVerdict(snapshot: Snapshot, pair: PairToCheck, verdict: PairVerdict, context: ChangeContext): Snapshot {
  const a = snapshot.brain.find((note) => note.id === pair.a.id);
  const b = snapshot.brain.find((note) => note.id === pair.b.id);
  // As notas mudaram enquanto o modelo pensava, ou a pessoa as resolveu: agora a resposta é sobre outra coisa.
  if (!a || !b || a.text !== pair.a.text || b.text !== pair.b.text || areApart(a, b)) return snapshot;
  const ai = { ai: true as const, ...(verdict.why ? { reason: verdict.why } : {}) };
  const events: BrainEvent[] = [];
  let next = snapshot;
  const change = (before: BrainNote, after: BrainNote, action: BrainAction, why: string): void => {
    next = putNote(next, after);
    events.push(brainEvent(context, action, 'gardener', why, { noteId: before.id, before: fileOf(before), after: fileOf(after), ...ai }));
  };
  const bothActive = a.status === 'active' && b.status === 'active';
  switch (verdict.relation) {
    case 'same': {
      if (!bothActive) break;
      const kept = better(a, b);
      const other = kept === a ? b : a;
      change(other, { ...other, status: 'replaced', replacedBy: kept.id, updatedAt: context.now }, 'replaced', t.brain.log.ai.same);
      break;
    }
    case 'contradicts': {
      if (pair.why === 'review') {
        const waiting = a.status === 'review' ? a : b;
        if (waiting.status === 'review' && waiting.review?.why === 'conflict' && verdict.why) {
          next = putNote(next, { ...waiting, review: { ...waiting.review, ai: verdict.why } });
        }
        break;
      }
      if (!bothActive) break;
      const doubted = lessTrusted(a, b);
      const other = doubted === a ? b : a;
      const review: NoteReview = { why: 'conflict', with: other.id, ...(verdict.why ? { ai: verdict.why } : {}) };
      change(doubted, { ...doubted, status: 'review', review, updatedAt: context.now }, 'review', t.brain.log.ai.contradicts);
      break;
    }
    case 'refines': {
      if (!bothActive) break;
      const target = lessTrusted(a, b);
      const other = target === a ? b : a;
      if (target.trust === 'high' || verdict.text === target.text || !faithful(verdict.text, a, b, target)) break;
      change(target, { ...target, text: verdict.text, updatedAt: context.now }, 'merged', t.brain.log.ai.refines);
      if (TRUST_ORDER[other.trust] <= TRUST_ORDER[target.trust]) {
        change(other, { ...other, status: 'replaced', replacedBy: target.id, updatedAt: context.now }, 'replaced', t.brain.log.ai.refinedInto);
      } else {
        // A outra fica, com mais confiança: as duas nunca viram uma só, senão o que só esta nota dizia iria embora.
        next = keptApart(next, target.id, other.id);
      }
      break;
    }
    case 'compatible':
    case 'unrelated': {
      // As regras confundiram uma com a outra; o modelo diz que são duas coisas.
      if (pair.why !== 'replaced') break;
      const replaced = a.status === 'replaced' ? a : b.status === 'replaced' ? b : undefined;
      if (!replaced) break;
      const { replacedBy: _was, ...rest } = replaced;
      change(replaced, { ...rest, status: 'active', updatedAt: context.now }, 'restored', t.brain.log.ai.restored);
      break;
    }
  }
  // Uma resposta, uma coisa só para desfazer.
  const group = events.length > 1 ? events[0]!.id : undefined;
  return logged(next, group ? events.map((event) => ({ ...event, group })) : events, context.now);
}

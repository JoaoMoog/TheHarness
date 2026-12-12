import type { Settings, Task } from '../model';
import type { WorkKind } from '../ai/model';
import { WORK_KINDS, workKindOf } from '../ai/flows';
import type { DoneCheck, DoneItem, DoneLists } from './model';

/**
 * "Pronto de verdade": para cada tipo de card, a lista do que precisa estar
 * feito antes de ir para a homologação. O Maestro confere sozinho o que dá
 * para conferir (testes, revisão, roteiro, quem é afetado, tamanho, script de
 * volta); o resto a pessoa marca. A lista é editável em Ajustes.
 *
 * Variável PRONTO_ANTES_HML: "bloquear" (padrão) segura a subida para
 * homologação até a lista fechar; "avisar" só mostra; "desligado" esconde.
 */

export type DoneMode = 'bloquear' | 'avisar' | 'desligado';

export const DONE_CHECKS: readonly DoneCheck[] = ['tests-passed', 'review-approved', 'acceptance-tests', 'test-plan', 'impact-checked', 'small-change', 'rollback-script', 'manual'];

const MAX_ITEMS = 15;
const MAX_LABEL = 120;

const item = (id: string, label: string, check: DoneCheck): DoneItem => ({ id, label, check });

/** As listas de fábrica. Os textos são da pessoa depois que ela muda: por isso ficam aqui, e não nos textos do app. */
export const DEFAULT_DONE_LISTS: DoneLists = {
  bug: [
    item('bug-testes', 'Os testes passaram', 'tests-passed'),
    item('bug-revisao', 'A revisão antes do PR aprovou', 'review-approved'),
    item('bug-roteiro', 'O roteiro de teste está pronto', 'test-plan'),
    item('bug-afetados', 'Quem pode ser afetado foi conferido', 'impact-checked'),
    item('bug-volta', 'Há script de volta, quando muda o banco', 'rollback-script'),
  ],
  feature: [
    item('feat-criterios', 'Os critérios de aceite viraram testes', 'acceptance-tests'),
    item('feat-testes', 'Os testes passaram', 'tests-passed'),
    item('feat-revisao', 'A revisão antes do PR aprovou', 'review-approved'),
    item('feat-tamanho', 'O PR está num tamanho bom de revisar', 'small-change'),
    item('feat-roteiro', 'O roteiro de teste está pronto', 'test-plan'),
    item('feat-afetados', 'Quem pode ser afetado foi conferido', 'impact-checked'),
    item('feat-volta', 'Há script de volta, quando muda o banco', 'rollback-script'),
    item('feat-nota', 'A nota de versão está escrita', 'manual'),
    item('feat-docs', 'A documentação foi atualizada', 'manual'),
  ],
  other: [item('outro-testes', 'Os testes passaram', 'tests-passed'), item('outro-revisao', 'A revisão antes do PR aprovou', 'review-approved')],
};

/** As listas que valem: as da pessoa, tipo a tipo; um tipo que ela não mudou fica com a de fábrica. */
export function doneListsOf(settings: Pick<Settings, 'doneLists'> | undefined): DoneLists {
  const mine = settings?.doneLists;
  return {
    bug: mine?.bug ?? DEFAULT_DONE_LISTS.bug,
    feature: mine?.feature ?? DEFAULT_DONE_LISTS.feature,
    other: mine?.other ?? DEFAULT_DONE_LISTS.other,
  };
}

/** Lê as listas guardadas: um item sem texto ou com uma conferência que o app não conhece sai. */
export function readDoneLists(value: unknown): Partial<DoneLists> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const kept: Partial<DoneLists> = {};
  for (const kind of WORK_KINDS) {
    const list = record[kind];
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    kept[kind] = list
      .flatMap((entry): DoneItem[] => {
        if (typeof entry !== 'object' || entry === null) return [];
        const { id, label, check } = entry as Record<string, unknown>;
        const text = typeof label === 'string' ? label.trim().slice(0, MAX_LABEL) : '';
        if (typeof id !== 'string' || !id || seen.has(id) || !text || !DONE_CHECKS.includes(check as DoneCheck)) return [];
        seen.add(id);
        return [{ id, label: text, check: check as DoneCheck }];
      })
      .slice(0, MAX_ITEMS);
  }
  return Object.keys(kept).length > 0 ? kept : undefined;
}

export function doneModeOf(value: string | undefined): DoneMode {
  const said = value?.trim().toLowerCase();
  return said === 'avisar' || said === 'desligado' ? said : 'bloquear';
}

/**
 * Como está um item: `ok` feito; `missing` falta, e o Maestro sabe;
 * `todo` é manual e a pessoa ainda não marcou; `na` não se aplica (o PR não
 * mexe no banco, por exemplo).
 */
export type DoneState = 'ok' | 'missing' | 'todo' | 'na';

export interface DoneRow {
  item: DoneItem;
  state: DoneState;
  /** Por que falta, em poucas palavras (um código para a tela dizer). */
  why?: 'not-measured' | 'tests-failed' | 'tests-not-run' | 'review-old' | 'big' | 'no-rollback' | 'not-written' | 'not-checked';
}

export interface DoneReport {
  kind: WorkKind;
  rows: DoneRow[];
  /** Nada falta (o que não se aplica não conta). */
  ready: boolean;
  missing: DoneItem[];
}

/** Um script de volta é um documento de pacote de banco, ou um arquivo com "rollback", "revert", "volta" ou "down" no nome. */
export const ROLLBACK_FILE = /(rollback|revert|volta|desfaz|undo|(^|[/._-])down([/._-]|$))/i;

function stateOf(task: Task, check: DoneCheck, limit: number, itemId: string): Pick<DoneRow, 'state' | 'why'> {
  const quality = task.quality;
  switch (check) {
    case 'tests-passed': {
      const tests = task.review.tests ?? [];
      if (tests.some((each) => each.status === 'failed' || each.quick?.status === 'failed')) return { state: 'missing', why: 'tests-failed' };
      if (tests.some((each) => each.status === 'passed')) return { state: 'ok' };
      return { state: 'missing', why: 'tests-not-run' };
    }
    case 'review-approved':
      if (task.review.status === 'approved') return { state: 'ok' };
      return { state: 'missing', why: task.review.status === 'outdated' ? 'review-old' : 'not-written' };
    case 'acceptance-tests': {
      if (task.acceptance.length === 0) return { state: 'na' };
      const acceptance = quality?.acceptance;
      if (acceptance?.status === 'done' && (acceptance.placed?.written.length || acceptance.placed?.kept.length)) return { state: 'ok' };
      return { state: 'missing', why: 'not-written' };
    }
    case 'test-plan':
      return task.testPlan?.status === 'done' || task.documents.some((document) => document.kind === 'test-script') ? { state: 'ok' } : { state: 'missing', why: 'not-written' };
    case 'impact-checked':
      if (!quality?.impact) return { state: 'missing', why: 'not-measured' };
      return quality.impact.items.length === 0 || quality.impact.checkedAt ? { state: 'ok' } : { state: 'missing', why: 'not-checked' };
    case 'small-change':
      if (!quality?.size) return { state: 'missing', why: 'not-measured' };
      return quality.size.lines <= limit ? { state: 'ok' } : { state: 'missing', why: 'big' };
    case 'rollback-script': {
      if (!quality?.size) return { state: 'missing', why: 'not-measured' };
      if (!quality.size.sensitive.includes('database')) return { state: 'na' };
      const hasScript = task.documents.some((document) => document.kind === 'database-package') || quality.size.rollbackFile === true;
      return hasScript || quality.doneTicks?.includes(itemId) ? { state: 'ok' } : { state: 'missing', why: 'no-rollback' };
    }
    case 'manual':
      return quality?.doneTicks?.includes(itemId) ? { state: 'ok' } : { state: 'todo' };
  }
}

/** A lista de pronto da tarefa, conferida. `limit` é o tamanho máximo de um PR, em linhas. */
export function doneReport(task: Task, lists: DoneLists, limit: number): DoneReport {
  const kind = workKindOf(task);
  const rows = lists[kind].map((each): DoneRow => ({ item: each, ...stateOf(task, each.check, limit, each.id) }));
  const missing = rows.filter((row) => row.state === 'missing' || row.state === 'todo').map((row) => row.item);
  return { kind, rows, ready: missing.length === 0, missing };
}

/** Um id novo para um item que a pessoa acrescentou. */
export function newDoneItemId(kind: WorkKind, items: readonly DoneItem[]): string {
  const taken = new Set(items.map((each) => each.id));
  for (let index = items.length + 1; ; index += 1) {
    const id = `${kind}-${index}`;
    if (!taken.has(id)) return id;
  }
}

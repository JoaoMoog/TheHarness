import type { Release, Task } from '../model';
import type { Snapshot } from '../snapshot';
import type { BrainNote } from '../brain/model';
import type { Likelihood } from '../delivery/premortem';
import { escapeHtml } from './cards';
import { fingerprintOf } from '../review/secret-scan';

/**
 * O dossiê da tarefa (ideia 7 de dez/2026, como os "issue artifacts" do
 * GitHub): a especificação, o pré-mortem, as decisões e os testes, que hoje
 * ficam neste computador, numa página só (HTML) anexada ao card do Azure. Quem
 * homologa ou herda a tarefa abre o anexo e entende o porquê de cada escolha.
 *
 * Cada anexo é uma versão nova (v1, v2…): a anterior fica no card. Quando o
 * que o dossiê diz muda depois de anexado, o Maestro oferece atualizar pela
 * caixa "Para aprovar"; nada vai para o card sem o clique da pessoa.
 */

export interface DossierSpec {
  changes: string[];
  keeps: string[];
  done: string[];
  steps: string[];
  approved: boolean;
}

export interface DossierRisk {
  title: string;
  likelihood: Likelihood;
  how: string;
  plan: string;
}

export interface DossierDecision {
  text: string;
  /** De onde veio: uma resposta, uma correção, um pedido de mudança na especificação. */
  from: 'answer' | 'correction' | 'edit' | 'taught' | 'spec';
  at: string;
}

export interface DossierTests {
  acceptance: string[];
  cases: Array<{ title: string; expected: string }>;
  /** O resultado da homologação, quando já há. */
  result?: { status: 'waiting' | 'approved' | 'rejected'; passed?: number; failed?: number; by?: string };
}

export interface Dossier {
  spec?: DossierSpec;
  premortem?: { release: string; risks: DossierRisk[] };
  decisions: DossierDecision[];
  tests?: DossierTests;
  /** Quantas partes têm algo: sem nenhuma, não há o que anexar. */
  parts: number;
  /** Uma impressão digital do conteúdo: mudou, há o que atualizar no card. */
  fingerprint: string;
}

/** O que já foi anexado ao card: as versões, as mais novas primeiro. */
export interface TaskDossier {
  versions: Array<{ version: number; at: string; file: string; fingerprint: string; url?: string }>;
  problem?: string;
}

const DECISION_SOURCES: ReadonlySet<string> = new Set(['answer', 'correction', 'edit', 'taught']);
const MAX_DECISIONS = 12;

/** A Subida mais nova que levou a tarefa e tem pré-mortem. */
function premortemRelease(task: Task, releases: readonly Release[]): Release | undefined {
  return releases
    .filter((release) => release.taskIds.includes(task.id) && release.premortem && release.premortem.risks.length > 0 && release.status !== 'canceled')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

/** As decisões: o que a pessoa respondeu, corrigiu ou ensinou nesta tarefa, e o que pediu para mudar na especificação. */
function decisionsOf(task: Task, notes: readonly BrainNote[]): DossierDecision[] {
  const fromNotes: DossierDecision[] = notes
    .filter((note) => note.source.taskId === task.id && DECISION_SOURCES.has(note.source.kind) && note.status !== 'replaced')
    .map((note) => ({ text: note.text, from: note.source.kind as DossierDecision['from'], at: note.createdAt }));
  const asked: DossierDecision[] = task.spec?.asked ? [{ text: task.spec.asked, from: 'spec', at: task.spec.at }] : [];
  return [...fromNotes, ...asked].sort((a, b) => a.at.localeCompare(b.at)).slice(-MAX_DECISIONS);
}

function testsOf(task: Task): DossierTests | undefined {
  const cases = task.testPlan?.status === 'done' ? (task.testPlan.cases ?? []).map((each) => ({ title: each.title, expected: each.expected })) : [];
  const sheet = task.homologPost?.sheet;
  const status: NonNullable<DossierTests['result']>['status'] | undefined = task.homologPost?.status === 'approved' || task.clientValidation === 'approved' ? 'approved' : task.homologPost?.status === 'rejected' || task.clientValidation === 'rejected' ? 'rejected' : task.homologPost?.status === 'waiting' || task.clientValidation === 'waiting' ? 'waiting' : undefined;
  const result = status
    ? { status, ...(sheet ? { passed: sheet.passed, failed: sheet.failed } : {}), ...(task.homologPost?.decidedBy ? { by: task.homologPost.decidedBy } : task.consent?.by ? { by: task.consent.by } : {}) }
    : undefined;
  if (task.acceptance.length === 0 && cases.length === 0 && !result) return undefined;
  return { acceptance: [...task.acceptance], cases, ...(result ? { result } : {}) };
}

/** O dossiê da tarefa como está agora. */
export function dossierOf(task: Task, snapshot: Pick<Snapshot, 'releases' | 'brain'>): Dossier {
  const spec: DossierSpec | undefined =
    task.spec && (task.spec.status === 'ready' || task.spec.status === 'approved')
      ? { changes: task.spec.changes, keeps: task.spec.keeps, done: task.spec.done, steps: task.spec.steps, approved: task.spec.status === 'approved' }
      : undefined;
  const release = premortemRelease(task, snapshot.releases ?? []);
  const premortem = release?.premortem ? { release: release.name, risks: release.premortem.risks.map((risk) => ({ title: risk.title, likelihood: risk.likelihood, how: risk.how, plan: risk.plan })) } : undefined;
  const decisions = decisionsOf(task, snapshot.brain ?? []);
  const tests = testsOf(task);
  const parts = [spec, premortem, decisions.length > 0 ? decisions : undefined, tests].filter(Boolean).length;
  const fingerprint = fingerprintOf('password', JSON.stringify({ spec, premortem, decisions: decisions.map((each) => each.text), tests }));
  return { ...(spec ? { spec } : {}), ...(premortem ? { premortem } : {}), decisions, ...(tests ? { tests } : {}), parts, fingerprint };
}

/** A próxima versão a anexar e se o card está atrás do que o Maestro sabe. */
export function dossierState(task: Task, dossier: Dossier): { next: number; attached?: TaskDossier['versions'][number]; outdated: boolean } {
  const attached = task.dossier?.versions[0];
  return { next: (attached?.version ?? 0) + 1, ...(attached ? { attached } : {}), outdated: Boolean(attached) && attached!.fingerprint !== dossier.fingerprint && dossier.parts > 0 };
}

/** "dossie-4821-v3.html" (ou com o id da tarefa, sem card). */
export function dossierFileName(task: Pick<Task, 'cardId' | 'id'>, version: number): string {
  return `dossie-${task.cardId ?? task.id}-v${version}.html`;
}

/** Guarda a versão anexada, a mais nova primeiro. */
export function withDossierAttached(task: Task, entry: TaskDossier['versions'][number]): Task {
  return { ...task, dossier: { versions: [entry, ...(task.dossier?.versions ?? [])].slice(0, 20) } };
}

/* ------------------------------------------------------ a página (HTML) */

export interface DossierWords {
  title: (card: string) => string;
  generated: (when: string, version: number) => string;
  spec: string;
  specApproved: string;
  specReady: string;
  changes: string;
  keeps: string;
  done: string;
  steps: string;
  premortem: (release: string) => string;
  likelihood: Record<Likelihood, string>;
  how: string;
  plan: string;
  decisions: string;
  decisionFrom: Record<DossierDecision['from'], string>;
  tests: string;
  acceptance: string;
  cases: string;
  expected: string;
  result: Record<'waiting' | 'approved' | 'rejected', string>;
  counts: (passed: number, failed: number) => string;
  by: (who: string) => string;
  empty: string;
  footer: string;
}

const list = (items: readonly string[]): string => (items.length === 0 ? '' : `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`);

/**
 * A página do dossiê: um arquivo só, sem script e sem nada de fora (fonte,
 * imagem), que abre em qualquer navegador e imprime bem. `when` já vem escrito
 * ("15/12/2026 14:30").
 */
export function dossierHtml(task: Pick<Task, 'cardId' | 'title' | 'summary'>, dossier: Dossier, version: number, when: string, words: DossierWords, system?: string): string {
  const card = `${task.cardId === undefined ? '' : `#${task.cardId} `}${task.title}`;
  const sections: string[] = [];
  if (dossier.spec) {
    const s = dossier.spec;
    sections.push(
      `<section><h2>${escapeHtml(words.spec)} <small>${escapeHtml(s.approved ? words.specApproved : words.specReady)}</small></h2>` +
        (s.changes.length ? `<h3>${escapeHtml(words.changes)}</h3>${list(s.changes)}` : '') +
        (s.keeps.length ? `<h3>${escapeHtml(words.keeps)}</h3>${list(s.keeps)}` : '') +
        (s.done.length ? `<h3>${escapeHtml(words.done)}</h3>${list(s.done)}` : '') +
        (s.steps.length ? `<h3>${escapeHtml(words.steps)}</h3><ol>${s.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol>` : '') +
        '</section>',
    );
  }
  if (dossier.premortem) {
    sections.push(
      `<section><h2>${escapeHtml(words.premortem(dossier.premortem.release))}</h2>` +
        dossier.premortem.risks
          .map(
            (risk) =>
              `<div class="risk"><h3>${escapeHtml(risk.title)} <small>${escapeHtml(words.likelihood[risk.likelihood])}</small></h3><p><b>${escapeHtml(words.how)}:</b> ${escapeHtml(risk.how)}</p><p><b>${escapeHtml(words.plan)}:</b> ${escapeHtml(risk.plan)}</p></div>`,
          )
          .join('') +
        '</section>',
    );
  }
  if (dossier.decisions.length > 0) {
    sections.push(
      `<section><h2>${escapeHtml(words.decisions)}</h2><ul>${dossier.decisions
        .map((each) => `<li>${escapeHtml(each.text)} <small>${escapeHtml(words.decisionFrom[each.from])}</small></li>`)
        .join('')}</ul></section>`,
    );
  }
  if (dossier.tests) {
    const tests = dossier.tests;
    const result = tests.result
      ? `<p class="result ${tests.result.status}"><b>${escapeHtml(words.result[tests.result.status])}</b>${tests.result.passed !== undefined ? ` · ${escapeHtml(words.counts(tests.result.passed, tests.result.failed ?? 0))}` : ''}${tests.result.by ? ` · ${escapeHtml(words.by(tests.result.by))}` : ''}</p>`
      : '';
    sections.push(
      `<section><h2>${escapeHtml(words.tests)}</h2>${result}` +
        (tests.acceptance.length ? `<h3>${escapeHtml(words.acceptance)}</h3>${list(tests.acceptance)}` : '') +
        (tests.cases.length
          ? `<h3>${escapeHtml(words.cases)}</h3><ol>${tests.cases.map((each) => `<li>${escapeHtml(each.title)}<br><small>${escapeHtml(words.expected)}: ${escapeHtml(each.expected)}</small></li>`).join('')}</ol>`
          : '') +
        '</section>',
    );
  }
  const style =
    'body{font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:#14181d;max-width:820px;margin:32px auto;padding:0 20px}' +
    'h1{font-size:24px;margin:0 0 4px}h2{font-size:18px;margin:28px 0 8px;padding-top:16px;border-top:1px solid #dfe3e8}h3{font-size:15px;margin:14px 0 4px}' +
    'small{color:#5b6570;font-weight:500}.meta{color:#5b6570;margin:0 0 8px}.risk{border-left:3px solid #e0a43a;padding:4px 12px;margin:10px 0}.risk p{margin:4px 0}' +
    '.result{padding:8px 12px;border-radius:8px;background:#f2f4f6}.result.approved{background:#e6f5ea}.result.rejected{background:#fbe9e9}footer{margin-top:32px;color:#5b6570;font-size:13px}' +
    '@media print{body{margin:0}}';
  return [
    '<!DOCTYPE html>',
    '<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${escapeHtml(words.title(card))}</title><style>${style}</style></head><body>`,
    `<h1>${escapeHtml(words.title(card))}</h1>`,
    `<p class="meta">${escapeHtml(words.generated(when, version))}${system ? ` · ${escapeHtml(system)}` : ''}</p>`,
    task.summary ? `<p>${escapeHtml(task.summary)}</p>` : '',
    ...(sections.length > 0 ? sections : [`<p>${escapeHtml(words.empty)}</p>`]),
    `<footer>${escapeHtml(words.footer)}</footer>`,
    '</body></html>',
  ].join('\n');
}

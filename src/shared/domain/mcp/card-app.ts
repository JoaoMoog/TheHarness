import type { Snapshot } from '../snapshot';
import type { EnvironmentId } from '../model';
import type { Task } from '../tasks/model';
import { t } from '../../presentation/textos';
import { RELEASE_ACTIVE } from '../delivery/release';

/**
 * O cartão da tarefa no VS Code (MCP Apps, extensão `io.modelcontextprotocol/ui`):
 * quando o Copilot chama `ver_tarefa`, o editor mostra, além do texto, um
 * cartão com o estado, o PR, a pipeline e a próxima Subida, e um botão que abre
 * o Maestro naquela tarefa. O cartão só mostra: não chama ferramenta nenhuma,
 * não escreve nada, e não carrega nada de fora (sem rede, sem script externo).
 */

export const CARD_APP_URI = 'ui://maestro/cartao-tarefa';
export const CARD_APP_MIME = 'text/html;profile=mcp-app';
/** A versão das MCP Apps que o cartão fala. */
export const CARD_APP_PROTOCOL = '2026-01-26';
/** O endereço que abre o Maestro numa tarefa (o app registra o esquema `maestro:`). */
export const DEEP_LINK_SCHEME = 'maestro';

export const taskDeepLink = (taskId: string): string => `${DEEP_LINK_SCHEME}://tarefa/${encodeURIComponent(taskId)}`;

/** A tarefa de um endereço `maestro://tarefa/<id>`, ou nada. Nada mais é aceito. */
export function taskOfDeepLink(link: string): string | null {
  const match = /^maestro:\/\/tarefa\/([^/?#]{1,200})\/?$/i.exec(link.trim());
  if (!match) return null;
  try {
    const id = decodeURIComponent(match[1] ?? '');
    return /^[\w.:-]+$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** O que o cartão mostra: só o que já está no texto da resposta, em campos. */
export interface CardFacts {
  taskId: string;
  card: number | null;
  title: string;
  stage: string;
  system: string | null;
  /** Por ambiente que já começou: a situação e o PR, quando há. */
  environments: Array<{ environment: string; status: string; pullRequest: number | null; failed: boolean }>;
  release: { name: string; status: string; when: string | null } | null;
  link: string;
}

const ENVIRONMENTS: readonly EnvironmentId[] = ['dev', 'hml', 'prod'];

export function cardFacts(snapshot: Pick<Snapshot, 'systems' | 'releases'>, task: Task): CardFacts {
  const environments = ENVIRONMENTS.flatMap((environment) => {
    const promotion = task.promotions[environment];
    if (!promotion || promotion.status === 'not-started') return [];
    const pullRequest = promotion.pullRequestId ?? promotion.pullRequests?.[0]?.id ?? null;
    return [{ environment: t.environment[environment], status: t.promotionStatus[promotion.status], pullRequest, failed: promotion.status === 'pipeline-failed' || promotion.status === 'review-blocked' }];
  });
  const release = snapshot.releases.find((each) => each.taskIds.includes(task.id) && RELEASE_ACTIVE.includes(each.status));
  return {
    taskId: task.id,
    card: task.cardId ?? null,
    title: task.title,
    stage: t.stage[task.stage],
    system: snapshot.systems.find((system) => system.id === task.systemId)?.name ?? null,
    environments,
    release: release ? { name: release.name, status: t.release.status[release.status], when: release.scheduledFor ?? null } : null,
    link: taskDeepLink(task.id),
  };
}

/**
 * A página do cartão. Feita à mão, sem biblioteca: o pedido `ui/initialize`, o
 * aviso `ui/notifications/initialized`, o resultado em
 * `ui/notifications/tool-result` e o botão por `ui/open-link`. As cores seguem
 * o tema que o editor diz (claro ou escuro).
 */
export function cardAppHtml(): string {
  const words = JSON.stringify({
    open: t.dezembro.mcpApps.openInMaestro,
    state: t.dezembro.mcpApps.state,
    noRelease: t.dezembro.mcpApps.noRelease,
    nothing: t.dezembro.mcpApps.nothing,
  });
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Maestro</title>
<style>
  :root { color-scheme: light dark; --bg: #ffffff; --fg: #18181b; --muted: #71717a; --line: #e4e4e7; --accent: #2563eb; --bad: #dc2626; }
  :root[data-theme="dark"] { --bg: #18181b; --fg: #f4f4f5; --muted: #a1a1aa; --line: #3f3f46; --accent: #60a5fa; --bad: #f87171; }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg: #18181b; --fg: #f4f4f5; --muted: #a1a1aa; --line: #3f3f46; --accent: #60a5fa; --bad: #f87171; } }
  * { box-sizing: border-box; }
  body { margin: 0; font: 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg); background: var(--bg); }
  main { padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; }
  .top { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
  .card { color: var(--muted); font-variant-numeric: tabular-nums; }
  h1 { font-size: 14px; font-weight: 600; margin: 0; flex: 1 1 200px; }
  .meta { color: var(--muted); margin: 2px 0 10px; }
  ul { list-style: none; margin: 0 0 12px; padding: 0; display: grid; gap: 4px; }
  li { display: flex; gap: 8px; }
  li b { font-weight: 500; min-width: 92px; color: var(--muted); }
  .bad { color: var(--bad); }
  button { font: inherit; padding: 5px 12px; border-radius: 6px; border: 1px solid var(--accent); background: var(--accent); color: #fff; cursor: pointer; }
  button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .empty { color: var(--muted); }
</style>
</head>
<body>
<main id="root"><p class="empty">…</p></main>
<script>
(() => {
  const words = ${words};
  const root = document.getElementById('root');
  let next = 1;
  const waiting = new Map();
  const post = (message) => window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
  const ask = (method, params) => new Promise((resolve) => { const id = next++; waiting.set(id, resolve); post({ id, method, params }); });
  const el = (tag, text, cls) => { const node = document.createElement(tag); if (text != null) node.textContent = String(text); if (cls) node.className = cls; return node; };
  const theme = (context) => { if (context && (context.theme === 'light' || context.theme === 'dark')) document.documentElement.dataset.theme = context.theme; };
  const size = () => post({ method: 'ui/notifications/size-changed', params: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight } });
  function show(facts) {
    root.replaceChildren();
    if (!facts || typeof facts.title !== 'string') { root.append(el('p', words.nothing, 'empty')); size(); return; }
    const top = el('div', null, 'top');
    if (facts.card) top.append(el('span', '#' + facts.card, 'card'));
    top.append(el('h1', facts.title));
    root.append(top);
    root.append(el('p', [facts.stage, facts.system].filter(Boolean).join(' · '), 'meta'));
    const list = el('ul');
    for (const env of facts.environments || []) {
      const row = el('li');
      row.append(el('b', env.environment));
      row.append(el('span', env.status + (env.pullRequest ? ' · PR ' + env.pullRequest : ''), env.failed ? 'bad' : ''));
      list.append(row);
    }
    const release = el('li');
    release.append(el('b', 'Subida'));
    release.append(el('span', facts.release ? facts.release.name + ' · ' + facts.release.status + (facts.release.when ? ' · ' + facts.release.when : '') : words.noRelease));
    list.append(release);
    root.append(list);
    if (typeof facts.link === 'string' && facts.link.startsWith('maestro://tarefa/')) {
      const button = el('button', words.open);
      button.type = 'button';
      button.addEventListener('click', () => ask('ui/open-link', { url: facts.link }));
      root.append(button);
    }
    size();
  }
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const message = event.data;
    if (!message || message.jsonrpc !== '2.0') return;
    if (message.id != null && waiting.has(message.id)) { const done = waiting.get(message.id); waiting.delete(message.id); done(message.result); return; }
    if (message.method === 'ui/notifications/tool-result') show(message.params && message.params.structuredContent);
    else if (message.method === 'ui/notifications/host-context-changed') theme(message.params);
    else if (message.method === 'ui/resource-teardown' && message.id != null) post({ id: message.id, result: {} });
  });
  ask('ui/initialize', { appInfo: { name: 'maestro-cartao', version: '1' }, appCapabilities: {}, protocolVersion: '${CARD_APP_PROTOCOL}' }).then((result) => {
    theme(result && result.hostContext);
    post({ method: 'ui/notifications/initialized', params: {} });
  });
})();
</script>
</body>
</html>`;
}

import type { Snapshot } from '../../contracts/api';
import type { DatadogMonitor } from '../../domain/model';

/**
 * "?cenario=volume": o exemplo do jeito que um time grande usa o Maestro, com
 * muitos projetos, pipelines, alarmes, monitores do Datadog, avisos e PRs para
 * revisar. Serve para conferir a Sala com a tela cheia (a amostra comum é
 * pequena demais para mostrar o que cresce e o que cabe).
 */

const SERVICES = ['cobranca-api', 'cobranca-worker', 'extrato-api', 'antifraude', 'cadastro', 'notificacoes', 'gateway', 'relatorios-batch', 'conta-digital', 'cartoes-api', 'agenda-pix', 'limites', 'auditoria', 'boletos-api'];

const ago = (now: Date, minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString();

export function withSampleVolume(snapshot: Snapshot, now: Date): Snapshot {
  const incidents = snapshot.incidents ?? [];
  const model = incidents.find((each) => each.source === 'datadog') ?? incidents[0];
  const moreIncidents = model
    ? SERVICES.slice(0, 9).map((service, index) => ({
        ...model,
        id: `inc-vol-${index}`,
        alarm: index % 2 === 0 ? `[prod] ${service}: taxa de erro 5xx acima de 2%` : `prod-${service}-latencia-p95`,
        source: index % 3 === 0 ? undefined : ('datadog' as const),
        since: ago(now, 55 + index * 23),
        detectedAt: ago(now, 54 + index * 23),
        logs: [{ group: `service:${service}`, count: 4 + index * 7, samples: [`ERROR ${service}: falha ao processar a requisição`] }],
        status: 'new' as const,
      }))
    : [];

  const alerts = snapshot.alerts ?? [];
  const unread = alerts.filter((each) => !each.readAt);
  const moreAlerts = unread.length > 0
    ? Array.from({ length: 28 }, (_, index) => {
        const base = unread[index % unread.length]!;
        const service = SERVICES[index % SERVICES.length]!;
        return { ...base, id: `alr-vol-${index}`, key: `vol:${index}`, at: ago(now, 90 + index * 37), title: `${base.title} · ${service}` };
      })
    : [];

  const reviews = snapshot.reviewRequests ?? [];
  const moreReviews = reviews.length > 0
    ? Array.from({ length: 12 }, (_, index) => {
        const base = reviews[index % reviews.length]!;
        const service = SERVICES[index % SERVICES.length]!;
        return { ...base, id: `${service}#${7100 + index}`, pullRequestId: 7100 + index, repository: service, title: `${base.title} (${service})`, createdAt: ago(now, 300 + index * 95) };
      })
    : [];

  const baseRepository = snapshot.repositories[0];
  const moreRepositories = baseRepository
    ? SERVICES.map((service) => ({ ...baseRepository, id: service, name: service }))
    : [];
  const systems = snapshot.systems.map((system, index) =>
    index === 0 ? { ...system, repositoryIds: [...system.repositoryIds, ...SERVICES], pipelineIds: [...system.pipelineIds, ...SERVICES] } : system,
  );
  const basePipeline = snapshot.pipelines[0];
  const morePipelines = basePipeline ? SERVICES.map((service) => ({ ...basePipeline, id: service, name: service, repositoryId: service })) : [];
  const baseRun = snapshot.runs.find((run) => run.status === 'failed') ?? snapshot.runs[0];
  const moreRuns = baseRun
    ? SERVICES.map((service, index) => ({ ...baseRun, id: `run-vol-${index}`, pipelineId: service, startedAt: ago(now, 30 + index * 40), status: index % 4 === 0 ? ('failed' as const) : index % 5 === 1 ? ('running' as const) : ('succeeded' as const), taskId: undefined }))
    : [];

  // Pedidos do Teams em quantidade: a lista de pedidos soltos ganha páginas.
  const baseRequest = snapshot.inbox.find((each) => each.source === 'teams');
  const PEOPLE = ['Carlos Lima', 'Ana Souza', 'Paula Reis', 'Rafael Prado', 'Júlia Moura', 'Bruno Alves', 'Lívia Castro', 'Diego Nunes'];
  const moreInbox = baseRequest
    ? PEOPLE.map((from, index) => {
        const service = SERVICES[index % SERVICES.length]!;
        const title = `Ajuste no ${service}: campo novo no relatório ${index + 1}`;
        return { ...baseRequest, id: `in-vol-${index}`, from, receivedAt: ago(now, 70 + index * 45), messageIds: [`tm-vol-${index}`], chat: { name: from, id: `19:vol-${index}` }, text: `${title}. Consegue ver?`, suggestion: baseRequest.suggestion ? { ...baseRequest.suggestion, title } : undefined };
      })
    : [];

  return {
    ...snapshot,
    inbox: [...snapshot.inbox, ...moreInbox],
    systems,
    repositories: [...snapshot.repositories, ...moreRepositories],
    pipelines: [...snapshot.pipelines, ...morePipelines],
    runs: [...snapshot.runs, ...moreRuns],
    incidents: [...incidents, ...moreIncidents],
    alerts: [...alerts, ...moreAlerts],
    reviewRequests: [...reviews, ...moreReviews],
  };
}

/** Os monitores do Datadog do cenário com volume: os do exemplo e um punhado por serviço. */
export function volumeDatadogMonitors(base: DatadogMonitor[], now: Date): DatadogMonitor[] {
  const more = SERVICES.flatMap((service, index) => [
    { id: 91000 + index * 3, name: `[prod] ${service}: taxa de erro`, state: index % 4 === 0 ? ('alert' as const) : index % 3 === 0 ? ('warn' as const) : ('ok' as const), services: [service], triggeredAt: ago(now, 20 + index * 9) },
    { id: 91001 + index * 3, name: `[prod] ${service}: latência p95`, state: 'ok' as const, services: [service] },
    { id: 91002 + index * 3, name: `[prod] ${service}: sem tráfego`, state: index % 6 === 5 ? ('nodata' as const) : ('ok' as const), services: [service] },
  ]);
  return [...base, ...more];
}

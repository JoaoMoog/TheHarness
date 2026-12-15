import type { MaestroApi, Snapshot } from '../../contracts/api';
import { dossierFileName, dossierHtml, dossierOf, dossierState, withDossierAttached } from '../../domain/tasks/dossier';
import { changeTask } from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { escapeHtml, projectOfCard } from '../../domain/tasks/cards';
import { variableValue } from '../../domain/connections/variables';
import { t } from '../../presentation/textos';
import { NotAvailableError } from '../ports';
import type { Services } from '../ports';

/**
 * "Anexar dossiê ao card" (`domain/tasks/dossier`): a página com a
 * especificação, o pré-mortem, as decisões e os testes vira um anexo novo no
 * card do Azure, com um comentário curto. Só pelo clique da pessoa: no botão
 * do modal ou no "Anexar" da caixa "Para aprovar".
 */

export interface DossierHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type DossierActions = Pick<MaestroApi, 'attachDossier'>;

/** "15/12/2026 14:30", no horário de Brasília: o arquivo sai do app e é lido por outras pessoas. */
const written = (iso: string): string =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(',', '');

export function dossierActions(host: DossierHost): DossierActions {
  const { read, write, services } = host;
  return {
    async attachDossier(taskId) {
      const snapshot = read();
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
      const project = task.card ? projectOfCard(task.card.url) : undefined;
      if (!org || !project || task.cardId === undefined) throw new Error(t.dossier.noCard);
      const attachFile = services.azure?.attachFile?.bind(services.azure);
      if (!attachFile) throw new NotAvailableError('attachDossier');
      const dossier = dossierOf(task, snapshot);
      if (dossier.parts === 0) throw new Error(t.dossier.nothing);
      const { next } = dossierState(task, dossier);
      const now = host.context().now;
      const file = dossierFileName(task, next);
      const system = snapshot.systems.find((candidate) => candidate.id === task.systemId)?.name;
      const html = dossierHtml(task, dossier, next, written(now), t.dossier.words, system);
      const comment = t.dossier.comment(file, next);
      const { url } = await attachFile(org, project, task.cardId, { name: file, data: new TextEncoder().encode(html), comment });
      await services.azure!.saveComment(org, project, task.cardId, `<p>${escapeHtml(comment)} <i>(Maestro)</i></p>`).catch(() => undefined);
      const at = host.context().now;
      write(
        changeTask(read(), taskId, (current) => ({
          ...withDossierAttached(current, { version: next, at, file, fingerprint: dossier.fingerprint, ...(url ? { url } : {}) }),
          history: [{ at, text: t.dossier.history(file) }, ...current.history],
        })),
      );
    },
  };
}

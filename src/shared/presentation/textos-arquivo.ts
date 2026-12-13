import { ARCHIVE_AFTER_DAYS } from '../domain/tasks/archive';

/** O arquivo das tarefas concluídas há muito tempo (`domain/tasks/archive`). */
export const archiveTexts = {
  title: 'Resultados dos agentes guardados à parte',
  body: `Esta tarefa foi concluída há mais de ${ARCHIVE_AFTER_DAYS} dias. Para o app continuar rápido, o que os agentes fizeram nela (pré-validação, correção, roteiro de teste, mensagens do card) foi guardado num arquivo à parte, neste computador. A tarefa, o histórico recente e os custos continuam aqui.`,
  bringBack: 'Trazer de volta',
  broughtBack: 'Resultados trazidos de volta.',
};

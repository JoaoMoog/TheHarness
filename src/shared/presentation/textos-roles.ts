/**
 * As palavras da Sala por papel e do kit para o time (`t.roles`). Cada papel
 * diz o que a pessoa vai ver, em uma linha.
 */

import type { RoomRole } from '../domain/control/layout';

export const rolesTexts = {
  title: 'Sala pronta por perfil',
  panelTitle: 'Sala por perfil',
  nav: 'Sala por perfil',
  intro: 'Comece de uma Sala pensada para o seu perfil: Analista ou Líder. Depois dá para ligar, desligar e mudar a ordem dos blocos como sempre.',
  name: { dev: 'Analista', lead: 'Líder' } satisfies Record<RoomRole, string>,
  hint: {
    dev: 'Tudo: tarefas, Subidas, pipelines, saúde e custos.',
    lead: 'Quem do time está em cada Feature, projetos, prazos e custos.',
  } satisfies Record<RoomRole, string>,
  current: (role: RoomRole, adjusted: boolean) => `Sala ${role === 'lead' ? 'do líder' : `do ${rolesTexts.name[role].toLowerCase()}`}${adjusted ? ', ajustada por você' : ''}`,
  applied: (role: RoomRole) => `Pronto: a Sala agora é a ${role === 'lead' ? 'do líder' : `do ${rolesTexts.name[role].toLowerCase()}`}.`,
  use: 'Usar esta',
  inUse: 'Em uso',
  kit: {
    title: 'Kit para o time',
    intro: 'Um arquivo para instalar o Maestro de um colega já do seu jeito: a Sala do papel dele, os agentes, os fluxos, o congelamento e os sistemas com os repositórios. Nenhum segredo vai junto.',
    role: 'Papel de quem vai usar',
    download: 'Baixar o kit',
    how: 'Mande o arquivo para a pessoa. No Maestro dela: Ajustes › Levar para outro computador › Importar, e marque as partes.',
    done: (role: RoomRole, removed: number) =>
      `Kit ${role === 'lead' ? 'do líder' : `do ${rolesTexts.name[role].toLowerCase()}`} baixado.${removed > 0 ? ` ${removed === 1 ? '1 trecho que parecia segredo ficou' : `${removed} trechos que pareciam segredo ficaram`} de fora.` : ''}`,
    fileName: (role: RoomRole, day: string) => `maestro-kit-${role === 'lead' ? 'lider' : 'analista'}-${day}.json`,
  },
};

/** Acessibilidade: o que só quem usa o teclado ou um leitor de tela encontra (`t.a11y`). */
export const a11yTexts = {
  skipToContent: 'Pular para o conteúdo',
};

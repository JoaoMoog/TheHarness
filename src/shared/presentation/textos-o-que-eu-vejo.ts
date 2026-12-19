const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/**
 * As palavras de "O que eu vejo" e da pergunta do papel (`t.whatISee`, 0.36.0):
 * um lugar só para o que aparece no app, no lugar do modo da Sala, da Sala por
 * papel e de Ajustes › Funções.
 */
export const whatISeeTexts = {
  title: 'O que eu vejo',
  open: 'O que eu vejo',
  intro: 'Seu papel monta o Dashboard. Depois, ligue e desligue cada bloco e cada tela, e mude a ordem. Nada é apagado, e fica guardado neste computador.',
  blocksTitle: 'Blocos do Dashboard',
  screensTitle: 'Telas e outras funções',
  screensIntro: 'Uma tela desligada some do menu, da busca e do passeio.',
  behaviour: 'Como o Dashboard se comporta',
  showAll: 'Mostrar tudo',
  allShown: 'Tudo voltou a aparecer.',
  summary: (blocks: number, screens: number) =>
    blocks === 0 && screens === 0
      ? 'Tudo aparece.'
      : [blocks > 0 ? plural(blocks, '1 bloco desligado', `${blocks} blocos desligados`) : '', screens > 0 ? plural(screens, '1 tela ou função desligada', `${screens} telas ou funções desligadas`) : '']
          .filter(Boolean)
          .join(' e ') + '.',
  lockedBy: (screen: string) => `Vem junto com ${screen}: ligue ${screen} em Telas, logo abaixo.`,
  resetRole: 'Voltar ao Dashboard do meu perfil',
  reset: 'Voltar ao padrão',
  done: 'Pronto',
  /** O botão no alto da Sala, com o que está valendo. */
  barRole: (role: string) => `Dashboard ${role}`,
  barHidden: (count: number) => plural(count, '1 bloco desligado', `${count} blocos desligados`),
  /** A pergunta da primeira vez, no alto da Sala. */
  ask: {
    title: 'Qual é o seu perfil: Analista ou Líder?',
    body: 'O Dashboard se monta para você: calmo, mostrando só o que tem algo a dizer, e mudando com a hora do dia. Dá para mudar depois em "O que eu vejo".',
    later: 'Agora não',
    laterHint: 'O Dashboard fica com tudo. A pergunta volta a qualquer hora em "O que eu vejo".',
  },
};

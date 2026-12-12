import type { Route } from '../contracts/routes';
import type { VersionNews } from '../domain/help/whats-new';

/**
 * "Novidades desta versão" (`t.whatsNew`): as notas de versão do próprio
 * Maestro, escritas para quem usa. Cada versão ganha uma entrada aqui na mesma
 * mudança que a faz; cada item diz o que mudou em uma ou duas frases e, quando
 * há, onde clicar para ver. Depois de atualizar, a janela mostra as versões que
 * a pessoa ainda não viu.
 */

export interface NewsItem {
  title: string;
  text: string;
  /** Onde ver: uma tela do app, ou o glossário. */
  go?: { label: string; to: Route | 'glossary' };
}

export const RELEASE_NOTES: readonly VersionNews<NewsItem>[] = [
  {
    version: '0.19.0',
    items: [
      {
        title: '"O que é isso?" em cada bloco',
        text: 'O "?" ao lado de cada título explica em uma frase o que o bloco mostra e o que fazer com ele, e leva ao glossário com as palavras do app.',
        go: { label: 'Abrir o glossário', to: 'glossary' },
      },
      {
        title: 'Telas vazias que explicam',
        text: 'Quando falta uma conexão ou ainda não há nada, o bloco diz por quê e traz o botão para resolver, em vez de ficar em branco.',
        go: { label: 'Ver as Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Novidades desta versão',
        text: 'Depois de cada atualização, esta janela mostra o que mudou e onde clicar. Dá para rever em Ajustes.',
        go: { label: 'Ir para Ajustes', to: { screen: 'settings' } },
      },
    ],
  },
];

export const whatsNewTexts = {
  title: 'Novidades desta versão',
  version: (version: string) => `Versão ${version}`,
  intro: 'O que mudou desde a última vez que você abriu o Maestro.',
  ok: 'Entendi',
  /** Em Ajustes. */
  again: 'Novidades desta versão',
  againHint: 'Mostra de novo o que mudou nas últimas versões do Maestro.',
  replay: 'Ver as novidades',
  /** Quando a pessoa pede para ver e não há nota nenhuma. */
  none: 'Ainda não há notas de versão para mostrar.',
};

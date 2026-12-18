import type { MascotId, MascotMood } from '../domain/ai/mascots';

/**
 * As palavras dos mascotes (`domain/ai/mascots`, `t.mascots`): o nome de cada
 * um, como ele se apresenta e o que diz quando não tem nada mais a contar.
 * Frases curtas, em primeira pessoa: é o personagem falando.
 */
export const mascotTexts = {
  /** O nome de cada personagem. O papel (Pré-validador, Corretor...) continua em `t.agents.names`. */
  names: {
    maestro: 'Maestro',
    helper: 'Maestrinho',
    organizer: 'Nina',
    prevalidator: 'Lia',
    reproducer: 'Teco',
    fixer: 'Zeca',
    'code-reviewer': 'Olga',
    tester: 'Bia',
    cloudformation: 'Nuvi',
    analyst: 'Dado',
    'release-reviewer': 'Guto',
    'pipeline-explainer': 'Pipo',
    writer: 'Pena',
  } satisfies Record<MascotId, string>,

  /** Como ele se apresenta, no "Resolver com o agente?" e na equipe. */
  hello: {
    maestro: 'Eu rejo a equipe e converso com você.',
    helper: 'Leio o que é grande e conto o que importa, gastando pouco.',
    organizer: 'Transformo pedido solto em card arrumado.',
    prevalidator: 'Leio o card e o código e digo onde mexer.',
    reproducer: 'Faço o bug acontecer antes de alguém mexer.',
    fixer: 'Mexo no código e abro o pull request rascunho.',
    'code-reviewer': 'Leio o pull request com lupa.',
    tester: 'Escrevo o roteiro de teste.',
    cloudformation: 'Confiro a AWS antes de subir.',
    analyst: 'Consulto o banco, só olhando, nunca mexendo.',
    'release-reviewer': 'Guardo a porta da produção.',
    'pipeline-explainer': 'Explico por que a pipeline quebrou.',
    writer: 'Escrevo commit, nota de versão e resposta.',
  } satisfies Record<MascotId, string>,

  /** O que ele diz quando não contou nada mais específico. */
  says: {
    idle: 'Pronto para ajudar.',
    queued: 'Esperando minha vez.',
    working: 'Começando...',
    waiting: 'Preciso do seu ok para seguir.',
    done: 'Pronto! Pode conferir.',
    failed: 'Travei aqui. Dá uma olhada?',
  } satisfies Record<MascotMood, string>,

  /** O humor, para quem não vê o desenho. */
  mood: {
    idle: 'livre',
    queued: 'na fila',
    working: 'trabalhando',
    waiting: 'esperando você',
    done: 'terminou',
    failed: 'travou',
  } satisfies Record<MascotMood, string>,

  /** Nome e papel juntos: "Lia, a Pré-validadora" fica longo; "Lia · Pré-validador" cabe em qualquer lugar. */
  withRole: (name: string, role: string) => `${name} · ${role}`,

  crew: {
    /** O rótulo da equipe embaixo do card. */
    label: (title: string) => `Agentes trabalhando em ${title}`,
    team: 'A equipe deste card',
    step: (at: number, of: number) => `${at} de ${of}`,
    allDone: 'Terminamos! Está tudo na aba Agentes.',
    see: 'Ver o trabalho',
    seeNamed: (title: string) => `Ver o trabalho dos agentes em ${title}`,
    /** Os bonequinhos ao lado das abas da tarefa, esperando a vez (18/12). */
    ready: 'Equipe',
    busy: 'Trabalhando',
    readyLabel: (names: string) => `A equipe desta tarefa: ${names}. Abrir os agentes`,
  },
};

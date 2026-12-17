/** O modelo deste contexto: as reuniões. O resto do modelo está em `domain/model.ts`. */

/* ---------------------------------------------------------------- reuniões */

/** Como a pessoa aparece durante uma reunião, segundo o calendário. */
export type MeetingShowAs = 'free' | 'tentative' | 'busy' | 'oof' | 'elsewhere' | 'unknown';

/**
 * Uma reunião no calendário do Microsoft 365 da pessoa. O calendário só é lido.
 * O assunto fica neste computador: nunca vai para a IA e não é escrito no
 * arquivo de dados.
 */
export interface Meeting {
  id: string;
  subject: string;
  start: string;
  end: string;
  showAs: MeetingShowAs;
  allDay: boolean;
  cancelled: boolean;
  /** A pessoa recusou. */
  declined: boolean;
  /** O endereço de entrada da reunião do Teams, quando é uma: dele sai a transcrição (ideia 2). */
  joinUrl?: string;
}

/** As reuniões da pessoa, do começo de hoje ao fim de depois de amanhã, como foram lidas da última vez. */
export interface Meetings {
  readAt: string;
  items: Meeting[];
}

/** Um projeto que a pessoa conectada consegue ver no Azure DevOps. */
export interface AzureProject {
  name: string;
  boards: string[];
  repositories: string[];
  pipelines: string[];
}

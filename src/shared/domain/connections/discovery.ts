import type { AzureProject } from '../model';

export interface AzureDiscovery {
  projects: AzureProject[];
  repositories: AzureRepository[];
}

/** Um clone achado neste computador. */
export interface FoundRepository {
  path: string;
  /** O endereço para onde o "origin" dele aponta. */
  remoteUrl: string;
  branch?: string;
  /** Quando veio código do servidor pela última vez. */
  fetchedAt?: string;
}

/** Um repositório no Azure, com os endereços para onde os clones dele apontam. */
export interface AzureRepository {
  id: string;
  name: string;
  project: string;
  remoteUrl: string;
  sshUrl?: string;
  /** "main", sem "refs/heads/". */
  defaultBranch?: string;
}

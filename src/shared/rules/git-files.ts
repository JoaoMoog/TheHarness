/**
 * Lê as poucas coisas de que o app precisa direto dos arquivos de um clone, sem
 * rodar o git: para onde o "origin" aponta, e qual branch está em checkout.
 */

/** O endereço para onde o "origin" de um clone aponta (ou o do único remote dele), lido de `.git/config`. */
export function originOf(config: string): string | undefined {
  const remotes = new Map<string, string>();
  let current: string | null = null;
  for (const raw of config.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const section = /^\[\s*remote\s+"([^"]+)"\s*\]$/i.exec(line);
    if (section) {
      current = section[1]!;
      continue;
    }
    if (line.startsWith('[')) {
      current = null;
      continue;
    }
    if (current === null) continue;
    const entry = /^url\s*=\s*(.+)$/i.exec(line);
    if (entry && !remotes.has(current)) remotes.set(current, entry[1]!.trim().replace(/^"(.*)"$/, '$1'));
  }
  return remotes.get('origin') ?? (remotes.size === 1 ? [...remotes.values()][0] : undefined);
}

/** A branch em checkout, lida de `.git/HEAD`; nada quando o clone não está numa branch. */
export function branchOf(head: string): string | undefined {
  return /^ref:\s*refs\/heads\/(.+)$/m.exec(head.trim())?.[1]?.trim();
}

/** Onde fica a pasta de verdade do git, lida do arquivo `.git` de um worktree ou de um submódulo. */
export function gitDirOf(dotGit: string): string | undefined {
  return /^gitdir:\s*(.+)$/m.exec(dotGit.trim())?.[1]?.trim();
}

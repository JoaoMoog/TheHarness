/**
 * Segredo barrado antes do PR: procura, no que vai sair deste computador (as
 * linhas novas de um diff), chave da AWS, senha, connection string e tokens.
 * Um segredo que entra no histórico do Git dá trabalho para tirar, e quem
 * consegue ler o repositório consegue lê-lo, mesmo depois de apagado.
 *
 * Só olha as linhas que entram (as que começam com "+"), nunca as que saem. O
 * que foi achado nunca é guardado nem mostrado inteiro: a tela vê só o começo
 * e o tamanho, e o "É falso alarme" guarda uma impressão digital curta, que
 * não deixa refazer o valor.
 */

export type SecretKind =
  | 'aws-key'
  | 'aws-secret'
  | 'private-key'
  | 'connection-string'
  | 'password'
  | 'github-token'
  | 'azure-devops-token'
  | 'azure-key'
  | 'slack-token'
  | 'google-key'
  | 'stripe-key'
  | 'jwt';

/** O que fazer quando aparece um: parar o envio (o padrão), só avisar, ou nem procurar. */
export type SecretGuardMode = 'bloquear' | 'avisar' | 'desligado';

export interface SecretFinding {
  file: string;
  /** A linha no arquivo, depois da mudança (1 é a primeira). */
  line: number;
  kind: SecretKind;
  /** O começo do valor e o tamanho, nunca o valor: "AKIA…(20)". */
  preview: string;
  /** Uma impressão digital curta do tipo e do valor: igual em todo lugar em que o mesmo valor aparece. */
  fingerprint: string;
}

interface Shape {
  kind: SecretKind;
  pattern: RegExp;
  /** O grupo que é o segredo; 0 é o achado inteiro. */
  group?: number;
}

/** Os formatos. Cada um é específico o bastante para não pegar texto comum. */
const SHAPES: readonly Shape[] = [
  { kind: 'aws-key', pattern: /\b((?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16})\b/g, group: 1 },
  { kind: 'aws-secret', pattern: /aws_?secret_?(?:access_?)?key["']?\s*[:=]\s*["']?([A-Za-z0-9/+=]{40})(?![A-Za-z0-9/+=])/gi, group: 1 },
  { kind: 'private-key', pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g },
  // Uma connection string do SQL Server, do Postgres ou de outro banco, com a senha dentro.
  { kind: 'connection-string', pattern: /(?:Server|Data Source|Host|Address|Addr)\s*=[^;"'\n]+;[^"'\n]*?\b(?:Password|Pwd)\s*=\s*([^;"'\s]{3,})/gi, group: 1 },
  // Uma senha dentro de um endereço: postgres://user:senha@host, mongodb+srv://..., https://user:senha@proxy.
  { kind: 'connection-string', pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"'`]+:([^\s@/"'`]{3,})@[^\s"'`]+/gi, group: 1 },
  { kind: 'azure-key', pattern: /\b(?:AccountKey|SharedAccessKey)\s*=\s*([A-Za-z0-9+/=]{30,})/g, group: 1 },
  { kind: 'github-token', pattern: /\b(gh[pousr]_[A-Za-z0-9]{36,})\b/g, group: 1 },
  { kind: 'github-token', pattern: /\b(github_pat_[A-Za-z0-9_]{60,})\b/g, group: 1 },
  { kind: 'azure-devops-token', pattern: /\b([A-Za-z0-9]{76}AZDO[A-Za-z0-9]{4})\b/g, group: 1 },
  { kind: 'slack-token', pattern: /\b(xox[abprs]-[A-Za-z0-9-]{10,})\b/g, group: 1 },
  { kind: 'google-key', pattern: /\b(AIza[0-9A-Za-z_-]{35})\b/g, group: 1 },
  { kind: 'stripe-key', pattern: /\b((?:sk|rk)_live_[A-Za-z0-9]{20,})\b/g, group: 1 },
  { kind: 'jwt', pattern: /\b(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g, group: 1 },
  // Uma palavra que diz "aqui vai uma senha" com um valor escrito entre aspas logo depois.
  {
    kind: 'password',
    pattern:
      /\b(?:password|passwd|pwd|senha|secret|client_?secret|api_?key|apikey|access_?token|auth_?token|private_?key)\b["']?\s*(?::=|=>|[:=])\s*(["'`])([^"'`\s]{6,})\1/gi,
    group: 2,
  },
];

/** Valores que são claramente de exemplo, não segredos de verdade. */
const PLACEHOLDER =
  /^(?:x+|\*+|\.+|-+|_+|0+|1234\d*|changeme|change[_-]?me|password\d*|senha\d*|secret|segredo|example|exemplo|sample|dummy|fake|test(?:e|ing)?|todo|null|none|undefined|redacted|\[segredo\]|your[_-].*|sua[_-].*|seu[_-].*|my[_-].*)$/i;

/** Pedaços que mostram que o valor vem de outro lugar (uma variável, um modelo), não está escrito ali. */
const INDIRECT = /\$\{|\{\{|%[A-Z_]+%|process\.env|os\.environ|getenv|Environment\.|<[^>]+>|\$\(|\$[A-Z_]{3,}/;

/** Arquivos que nunca levam segredos de verdade e só fazem barulho: travas de dependências, código minificado, imagens. */
const SKIPPED_FILES = /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|npm-shrinkwrap\.json|Cargo\.lock|poetry\.lock|composer\.lock|packages\.lock\.json)$|\.(?:min\.js|map|png|jpe?g|gif|ico|svg|woff2?|ttf|pdf|zip)$/i;

/** Testes usam senhas de mentira à vontade: neles, só os formatos certeiros contam, não a palavra "senha". */
const TEST_FILES = /(?:^|\/)(?:tests?|__tests__|specs?|fixtures?|mocks?|testdata)\/|\.(?:test|spec)\.[a-z]+$/i;

/** Uma linha com este comentário fica de fora: o jeito de dizer "isto não é segredo" no próprio código. */
export const IGNORE_MARK = 'maestro:nao-e-segredo';

/** Uma impressão digital curta (FNV-1a de 32 bits), que não deixa refazer o valor. */
export function fingerprintOf(kind: SecretKind, value: string): string {
  let hash = 0x811c9dc5;
  for (const character of `${kind}:${value}`) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** O começo do valor e o tamanho: o bastante para a pessoa achar, nunca para usar. */
export function maskSecret(value: string): string {
  const shown = value.length > 12 ? value.slice(0, 4) : value.slice(0, Math.min(2, value.length));
  return `${shown}…(${value.length})`;
}

function looksReal(kind: SecretKind, value: string): boolean {
  if (kind === 'private-key') return true;
  if (PLACEHOLDER.test(value) || INDIRECT.test(value)) return false;
  // A chave de exemplo da própria documentação da AWS.
  if (/EXAMPLE/.test(value)) return false;
  // Uma senha de uma letra só repetida, ou só de um tipo de caractere curta demais, é de mentira.
  if (/^(.)\1+$/.test(value)) return false;
  return true;
}

/** Os segredos numa linha de texto (sem o "+" do diff). */
export function findSecretsInLine(text: string, file = ''): Array<{ kind: SecretKind; value: string }> {
  if (text.includes(IGNORE_MARK)) return [];
  const inTest = TEST_FILES.test(file);
  const found: Array<{ kind: SecretKind; value: string }> = [];
  const seen = new Set<string>();
  for (const shape of SHAPES) {
    if (inTest && shape.kind === 'password') continue;
    shape.pattern.lastIndex = 0;
    for (const match of text.matchAll(shape.pattern)) {
      const value = match[shape.group ?? 0] ?? match[0];
      if (!looksReal(shape.kind, value)) continue;
      const key = `${shape.kind}:${value}`;
      if (seen.has(key)) continue;
      // O mesmo pedaço já achado por um formato mais certeiro (um token do GitHub dentro de "token = '...'") conta uma vez.
      if ([...seen].some((other) => other.endsWith(`:${value}`))) continue;
      seen.add(key);
      found.push({ kind: shape.kind, value });
    }
  }
  return found;
}

/**
 * Os segredos nas linhas que entram de um diff unificado (`git diff`), com o
 * arquivo e a linha de cada um. Linhas que saem e o contexto não contam.
 */
export function findSecretsInDiff(diff: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const seen = new Set<string>();
  let file = '';
  let line = 0;
  let skipFile = false;
  for (const raw of diff.split(/\r?\n/)) {
    if (raw.startsWith('+++ ')) {
      const name = raw.slice(4).trim();
      file = name === '/dev/null' ? '' : name.replace(/^b\//, '');
      skipFile = !file || SKIPPED_FILES.test(file);
      continue;
    }
    if (raw.startsWith('--- ') || raw.startsWith('diff --git') || raw.startsWith('index ')) continue;
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (raw.startsWith('+')) {
      if (!skipFile) {
        for (const { kind, value } of findSecretsInLine(raw.slice(1), file)) {
          const fingerprint = fingerprintOf(kind, value);
          const key = `${file}:${line}:${fingerprint}`;
          if (seen.has(key)) continue;
          seen.add(key);
          findings.push({ file, line, kind, preview: maskSecret(value), fingerprint });
        }
      }
      line += 1;
    } else if (!raw.startsWith('-') && !raw.startsWith('\\')) {
      line += 1;
    }
  }
  return findings;
}

/** Os achados que ainda contam: tira os que a pessoa disse que são falso alarme. */
export function pendingFindings(findings: readonly SecretFinding[], allowed: readonly string[] = []): SecretFinding[] {
  const ok = new Set(allowed);
  return findings.filter((finding) => !ok.has(finding.fingerprint));
}

/** O modo, pelo que está em Administração; qualquer outra coisa vale como "bloquear". */
export function secretGuardMode(value: string | undefined): SecretGuardMode {
  return value === 'avisar' || value === 'desligado' ? value : 'bloquear';
}

/**
 * Um texto qualquer sem o que parece segredo: para o que sai do app (os
 * ajustes exportados, por exemplo). Volta o texto e se algo foi tirado.
 */
export function withoutSecrets(text: string): { text: string; removed: number } {
  let removed = 0;
  const out = text
    .split('\n')
    .map((line) => {
      let next = line;
      for (const { value } of findSecretsInLine(line)) {
        removed += 1;
        next = next.split(value).join('[segredo]');
      }
      return next;
    })
    .join('\n');
  return { text: out, removed };
}

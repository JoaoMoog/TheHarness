import { describe, expect, it } from 'vitest';
import { IGNORE_MARK, findSecretsInDiff, findSecretsInLine, fingerprintOf, maskSecret, pendingFindings, secretGuardMode, withoutSecrets } from '@shared/domain/review/secret-scan';

// Valores montados aos pedaços, para este próprio arquivo não parecer ter segredos.
const AWS_KEY = ['AKIA', 'Q3XV7PZ2M4KD9WTB'].join('');
const AWS_SECRET = ['wJalrXUtnFEMI', 'K7MDENGbPxRfiCYzz9a8Q1bX2c3'].join('');
const GITHUB = ['ghp_', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('');

const diff = (file: string, ...lines: string[]): string =>
  [`diff --git a/${file} b/${file}`, 'index 1111111..2222222 100644', `--- a/${file}`, `+++ b/${file}`, `@@ -10,2 +10,${lines.length} @@`, ...lines].join('\n');

describe('secret scan', () => {
  it('finds an AWS key, a secret key and a GitHub token on added lines, with the line number', () => {
    const found = findSecretsInDiff(
      diff('src/config.ts', ' const region = "sa-east-1";', `+const key = "${AWS_KEY}";`, `+aws_secret_access_key = ${AWS_SECRET}`, '-const old = 1;', `+const gh = '${GITHUB}';`),
    );
    expect(found.map((each) => [each.file, each.line, each.kind])).toEqual([
      ['src/config.ts', 11, 'aws-key'],
      ['src/config.ts', 12, 'aws-secret'],
      ['src/config.ts', 13, 'github-token'],
    ]);
    // Nunca o valor inteiro.
    for (const each of found) expect(each.preview).toMatch(/…\(\d+\)$/);
    expect(found[0]!.preview).toBe(`AKIA…(${AWS_KEY.length})`);
  });

  it('ignores removed lines and context', () => {
    expect(findSecretsInDiff(diff('a.ts', `-const key = "${AWS_KEY}";`, ` const key2 = "${AWS_KEY}";`))).toEqual([]);
  });

  it('finds connection strings with a password, in both shapes', () => {
    expect(findSecretsInLine('"Default": "Server=db.empresa;Database=app;User Id=sa;Password=Sup3rS3nha!;"').map((each) => each.kind)).toEqual(['connection-string']);
    expect(findSecretsInLine('DATABASE_URL=postgres://app:Sup3rS3nha@db.empresa:5432/app').map((each) => each.kind)).toEqual(['connection-string']);
  });

  it('finds a quoted password, but not placeholders, variables or test files', () => {
    expect(findSecretsInLine('const password = "S3nhaForte!2026";').map((each) => each.kind)).toEqual(['password']);
    expect(findSecretsInLine('const password = "changeme";')).toEqual([]);
    expect(findSecretsInLine('const password = "${DB_PASSWORD}";')).toEqual([]);
    expect(findSecretsInLine('password: process.env.SENHA')).toEqual([]);
    expect(findSecretsInLine('const password = "S3nhaForte!2026";', 'tests/login.test.ts')).toEqual([]);
    // Um formato certeiro conta mesmo num teste.
    expect(findSecretsInLine(`const key = "${AWS_KEY}";`, 'tests/login.test.ts').map((each) => each.kind)).toEqual(['aws-key']);
  });

  it('skips the AWS documentation key, lock files and lines marked as not secret', () => {
    expect(findSecretsInLine(`key = "AKIAIOSFODNN7EXAMPLE"`)).toEqual([]);
    expect(findSecretsInDiff(diff('package-lock.json', `+"integrity": "${AWS_KEY}"`))).toEqual([]);
    expect(findSecretsInLine(`const key = "${AWS_KEY}"; // ${IGNORE_MARK}`)).toEqual([]);
  });

  it('finds a private key block', () => {
    expect(findSecretsInDiff(diff('deploy/key.pem', '+-----BEGIN RSA PRIVATE KEY-----', '+MIIEow...')).map((each) => each.kind)).toEqual(['private-key']);
  });

  it('keeps a finding out once it is said to be a false alarm', () => {
    const found = findSecretsInDiff(diff('a.ts', `+const key = "${AWS_KEY}";`));
    expect(pendingFindings(found, [fingerprintOf('aws-key', AWS_KEY)])).toEqual([]);
    expect(pendingFindings(found, ['00000000'])).toHaveLength(1);
  });

  it('reads the mode, blocking by default', () => {
    expect(secretGuardMode(undefined)).toBe('bloquear');
    expect(secretGuardMode('avisar')).toBe('avisar');
    expect(secretGuardMode('desligado')).toBe('desligado');
    expect(secretGuardMode('qualquer')).toBe('bloquear');
  });

  it('masks short and long values', () => {
    expect(maskSecret('abcdef')).toBe('ab…(6)');
    expect(maskSecret('abcdefghijklmnop')).toBe('abcd…(16)');
  });

  it('takes secrets out of any text', () => {
    const { text, removed } = withoutSecrets(`Use a chave ${AWS_KEY} e o token ${GITHUB}.`);
    expect(removed).toBe(2);
    expect(text).not.toContain(AWS_KEY);
    expect(text).not.toContain(GITHUB);
  });
});

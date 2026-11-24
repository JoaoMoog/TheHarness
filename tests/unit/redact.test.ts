import { describe, expect, it } from 'vitest';
import { redactSecrets } from '@shared/rules/redact';

/* Made-up values in the shapes real tokens have. None of them works anywhere. */
const JWT = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.eyJhdWQiOiI0OTliODRhYyIsImlzcyI6Imh0dHBzIn0.c2lnbmF0dXJlLW1hZGUtdXA';
const OLD_PAT = 'abcdefghijklmnopqrstuvwxyz234567abcdefghijklmnopqrst';
const NEW_PAT = `${'A1b2C3d4E5'.repeat(7)}xyzabc${'AZDO'}Q1w2`;
const GITHUB = 'gho_16C7e42F292c6912E7710c838347Ae178B4a';
const FINE = 'github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz';

describe('taking secrets out of a text', () => {
  it('hides tokens in the shapes Microsoft, GitHub and Azure DevOps use', () => {
    for (const token of [JWT, OLD_PAT, NEW_PAT, GITHUB, FINE]) {
      const out = redactSecrets(`antes ${token} depois`);
      expect(out).not.toContain(token);
      expect(out).toBe('antes [segredo] depois');
    }
  });

  it('keeps the word that says what kind of credential it was', () => {
    expect(redactSecrets('Authorization: Bearer abc.def-ghi_jkl~mno')).toBe('Authorization: Bearer [segredo]');
    expect(redactSecrets('Authorization: Basic OmFiY2RlZmdoaWprbG1ub3A=')).toBe('Authorization: Basic [segredo]');
  });

  it('hides values given after a name that says they are secret', () => {
    expect(redactSecrets('{"accessToken": "qwertyuiop1234", "tokenType": "Bearer"}')).toBe('{"accessToken": "[segredo]", "tokenType": "Bearer"}');
    expect(redactSecrets('password=hunter2hunter2&user=ana')).toBe('password=[segredo]&user=ana');
  });

  it('hides the password inside a proxy address, and keeps the rest', () => {
    expect(redactSecrets('proxy http://ana:s3nh4-forte@proxy.empresa:8080 falhou')).toBe('proxy http://ana:[segredo]@proxy.empresa:8080 falhou');
  });

  it('hides any value it is told is secret, wherever it shows up', () => {
    expect(redactSecrets('o proxy disse: minhasenha123 não serve', ['minhasenha123'])).toBe('o proxy disse: [segredo] não serve');
  });

  it('leaves ordinary text alone', () => {
    const text = 'AADSTS50076: Due to a configuration change made by your administrator, you must use multi-factor authentication.';
    expect(redactSecrets(text)).toBe(text);
    expect(redactSecrets('Portal de Pagamentos (MM) · main · 3 dias', ['ab'])).toBe('Portal de Pagamentos (MM) · main · 3 dias');
  });
});

import { describe, expect, it } from 'vitest';
import { redactSecrets, redactText } from '@shared/kernel/redact';

/* Valores inventados no formato dos tokens de verdade. Nenhum deles funciona em lugar nenhum. */
const JWT = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.eyJhdWQiOiI0OTliODRhYyIsImlzcyI6Imh0dHBzIn0.c2lnbmF0dXJlLW1hZGUtdXA';
const OLD_PAT = 'abcdefghijklmnopqrstuvwxyz234567abcdefghijklmnopqrst';
const NEW_PAT = `${'A1b2C3d4E5'.repeat(7)}xyzabc${'AZDO'}Q1w2`;
const GITHUB = 'gho_16C7e42F292c6912E7710c838347Ae178B4a';
const FINE = 'github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz';

describe('tirando os segredos de um texto', () => {
  it('esconde tokens nos formatos que a Microsoft, o GitHub e o Azure DevOps usam', () => {
    for (const token of [JWT, OLD_PAT, NEW_PAT, GITHUB, FINE]) {
      const out = redactSecrets(`antes ${token} depois`);
      expect(out).not.toContain(token);
      expect(out).toBe('antes [segredo] depois');
    }
  });

  it('mantém a palavra que diz que tipo de credencial era', () => {
    expect(redactSecrets('Authorization: Bearer abc.def-ghi_jkl~mno')).toBe('Authorization: Bearer [segredo]');
    expect(redactSecrets('Authorization: Basic OmFiY2RlZmdoaWprbG1ub3A=')).toBe('Authorization: Basic [segredo]');
  });

  it('esconde valores dados depois de um nome que diz que eles são secretos', () => {
    expect(redactSecrets('{"accessToken": "qwertyuiop1234", "tokenType": "Bearer"}')).toBe('{"accessToken": "[segredo]", "tokenType": "Bearer"}');
    expect(redactSecrets('password=hunter2hunter2&user=ana')).toBe('password=[segredo]&user=ana');
  });

  it('esconde a senha dentro de um endereço de proxy, e mantém o resto', () => {
    expect(redactSecrets('proxy http://ana:s3nh4-forte@proxy.empresa:8080 falhou')).toBe('proxy http://ana:[segredo]@proxy.empresa:8080 falhou');
  });

  it('esconde qualquer valor que disserem ser segredo, onde quer que ele apareça', () => {
    expect(redactSecrets('o proxy disse: minhasenha123 não serve', ['minhasenha123'])).toBe('o proxy disse: [segredo] não serve');
  });

  it('não mexe em texto comum', () => {
    const text = 'AADSTS50076: Due to a configuration change made by your administrator, you must use multi-factor authentication.';
    expect(redactSecrets(text)).toBe(text);
    expect(redactSecrets('Portal de Pagamentos (MM) · main · 3 dias', ['ab'])).toBe('Portal de Pagamentos (MM) · main · 3 dias');
  });
});

describe('um texto que pode ser enviado com segurança', () => {
  it('mantém a forma das palavras e nada do que elas dizem', () => {
    expect(redactText('Marina Duarte: o total é R$ 1.250,00 — às 14:10!')).toBe('Xxxxxx Xxxxxx: x xxxxx x X$ 9.999,99 — xx 99:99!');
  });
});

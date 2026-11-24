import { describe, expect, it, vi } from 'vitest';

// The journal takes kept secrets out through the secrets module, which needs Electron only to encrypt.
vi.mock('electron', () => ({ safeStorage: {} }));

const { journal, maskMessage, maskUrl, note } = await import('../../src/main/connect/journal');

describe('what the diagnostics keep of a connection', () => {
  it("keeps the shape of an Azure DevOps address, and none of the client's names", () => {
    expect(maskUrl('https://dev.azure.com/banco-cliente/Portal%20Pagamentos/_apis/git/repositories?includeAllUrls=true&api-version=7.1')).toBe(
      'https://dev.azure.com/xxxxx-xxxxxxx/Xxxxxx Xxxxxxxxxx/_apis/git/repositories?includeAllUrls=true&api-version=7.1',
    );
    expect(maskUrl('https://proxy.banco.internal:8080/x')).toBe('https://xxxxx.xxxxx.xxxxxxxx:9999/x');
    expect(maskUrl('http://127.0.0.1:4100/empresa-exemplo/_apis/connectionData')).toBe('http://127.0.0.1:4100/xxxxxxx-xxxxxxx/_apis/connectionData');
  });

  it('keeps error codes and what they say, and hides people, names and tokens', () => {
    const said = maskMessage(
      "AADSTS50020: User account 'ana.souza@banco.com.br' from identity provider 'live.com' does not exist in tenant 'Banco SA' and cannot access the application. Trace ID: 3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b Bearer eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.eyJhdWQiOiI0OTliODRhYyJ9.c2lnbmF0dXJl",
    );
    expect(said).toContain('AADSTS50020: User account');
    expect(said).toContain("tenant 'Xxxxx XX'");
    expect(said).not.toMatch(/ana|souza|banco|Banco|3f2a9c1e|eyJ0/);
    expect(said).toContain('Bearer [segredo]');
  });

  it('masks what is noted as it is noted, and keeps only the latest', () => {
    for (let index = 0; index < 305; index++) note('azure devops', { url: 'https://dev.azure.com/banco/_apis/projects', status: 200 });
    note('azure cli', { said: "ERROR: Please run 'az login' to setup account." });
    const kept = journal();
    expect(kept).toHaveLength(300);
    expect(kept.at(-2)).toMatchObject({ what: 'azure devops', url: 'https://dev.azure.com/xxxxx/_apis/projects', status: 200 });
    expect(kept.at(-1)).toMatchObject({ what: 'azure cli', said: "ERROR: Please run 'xx xxxxx' to setup account." });
  });
});

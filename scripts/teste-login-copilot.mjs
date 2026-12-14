// Teste do login novo do GitHub Copilot, fora do app.
//
// Desde a 0.38.0 o app usa o login novo do SDK (account.authenticate, 2.0.12+),
// que trocou o antigo (session.rpc.accounts.login). Este script testa uma
// versão do SDK fora do app: instala numa pasta temporária, faz o login pelo
// navegador, como o app faz, e diz o que o motor achou depois: se a conta
// entrou, se ficou ativa sozinha e se os modelos aparecem. Serve para conferir
// uma versão nova antes de subir. Não imprime token nenhum e não mexe no app.
//
// Uso (no PowerShell, na pasta do TheHarness):
//   node scripts/teste-login-copilot.mjs            (a versão 2.0.12)
//   node scripts/teste-login-copilot.mjs 2.0.13-preview.4
//   node scripts/teste-login-copilot.mjs 2.0.12 --codigo   (login por código, sem abrir o navegador)
//
// No fim, copie o bloco "RESUMO" e mande para o Claude.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const version = args.find((each) => !each.startsWith('--')) ?? '2.0.12';
const byCode = args.includes('--codigo');
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) {
  console.error(`Versão "${version}" não parece uma versão do npm (ex.: 2.0.12).`);
  process.exit(2);
}

const folder = join(tmpdir(), `maestro-teste-sdk-${version}`);
const home = join(folder, 'casa');
mkdirSync(home, { recursive: true });
const summary = { versao: version, sistema: `${process.platform}-${process.arch}` };
const say = (text) => console.log(`\n» ${text}`);

say(`Instalando @microsoft/copilot-sdk@${version} em ${folder} (só desta vez; o app não muda)…`);
if (!existsSync(join(folder, 'package.json'))) spawnSync('npm', ['init', '-y'], { cwd: folder, stdio: 'ignore', shell: process.platform === 'win32' });
const installed = spawnSync('npm', ['install', '--no-audit', '--no-fund', `@microsoft/copilot-sdk@${version}`], { cwd: folder, stdio: 'inherit', shell: process.platform === 'win32' });
if (installed.status !== 0) {
  console.error('Não deu para instalar. Confira a internet ou o proxy e tente de novo.');
  process.exit(1);
}

const require = createRequire(join(folder, 'package.json'));
const sdk = await import(pathToFileURL(require.resolve('@microsoft/copilot-sdk')).href);
const runtimeDir = join(require.resolve(`@microsoft/copilot-sdk-${process.platform}-${process.arch}/package.json`), '..', 'prebuilds', `${process.platform}-${process.arch}`);
const runtime = readdirSync(runtimeDir).find((file) => /^copilot-runtime(\.exe)?$/.test(file));
if (!runtime) {
  console.error(`O motor não veio para ${process.platform}-${process.arch}.`);
  process.exit(1);
}

// O motor não pode pegar um token do ambiente: o teste é do login, não de um token guardado.
const env = { ...process.env };
for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'COPILOT_SDK_AUTH_TOKEN']) delete env[name];

const client = new sdk.CopilotClient({
  mode: 'coding-agent',
  runtime: sdk.RuntimeConnection.forSpawnedStdio({ path: join(runtimeDir, runtime), env, baseDirectory: home }),
  github: { useLoggedInUser: true },
});

const openInBrowser = (url) => {
  const [command, list] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const child = spawn(command, list, { stdio: 'ignore', detached: true });
  child.on('error', () => console.log(`Abra no navegador: ${url}`));
  child.unref();
};

const shortError = (error) => String(error?.message ?? error).replace(/gh[opsu]_[A-Za-z0-9]+/g, '***').slice(0, 300);

try {
  await client.start();
  const before = await client.getAuthStatus();
  summary.antes = before.isAuthenticated ? `já entrava (${before.login ?? 'conta'})` : 'sem login';
  say(`Antes do teste: ${summary.antes}.`);

  const account = client.rpc?.account;
  if (!account?.authenticate) {
    summary.api = 'esta versão não tem account.authenticate';
    throw new Error(summary.api);
  }
  const providers = await account.authProvider.list().catch(() => []);
  summary.provedores = providers.map((each) => `${each.kind}${each.available ? '' : ' (indisponível)'}`).join(', ');

  say(byCode ? 'Começando o login por código…' : 'Começando o login: o navegador vai abrir na página do GitHub. Autorize e volte aqui.');
  const flow = await account.authenticate.begin({ kind: 'gitHub', method: byCode ? 'device-code' : 'web' });
  let step = await account.authenticate.advance(flow);
  for (let turns = 0; turns < 10; turns++) {
    if (step.kind === 'open-url') {
      openInBrowser(step.url);
      step = await account.authenticate.advance(flow);
    } else if (step.kind === 'device-code') {
      say(`Abra ${step.verificationUri} e digite o código ${step.userCode}`);
      openInBrowser(step.verificationUri);
      step = await account.authenticate.advance(flow);
    } else if (step.kind === 'plaintext-consent-required') {
      // Igual ao app: nunca guardar o login em texto puro.
      summary.cofre = 'o motor pediu para guardar em texto puro (sem o Gerenciador de Credenciais); recusado';
      step = await account.authenticate.advance({ ...flow, allowPlaintext: false });
    } else break;
  }
  if (step.kind === 'failed') {
    summary.login = `falhou: ${step.reason} (${shortError(step.message)})`;
    throw new Error(summary.login);
  }
  if (step.kind !== 'completed') {
    summary.login = `não terminou (último passo: ${step.kind})`;
    throw new Error(summary.login);
  }
  summary.login = `deu certo: ${step.account.login} (${step.account.kind})`;
  say(`Login feito como ${step.account.login}.`);

  // A pergunta que decide a troca: a conta salva vale sozinha, ou o app precisa ativá-la?
  const after = await client.getAuthStatus();
  summary.depoisStatus = after.isAuthenticated ? 'ativa sozinha (getAuthStatus diz que entrou)' : `NÃO ativa sozinha: ${after.statusMessage ?? 'sem login'}`;
  const current = await account.getCurrentAuth().catch((error) => ({ erro: shortError(error) }));
  summary.contaAtual = current && 'erro' in current ? current.erro : current ? 'há uma conta atual' : 'nenhuma conta atual';

  const folderForSession = join(home, 'vazio');
  mkdirSync(folderForSession, { recursive: true });
  const session = await client.createSession({ workingDirectory: folderForSession, onPermissionRequest: () => ({ kind: 'denied-interactively-by-user' }) });
  const active = await session.rpc?.account?.getActive?.().catch(() => null);
  summary.sessaoNova = active ? `já vem com a conta ${active.login}` : 'vem sem conta';
  if (!active && session.rpc?.account?.setActive) {
    await session.rpc.account
      .setActive({ accountId: step.account.accountId })
      .then(() => (summary.ativarNaSessao = 'setActive funcionou'))
      .catch((error) => (summary.ativarNaSessao = `setActive falhou: ${shortError(error)}`));
  }
  await session.disconnect().catch(() => undefined);

  const models = await client.listModels().catch((error) => ({ erro: shortError(error) }));
  summary.modelos = Array.isArray(models) ? `${models.length} modelos` : `não listou: ${models.erro}`;
} catch (error) {
  summary.erro ??= shortError(error);
} finally {
  await client.stop().catch(() => undefined);
}

console.log('\n================ RESUMO (copie e mande para o Claude) ================');
for (const [key, value] of Object.entries(summary)) console.log(`${key}: ${value}`);
console.log('=====================================================================\n');
process.exit(0);

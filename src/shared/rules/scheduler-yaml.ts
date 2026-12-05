/**
 * O agendador no Azure DevOps: uma pipeline YAML ("mharness-agendador") que o
 * mharness cria uma vez num projeto e roda uma vez por Subida agendada. Ela
 * espera a hora num job sem agente e, na hora, libera os pull requests e roda
 * a pipeline de produção, sem precisar do app aberto.
 */

/** O nome da pipeline e do repositório dela. */
export const SCHEDULER_NAME = 'mharness-agendador';
export const SCHEDULER_PATH = '/azure-pipelines.yml';
/** A primeira linha diz a versão: um arquivo de outra versão é reescrito. */
export const SCHEDULER_VERSION_LINE = '# mharness-agendador v1';

export const SCHEDULER_YAML = `# mharness-agendador v1
# Criado pelo mharness. Não edite: o app reescreve este arquivo quando muda de versão.
#
# Cada Subida para produção agendada é uma execução desta pipeline:
# 1. "Espera" é um job sem agente (pool: server): espera até a hora marcada sem ocupar máquina.
# 2. "Sobe" liga o "juntar sozinho" dos pull requests da Subida, espera eles entrarem
#    e roda a pipeline de produção de cada repositório, como o app faria. Precisa de
#    Node 18 ou mais novo no agente (os agentes da Microsoft já têm).
trigger: none
pr: none

parameters:
  - name: delayMinutes
    displayName: Minutos até a hora marcada
    type: number
    default: 0
  - name: plan
    displayName: Plano da Subida (gerado pelo mharness)
    type: string
    default: ''
  - name: pool
    displayName: Pool de agentes (vazio usa ubuntu-latest)
    type: string
    default: ''

jobs:
  - job: espera
    displayName: Espera a hora marcada
    pool: server
    # O máximo de um job sem agente é 30 dias.
    timeoutInMinutes: 43200
    steps:
      - task: Delay@1
        inputs:
          delayForMinutes: '\${{ parameters.delayMinutes }}'

  - job: sobe
    displayName: Libera os pull requests e roda a pipeline de produção
    dependsOn: espera
    timeoutInMinutes: 720
    pool:
      \${{ if eq(parameters.pool, '') }}:
        vmImage: ubuntu-latest
      \${{ else }}:
        name: \${{ parameters.pool }}
    steps:
      - checkout: none
      - script: node -e "eval(process.env.MHARNESS_SOBE)"
        displayName: Sobe para produção
        env:
          SYSTEM_ACCESSTOKEN: $(System.AccessToken)
          PLAN: \${{ parameters.plan }}
          MHARNESS_SOBE: |
            // Sobe para produção: liga o "juntar sozinho", espera os pull requests entrarem e roda as pipelines.
            (async () => {
              const api = 'api-version=7.1';
              let org = process.env.SYSTEM_COLLECTIONURI || '';
              if (!org.endsWith('/')) org += '/';
              const headers = { Authorization: 'Bearer ' + process.env.SYSTEM_ACCESSTOKEN, 'Content-Type': 'application/json' };
              const plan = JSON.parse(Buffer.from(process.env.PLAN || '', 'base64').toString('utf8'));
              const esc = encodeURIComponent;
              const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
              const pause = Number(process.env.MHARNESS_PAUSE_MS || 30000);

              async function call(method, url, body) {
                const response = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
                const text = await response.text();
                if (!response.ok) throw new Error(method + ' ' + url.split('?')[0] + ': ' + response.status + ' ' + text.slice(0, 300));
                return text ? JSON.parse(text) : {};
              }
              const tag = (name) => call('PUT', org + esc(process.env.SYSTEM_TEAMPROJECT) + '/_apis/build/builds/' + process.env.BUILD_BUILDID + '/tags/' + esc(name) + '?' + api);
              async function stop(name, message) {
                await tag(name);
                console.log('##vso[task.logissue type=error]' + message);
                process.exit(1);
              }
              const prUrl = (pr) => org + esc(pr.project) + '/_apis/git/repositories/' + esc(pr.repository) + '/pullrequests/' + pr.id + '?' + api;

              // Uma execução que começou tarde demais (agentes ocupados, fila parada) não sobe fora da hora.
              if (Date.now() > Date.parse(plan.deadline)) return stop('mharness:late', 'A hora marcada passou (' + plan.deadline + '). Nada subiu.');

              const me = (await call('GET', org + '_apis/connectionData')).authenticatedUser.id;
              for (const pr of plan.pullRequests) {
                const state = await call('GET', prUrl(pr));
                if (state.status === 'abandoned') return stop('mharness:abandoned', 'O pull request ' + pr.id + ' em ' + pr.repository + ' foi abandonado.');
                if (state.status === 'active') {
                  await call('PATCH', prUrl(pr), {
                    autoCompleteSetBy: { id: me },
                    completionOptions: { mergeStrategy: 'noFastForward', deleteSourceBranch: false, transitionWorkItems: false },
                  });
                  console.log('Pull request ' + pr.id + ' em ' + pr.repository + ': juntar sozinho ligado.');
                }
              }

              const until = Date.now() + Number(plan.mergeWaitMinutes) * 60000;
              for (;;) {
                const open = [];
                for (const pr of plan.pullRequests) {
                  const state = await call('GET', prUrl(pr));
                  if (state.status === 'abandoned') return stop('mharness:abandoned', 'O pull request ' + pr.id + ' em ' + pr.repository + ' foi abandonado.');
                  if (state.status !== 'completed') open.push(pr.repository + ' #' + pr.id);
                }
                if (open.length === 0) break;
                if (Date.now() > until) {
                  return stop('mharness:not-merged', 'Não entraram em ' + plan.mergeWaitMinutes + ' minutos: ' + open.join(', ') + '. Falta aprovação ou um build obrigatório; eles juntam sozinhos quando puderem.');
                }
                console.log('Esperando entrar: ' + open.join(', '));
                await sleep(pause);
              }
              await tag('mharness:merged');

              for (const [index, pipeline] of plan.pipelines.entries()) {
                const run = await call('POST', org + esc(pipeline.project) + '/_apis/pipelines/' + pipeline.id + '/runs?' + api, {
                  resources: { repositories: { self: { refName: 'refs/heads/' + pipeline.branch } } },
                  stagesToSkip: pipeline.stagesToSkip,
                });
                await tag('mharness-run:' + index + ':' + run.id);
                console.log('Pipeline ' + pipeline.id + ' em ' + pipeline.project + ': execução ' + run.id + '.');
              }
              await tag('mharness:done');
            })().catch((error) => {
              console.log('##vso[task.logissue type=error]' + String((error && error.message) || error));
              process.exit(1);
            });
`;

/** O script do passo "Sobe", como a pipeline o roda (para os testes). */
export function schedulerScript(yaml: string = SCHEDULER_YAML): string {
  const marker = 'MHARNESS_SOBE: |\n';
  const from = yaml.indexOf(marker);
  if (from < 0) return '';
  return yaml
    .slice(from + marker.length)
    .split('\n')
    .map((line) => line.slice(12))
    .join('\n')
    .trimEnd();
}

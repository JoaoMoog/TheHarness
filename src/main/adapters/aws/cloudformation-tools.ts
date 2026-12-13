import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import type { CloudEvidence } from '@shared/domain/cloudformation/model';
import { maskAccount } from '@shared/domain/cloudformation/model';
import { localCodePaths, lintTemplate, looksLikeTemplate, requiredParameters, usesSam } from '@shared/domain/cloudformation/lint';
import type { ExternalTool } from '../ai/external-tools';
import { AwsCallError, isRegion, isStackName, readTemplate } from './cloudformation';
import type { CloudFormationClient } from './cloudformation';

/**
 * As ferramentas do especialista em CloudFormation: conferir a conexão da
 * AWS, conferir um modelo do repositório (aqui e, com a AWS, no
 * ValidateTemplate), ver uma pilha e fazer o rascunho da subida, que é
 * apagado em seguida. Nenhuma cria recurso nem executa uma subida. O que cada
 * uma viu vai para a tarefa (`record`), do jeito que a AWS respondeu.
 */

export interface CloudFormationToolsOptions {
  client: CloudFormationClient;
  /** Se há como assinar pedidos à AWS (a conexão da AWS do app). */
  canSign(): boolean;
  /** A região da conexão (AWS_REGION). */
  region(): string;
  /** Os repositórios da tarefa: só arquivos dentro deles podem ser lidos. */
  repositories: ReadonlyArray<{ name: string; path: string }>;
  record(entry: CloudEvidence): void;
  now(): string;
}

/** Um modelo maior que isto nem é lido. */
const FILE_MAX = 1_000_000;

const schema = (properties: Record<string, unknown>, required: string[]): Record<string, unknown> => ({ type: 'object', properties, required, additionalProperties: false });
const asText = (value: unknown): string => JSON.stringify(value);
const arg = (args: unknown, key: string): string => {
  const value = (args as Record<string, unknown> | null)?.[key];
  return typeof value === 'string' ? value.trim() : '';
};

export function cloudformationTools(options: CloudFormationToolsOptions): ExternalTool[] {
  const regionOf = (args: unknown): string => {
    const asked = arg(args, 'regiao');
    if (asked && !isRegion(asked)) throw new Error(`Região "${asked}" não existe nesse formato (ex.: us-east-1, sa-east-1).`);
    return asked || options.region();
  };

  /** Lê um arquivo de um repositório da tarefa, sem sair dele. */
  async function readRepositoryFile(args: unknown): Promise<{ repository: string; file: string; text: string; size: number }> {
    const name = arg(args, 'repositorio');
    const file = arg(args, 'arquivo').replace(/\\/g, '/').replace(/^\/+/, '');
    const repository = options.repositories.find((each) => each.name === name) ?? (options.repositories.length === 1 && !name ? options.repositories[0] : undefined);
    if (!repository) throw new Error(`Repositório "${name}" não é desta tarefa. Use um destes: ${options.repositories.map((each) => each.name).join(', ') || '(nenhum)'}.`);
    if (!file) throw new Error('Diga o caminho do arquivo dentro do repositório.');
    const root = await realpath(repository.path);
    const where = await realpath(resolve(root, file)).catch(() => null);
    if (!where) throw new Error(`O arquivo "${file}" não existe em ${repository.name}.`);
    const way = relative(root, where);
    if (way.startsWith('..') || isAbsolute(way)) throw new Error('Fora da pasta do repositório.');
    const info = await stat(where);
    if (!info.isFile()) throw new Error(`"${file}" não é um arquivo.`);
    if (info.size > FILE_MAX) throw new Error(`"${file}" é grande demais para ser um modelo (${Math.round(info.size / 1024)} KB).`);
    return { repository: repository.name, file, text: await readFile(where, 'utf8'), size: info.size };
  }

  const failed = (error: unknown): { text: string; isError: boolean } => {
    const message = error instanceof AwsCallError ? `A AWS respondeu: ${error.message}` : String((error as Error)?.message ?? error);
    return { text: message, isError: true };
  };

  const noAws = 'A conexão da AWS não está pronta neste computador (Conexões › AWS). Confira só localmente e diga isso na resposta.';

  const repositorio = { type: 'string', description: 'O nome do repositório da tarefa, como aparece no começo do caminho.' };
  const arquivo = { type: 'string', description: 'O caminho do modelo dentro do repositório (ex.: infra/api.yaml).' };
  const regiao = { type: 'string', description: 'A região da AWS (ex.: sa-east-1). Sem ela, a da conexão do app.' };

  return [
    {
      name: 'aws_conexao',
      source: 'aws',
      description: 'Confere a conexão da AWS do app: em que conta e com que usuário ou função ela entra (sts:GetCallerIdentity). Use antes de conferir na AWS.',
      input_schema: schema({ regiao }, []),
      async run(args, signal) {
        if (!options.canSign()) return { text: noAws, isError: true };
        let region = options.region();
        try {
          region = regionOf(args);
          const who = await options.client.whoAmI(region, signal);
          // A conta aparece pela metade; o usuário, só pelo nome final.
          const name = who.arn.split('/').pop() ?? '';
          options.record({ kind: 'identity', at: options.now(), ok: true, account: who.account, who: name, region });
          return { text: asText({ conta: maskAccount(who.account), quem: name, regiao: region }), isError: false };
        } catch (error) {
          options.record({ kind: 'identity', at: options.now(), ok: false, region, problem: String((error as Error)?.message ?? error).slice(0, 300) });
          return failed(error);
        }
      },
    },
    {
      name: 'cfn_conferir_modelo',
      source: 'aws',
      description:
        'Confere um modelo do CloudFormation (ou SAM) do repositório: sintaxe, referências quebradas e as armadilhas do API Gateway (Deployment sem DependsOn, Lambda sem permissão, proxy que não é POST, log sem a função do CloudWatch, certificado na região errada). Com a AWS conectada, também pede à AWS para validar o modelo (ValidateTemplate), sem criar nada.',
      input_schema: schema({ repositorio, arquivo, regiao }, ['arquivo']),
      async run(args, signal) {
        try {
          const file = await readRepositoryFile(args);
          const read = readTemplate(file.text);
          if (read.problem) {
            const finding = { rule: 'syntax', severity: 'error' as const, message: read.problem, fix: 'Corrija a sintaxe do arquivo.' };
            options.record({ kind: 'lint', at: options.now(), repository: file.repository, file: file.file, errors: 1, warnings: 0, findings: [finding] });
            return { text: asText({ modelo: false, achados: [finding] }), isError: false };
          }
          if (!looksLikeTemplate(read.template)) return { text: asText({ modelo: false, aviso: 'Este arquivo não parece um modelo do CloudFormation.' }), isError: false };
          const findings = lintTemplate({ template: read.template, size: file.size, text: file.text });
          let aws: string | null | undefined;
          if (options.canSign() && file.size <= 51_200) {
            try {
              aws = await options.client.validate(file.text, regionOf(args), signal);
            } catch (error) {
              if (signal?.aborted) throw error;
              aws = undefined;
            }
          }
          if (typeof aws === 'string') findings.unshift({ rule: 'aws-validate', severity: 'error', message: `A AWS recusou o modelo: ${aws}`, fix: 'Corrija o que a AWS apontou.' });
          options.record({
            kind: 'lint',
            at: options.now(),
            repository: file.repository,
            file: file.file,
            errors: findings.filter((each) => each.severity === 'error').length,
            warnings: findings.filter((each) => each.severity === 'warning').length,
            findings,
          });
          const local = localCodePaths(read.template);
          return {
            text: asText({
              modelo: true,
              sam: usesSam(read.template),
              aws_validou: aws === null ? 'aceito' : typeof aws === 'string' ? 'recusado' : options.canSign() ? 'não conferido' : 'sem conexão da AWS',
              parametros_sem_padrao: requiredParameters(read.template),
              codigo_local_sam: local,
              achados: findings,
            }),
            isError: false,
          };
        } catch (error) {
          return failed(error);
        }
      },
    },
    {
      name: 'cfn_pilha',
      source: 'aws',
      description: 'Mostra uma pilha do CloudFormation que já existe: estado, por que está assim, parâmetros e saídas (como o endereço da API). Só lê.',
      input_schema: schema({ pilha: { type: 'string', description: 'O nome da pilha.' }, regiao }, ['pilha']),
      async run(args, signal) {
        if (!options.canSign()) return { text: noAws, isError: true };
        try {
          const stack = arg(args, 'pilha');
          if (!isStackName(stack)) return { text: `"${stack}" não é um nome de pilha válido.`, isError: true };
          const found = await options.client.describeStack(stack, regionOf(args), signal);
          return { text: found ? asText({ existe: true, estado: found.status, motivo: found.reason, parametros: found.parameters, saidas: found.outputs, atualizada: found.updated }) : asText({ existe: false }), isError: false };
        } catch (error) {
          return failed(error);
        }
      },
    },
    {
      name: 'cfn_rascunho_subida',
      source: 'aws',
      description:
        'Faz o rascunho da subida de um modelo do repositório numa pilha (um change set que NUNCA é executado e é apagado em seguida; numa pilha nova, a pilha vazia em revisão também é apagada). Mostra o que seria criado, mudado, substituído ou apagado e o que a validação da AWS acusou (propriedade errada, nome que já existe). Não cria nenhum recurso.',
      input_schema: schema(
        {
          repositorio,
          arquivo,
          pilha: { type: 'string', description: 'O nome da pilha (como a pipeline ou o samconfig usam).' },
          regiao,
          parametros: { type: 'object', description: 'Valores dos parâmetros do modelo, quando o repositório diz (arquivo de parâmetros, pipeline). Nunca senhas.', additionalProperties: { type: 'string' } },
        },
        ['arquivo', 'pilha'],
      ),
      async run(args, signal) {
        if (!options.canSign()) return { text: noAws, isError: true };
        let file: Awaited<ReturnType<typeof readRepositoryFile>>;
        let region: string;
        const stack = arg(args, 'pilha');
        try {
          if (!isStackName(stack)) return { text: `"${stack}" não é um nome de pilha válido.`, isError: true };
          region = regionOf(args);
          file = await readRepositoryFile(args);
        } catch (error) {
          return failed(error);
        }
        const skip = (reason: string): { text: string; isError: boolean } => {
          options.record({ kind: 'dry-run', at: options.now(), repository: file.repository, file: file.file, stack, region, status: 'skipped', reason, changes: [], validations: [], cleaned: true });
          return { text: asText({ feito: false, motivo: reason }), isError: false };
        };
        const read = readTemplate(file.text);
        if (read.problem || !looksLikeTemplate(read.template)) return skip(read.problem ?? 'O arquivo não parece um modelo do CloudFormation.');
        if (file.size > 51_200) return skip('O modelo passa de 51 KB: a AWS só aceita assim pelo S3, e o Maestro não sobe arquivos para o S3.');
        const local = localCodePaths(read.template);
        if (local.length > 0) return skip(`O modelo aponta para código neste computador (${local.slice(0, 3).join(', ')}): a AWS só aceita depois do pacote (sam package / aws cloudformation package).`);
        const given = (args as { parametros?: unknown })?.parametros;
        const parameters: Record<string, string> = {};
        if (given && typeof given === 'object') for (const [key, value] of Object.entries(given)) if (typeof value === 'string' || typeof value === 'number') parameters[key] = String(value);
        const declared = read.template && typeof read.template === 'object' && (read.template as Record<string, unknown>)['Parameters'];
        const templateParameters = declared && typeof declared === 'object' ? Object.entries(declared as Record<string, unknown>).map(([name, value]) => ({ name, hasDefault: Boolean(value && typeof value === 'object' && 'Default' in value) })) : [];
        try {
          const result = await options.client.dryRun({ stack, region, templateBody: file.text, parameters, templateParameters, sam: usesSam(read.template) }, signal);
          options.record({ kind: 'dry-run', at: options.now(), repository: file.repository, file: file.file, stack, region, ...result });
          return {
            text: asText({
              feito: result.status !== 'skipped',
              pilha: result.mode === 'create' ? 'nova' : 'já existe',
              resultado: result.status,
              motivo: result.reason,
              mudancas: result.changes.map((each) => ({ acao: each.action, recurso: each.logicalId, tipo: each.type, substitui: each.replacement })),
              validacao_aws: result.validations,
              rascunho_apagado: result.cleaned,
            }),
            isError: false,
          };
        } catch (error) {
          if (signal?.aborted) throw error;
          // O modo ensaio da AWS (Pôr à prova) segurou o rascunho: nada foi criado na conta. Não é falha, é escolha da pessoa.
          if ((error as Error)?.name === 'RehearsalError') {
            const reason = String((error as Error).message);
            options.record({ kind: 'dry-run', at: options.now(), repository: file.repository, file: file.file, stack, region, status: 'skipped', reason, changes: [], validations: [], cleaned: true });
            return { text: asText({ feito: false, ensaio: true, motivo: `${reason} Diga na resposta que o rascunho não foi feito porque o modo ensaio da AWS está ligado (Conexões › Pôr à prova).` }), isError: false };
          }
          options.record({ kind: 'dry-run', at: options.now(), repository: file.repository, file: file.file, stack, region, status: 'failed', reason: String((error as Error)?.message ?? error).slice(0, 500), changes: [], validations: [], cleaned: true });
          return failed(error);
        }
      },
    },
  ];
}

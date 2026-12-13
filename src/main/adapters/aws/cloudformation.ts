import { parse as parseYaml } from 'yaml';
import type { CollectionTag, ScalarTag } from 'yaml';
import type { CfnChange, CfnValidation } from '@shared/domain/cloudformation/model';
import { awsProblem, signed, tag, unescapeXml } from './cloudwatch';
import type { AwsCredentials, CloudWatchSettings } from './cloudwatch';

/**
 * O CloudFormation e o STS, para o especialista em CloudFormation: quem é a
 * conexão da AWS, se o modelo é aceito, como está a pilha e o rascunho da
 * subida (um change set). O rascunho nunca é executado: ele é criado, lido e
 * apagado na mesma hora; numa pilha que ainda não existe, a AWS cria uma pilha
 * vazia "em revisão" (REVIEW_IN_PROGRESS, sem nenhum recurso), que também é
 * apagada, e só se ainda estiver vazia em revisão.
 *
 * Pedidos assinados (SigV4) pela mesma entrada na AWS do Bedrock e do
 * CloudWatch, no protocolo de formulário com resposta em XML.
 */

export interface CloudFormationOptions {
  settings(): CloudWatchSettings;
  fetch: typeof fetch;
  credentials: (settings: CloudWatchSettings) => Promise<AwsCredentials>;
  note?: (what: string, detail?: Record<string, unknown>) => void;
  /** Nos testes, uma AWS de mentira neste computador. */
  endpoint?: (service: 'cloudformation' | 'sts', region: string) => string;
  /** Quanto esperar entre uma olhada e outra no rascunho (os testes encurtam). */
  pollMs?: number;
}

export class AwsCallError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 20_000;
const POLL_MS = 2_000;
/** Quanto o rascunho pode levar para ficar pronto. */
const CHANGE_SET_WAIT_MS = 120_000;
const CHANGE_PAGES = 5;
const EVENT_PAGES = 3;

export const isRegion = (value: string): boolean => /^[a-z]{2}(-[a-z]+)+-\d$/.test(value);
export const isStackName = (value: string): boolean => /^[A-Za-z][-A-Za-z0-9]{0,127}$/.test(value);

/* --------------------------------------------------------------- o modelo */

const FUNCTIONS = ['Base64', 'Cidr', 'FindInMap', 'GetAtt', 'GetAZs', 'ImportValue', 'Join', 'Select', 'Split', 'Sub', 'Transform', 'And', 'Equals', 'If', 'Not', 'Or', 'Length', 'ToJsonString'];

/** As tags curtas do CloudFormation (!Ref, !Sub...), trocadas pela forma longa ({ "Fn::Sub": ... }). */
const CFN_TAGS: Array<ScalarTag | CollectionTag> = [
  { tag: '!Ref', resolve: (value: string) => ({ Ref: value }) },
  { tag: '!Condition', resolve: (value: string) => ({ Condition: value }) },
  ...FUNCTIONS.flatMap((name): Array<ScalarTag | CollectionTag> => [
    {
      tag: `!${name}`,
      resolve: (value: string) => ({ [`Fn::${name}`]: name === 'GetAtt' ? [value.slice(0, value.indexOf('.')), value.slice(value.indexOf('.') + 1)] : value }),
    },
    { tag: `!${name}`, collection: 'seq', resolve: (value) => ({ [`Fn::${name}`]: value.toJSON() }) },
    { tag: `!${name}`, collection: 'map', resolve: (value) => ({ [`Fn::${name}`]: value.toJSON() }) },
  ]),
];

/** Lê um modelo (JSON ou YAML com as tags do CloudFormation). Erro de sintaxe: `problem` diz onde. */
export function readTemplate(text: string): { template?: unknown; problem?: string } {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{')) {
    try {
      return { template: JSON.parse(text) };
    } catch (error) {
      return { problem: `JSON inválido: ${(error as Error).message}` };
    }
  }
  try {
    return { template: parseYaml(text, { customTags: CFN_TAGS, uniqueKeys: true, maxAliasCount: 100, prettyErrors: true }) };
  } catch (error) {
    return { problem: `YAML inválido: ${String((error as Error).message).split('\n')[0]}` };
  }
}

/* ------------------------------------------------------------------ XML */

const members = (xml: string | undefined, listTag: string): string[] => {
  if (!xml) return [];
  const start = xml.indexOf(`<${listTag}>`);
  const end = xml.lastIndexOf(`</${listTag}>`);
  if (start < 0 || end < 0) return [];
  return xml
    .slice(start + listTag.length + 2, end)
    .split('<member>')
    .slice(1);
};

/** As mudanças de recurso de uma resposta do DescribeChangeSet. */
export function parseChanges(xml: string): { changes: CfnChange[]; nextToken?: string } {
  const changes = xml
    .split('<ResourceChange>')
    .slice(1)
    .flatMap((part): CfnChange[] => {
      const logicalId = tag(part, 'LogicalResourceId');
      const action = tag(part, 'Action');
      if (!logicalId || !action) return [];
      const replacement = tag(part.split('<Details>')[0] ?? part, 'Replacement');
      return [{ action, logicalId, type: tag(part, 'ResourceType') ?? '', ...(replacement ? { replacement } : {}) }];
    });
  const tail = xml.slice(Math.max(0, xml.lastIndexOf('</Changes>')));
  const nextToken = tag(tail, 'NextToken');
  return { changes, ...(nextToken ? { nextToken } : {}) };
}

/** Os erros de validação de uma resposta do DescribeEvents (só os que falharam). */
export function parseValidations(xml: string): { validations: CfnValidation[]; failures: string[]; nextToken?: string } {
  const validations: CfnValidation[] = [];
  const failures: string[] = [];
  for (const part of members(xml, 'OperationEvents')) {
    const type = tag(part, 'EventType');
    const reason = tag(part, 'ValidationStatusReason') ?? tag(part, 'ResourceStatusReason') ?? tag(part, 'HookStatusReason');
    if (type === 'VALIDATION_ERROR' && reason) {
      const logicalId = tag(part, 'LogicalResourceId');
      const resourceType = tag(part, 'ResourceType');
      const mode = tag(part, 'ValidationFailureMode');
      const name = tag(part, 'ValidationName');
      const path = tag(part, 'ValidationPath');
      validations.push({ ...(logicalId ? { logicalId } : {}), ...(resourceType ? { type: resourceType } : {}), ...(mode ? { mode } : {}), ...(name ? { name } : {}), reason, ...(path ? { path } : {}) });
    } else if (reason && type !== 'STACK_EVENT' && type !== 'PROGRESS_EVENT') {
      failures.push(reason);
    }
  }
  const tail = xml.slice(Math.max(0, xml.lastIndexOf('</OperationEvents>')));
  const nextToken = tag(tail, 'NextToken');
  return { validations, failures, ...(nextToken ? { nextToken } : {}) };
}

/* -------------------------------------------------------------- o cliente */

export interface StackInfo {
  id: string;
  status: string;
  reason?: string;
  parameters: string[];
  outputs: Array<{ key: string; value: string }>;
  updated?: string;
}

export interface DryRunInput {
  stack: string;
  region: string;
  templateBody: string;
  /** Os parâmetros do modelo e os valores que a pessoa (ou o repositório) deu. */
  parameters: Record<string, string>;
  /** Os nomes dos parâmetros do modelo e quais têm valor padrão. */
  templateParameters: Array<{ name: string; hasDefault: boolean }>;
  sam: boolean;
}

export interface DryRunResult {
  mode?: 'create' | 'update';
  status: 'ok' | 'no-changes' | 'failed' | 'skipped';
  reason?: string;
  changes: CfnChange[];
  validations: CfnValidation[];
  cleaned: boolean;
}

export function createCloudFormation(options: CloudFormationOptions) {
  const note = options.note ?? (() => undefined);
  const pollMs = options.pollMs ?? POLL_MS;

  async function call(service: 'cloudformation' | 'sts', region: string, form: Record<string, string>, signal?: AbortSignal): Promise<string> {
    const settings = options.settings();
    const version = service === 'sts' ? '2011-06-15' : '2010-05-15';
    const body = new URLSearchParams({ ...form, Version: version }).toString();
    const { url, init } = await signed(service, region, await options.credentials(settings), { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' }, body, options.endpoint?.(service, region));
    const started = Date.now();
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const response = await options.fetch(url, { ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    const text = await response.text();
    // Nunca o modelo nem uma chave: só a ação, a região e como terminou.
    note('cloudformation', { service, action: form['Action'], region, status: response.status, ms: Date.now() - started });
    if (!response.ok) {
      const said = awsProblem(response.status, text);
      throw new AwsCallError(tag(text, 'Code') ?? (said.split(':')[0] || 'Error'), said);
    }
    return text;
  }

  const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        },
        { once: true },
      );
    });

  async function describeStack(stack: string, region: string, signal?: AbortSignal): Promise<StackInfo | null> {
    try {
      const xml = await call('cloudformation', region, { Action: 'DescribeStacks', StackName: stack }, signal);
      // Pelo nome, a AWS devolve uma pilha só; os parâmetros e as saídas também são "member", então a pilha é a resposta inteira.
      const part = xml;
      if (!tag(part, 'StackStatus')) return null;
      const reason = tag(part, 'StackStatusReason');
      const updated = tag(part, 'LastUpdatedTime') ?? tag(part, 'CreationTime');
      return {
        id: tag(part, 'StackId') ?? stack,
        status: tag(part, 'StackStatus') ?? '',
        ...(reason ? { reason } : {}),
        parameters: members(part, 'Parameters').flatMap((each) => tag(each, 'ParameterKey') ?? []),
        outputs: members(part, 'Outputs').flatMap((each) => {
          const key = tag(each, 'OutputKey');
          return key ? [{ key, value: tag(each, 'OutputValue') ?? '' }] : [];
        }),
        ...(updated ? { updated } : {}),
      };
    } catch (error) {
      if (error instanceof AwsCallError && /does not exist/i.test(error.message)) return null;
      throw error;
    }
  }

  return {
    /** Quem é a conexão da AWS: a conta e o usuário ou a função (sts:GetCallerIdentity, que não precisa de permissão). */
    async whoAmI(region: string, signal?: AbortSignal): Promise<{ account: string; arn: string }> {
      const xml = await call('sts', region, { Action: 'GetCallerIdentity' }, signal);
      return { account: tag(xml, 'Account') ?? '', arn: tag(xml, 'Arn') ?? '' };
    },

    /** O que a AWS diz do modelo, sem criar nada (cloudformation:ValidateTemplate). Null: aceito. */
    async validate(templateBody: string, region: string, signal?: AbortSignal): Promise<string | null> {
      try {
        await call('cloudformation', region, { Action: 'ValidateTemplate', TemplateBody: templateBody }, signal);
        return null;
      } catch (error) {
        if (error instanceof AwsCallError && error.code === 'ValidationError') return error.message.replace(/^ValidationError:\s*/, '');
        throw error;
      }
    },

    describeStack,

    /**
     * O rascunho da subida: cria o change set, espera ficar pronto, lê o que
     * mudaria e o que a validação da AWS achou, e apaga tudo. Nunca executa.
     */
    async dryRun(input: DryRunInput, signal?: AbortSignal): Promise<DryRunResult> {
      const { region, stack } = input;
      const existing = await describeStack(stack, region, signal);
      if (existing && /_IN_PROGRESS$/.test(existing.status) && existing.status !== 'REVIEW_IN_PROGRESS') {
        return { status: 'skipped', reason: `A pilha está em ${existing.status}: espere terminar antes de conferir.`, changes: [], validations: [], cleaned: true };
      }
      if (existing && existing.status === 'ROLLBACK_COMPLETE') {
        return { status: 'skipped', reason: 'A pilha está em ROLLBACK_COMPLETE (a primeira subida falhou): ela precisa ser apagada antes de subir de novo, e isso é com você.', changes: [], validations: [], cleaned: true };
      }
      const mode: 'create' | 'update' = existing && existing.status !== 'REVIEW_IN_PROGRESS' ? 'update' : 'create';
      if (existing?.status === 'REVIEW_IN_PROGRESS') {
        return { status: 'skipped', reason: 'Já existe uma pilha com esse nome em revisão (REVIEW_IN_PROGRESS), criada por outra pessoa ou ferramenta: não mexi nela.', changes: [], validations: [], cleaned: true };
      }

      const form: Record<string, string> = {
        Action: 'CreateChangeSet',
        StackName: stack,
        ChangeSetName: `maestro-conferencia-${Date.now()}`,
        ChangeSetType: mode === 'create' ? 'CREATE' : 'UPDATE',
        TemplateBody: input.templateBody,
        Description: 'Rascunho do Maestro para conferir a subida. Nunca executado; apagado em seguida.',
        'Capabilities.member.1': 'CAPABILITY_IAM',
        'Capabilities.member.2': 'CAPABILITY_NAMED_IAM',
        ...(input.sam ? { 'Capabilities.member.3': 'CAPABILITY_AUTO_EXPAND' } : {}),
      };
      const missing: string[] = [];
      let index = 0;
      for (const parameter of input.templateParameters) {
        const value = input.parameters[parameter.name];
        if (value !== undefined) {
          index += 1;
          form[`Parameters.member.${index}.ParameterKey`] = parameter.name;
          form[`Parameters.member.${index}.ParameterValue`] = value;
        } else if (mode === 'update' && existing?.parameters.includes(parameter.name)) {
          index += 1;
          form[`Parameters.member.${index}.ParameterKey`] = parameter.name;
          form[`Parameters.member.${index}.UsePreviousValue`] = 'true';
        } else if (!parameter.hasDefault) {
          missing.push(parameter.name);
        }
      }
      if (missing.length > 0) {
        return { mode, status: 'skipped', reason: `Faltam valores para os parâmetros ${missing.join(', ')} (não têm valor padrão).`, changes: [], validations: [], cleaned: true };
      }

      let changeSetId: string | undefined;
      let stackId: string | undefined;
      const attempt = async (): Promise<Omit<DryRunResult, 'cleaned'>> => {
        const created = await call('cloudformation', region, form, signal);
        changeSetId = tag(created, 'Id');
        stackId = tag(created, 'StackId');
        if (!changeSetId) throw new AwsCallError('Unexpected', 'A AWS não devolveu o rascunho.');

        // Espera o rascunho ficar pronto.
        let status = '';
        let statusReason: string | undefined;
        let first = '';
        const until = Date.now() + CHANGE_SET_WAIT_MS;
        while (Date.now() < until) {
          first = await call('cloudformation', region, { Action: 'DescribeChangeSet', ChangeSetName: changeSetId }, signal);
          status = tag(first, 'Status') ?? '';
          statusReason = tag(first, 'StatusReason');
          if (status === 'CREATE_COMPLETE' || status === 'FAILED' || status === 'DELETE_COMPLETE') break;
          await sleep(pollMs, signal);
        }

        const changes: CfnChange[] = [];
        let page = parseChanges(first);
        changes.push(...page.changes);
        for (let more = 1; more < CHANGE_PAGES && page.nextToken; more += 1) {
          page = parseChanges(await call('cloudformation', region, { Action: 'DescribeChangeSet', ChangeSetName: changeSetId, NextToken: page.nextToken }, signal));
          changes.push(...page.changes);
        }

        // O que a validação da AWS antes da subida achou (propriedade errada, nome repetido...).
        const validations: CfnValidation[] = [];
        const failures: string[] = [];
        try {
          let token: string | undefined;
          for (let more = 0; more < EVENT_PAGES; more += 1) {
            const xml = await call('cloudformation', region, { Action: 'DescribeEvents', ChangeSetName: changeSetId, 'Filters.FailedEvents': 'true', ...(token ? { NextToken: token } : {}) }, signal);
            const parsed = parseValidations(xml);
            validations.push(...parsed.validations);
            failures.push(...parsed.failures);
            token = parsed.nextToken;
            if (!token) break;
          }
        } catch (error) {
          // Uma região ou permissão sem o DescribeEvents: segue com o que o rascunho disse.
          if (signal?.aborted) throw error;
        }

        if (status === 'FAILED' && /didn't contain changes|No updates are to be performed/i.test(statusReason ?? '')) {
          return { mode, status: 'no-changes', changes: [], validations };
        }
        if (status !== 'CREATE_COMPLETE') {
          const reason = statusReason ?? failures[0] ?? (status ? `O rascunho terminou em ${status}.` : 'O rascunho não ficou pronto a tempo.');
          return { mode, status: 'failed', reason: unescapeXml(reason).slice(0, 1000), changes, validations };
        }
        const blocking = validations.find((each) => each.mode === 'FAIL');
        return { mode, status: blocking ? 'failed' : 'ok', ...(blocking ? { reason: blocking.reason } : {}), changes, validations };
      };
      let result: Omit<DryRunResult, 'cleaned'>;
      try {
        result = await attempt();
      } catch (error) {
        if (!(error instanceof AwsCallError && error.code === 'ValidationError')) {
          if (changeSetId) await cleanUp(region, changeSetId, mode === 'create' ? stackId : undefined).catch(() => false);
          throw error;
        }
        result = { mode, status: 'failed', reason: error.message.replace(/^ValidationError:\s*/, ''), changes: [], validations: [] };
      }
      // Apaga o rascunho, e a pilha vazia em revisão de uma pilha nova.
      const cleaned = changeSetId ? await cleanUp(region, changeSetId, mode === 'create' ? stackId : undefined).catch(() => false) : true;
      return { ...result, cleaned };
    },
  };

  /** Verdadeiro quando não sobrou nada do rascunho na AWS. Sem o sinal de parar: a limpeza acontece mesmo depois de "Parar". */
  async function cleanUp(region: string, changeSetId: string, reviewStackId: string | undefined): Promise<boolean> {
    if (reviewStackId) {
      // Só a pilha que este rascunho criou, e só se continua vazia em revisão: nada que tenha recurso é apagado.
      // Apagar a pilha em revisão leva o rascunho junto.
      const stack = await describeStack(reviewStackId, region);
      if (stack?.status === 'REVIEW_IN_PROGRESS') {
        await call('cloudformation', region, { Action: 'DeleteStack', StackName: reviewStackId });
        return true;
      }
      if (!stack || stack.status === 'DELETE_COMPLETE') return true;
    }
    await call('cloudformation', region, { Action: 'DeleteChangeSet', ChangeSetName: changeSetId });
    return true;
  }
}

export type CloudFormationClient = ReturnType<typeof createCloudFormation>;

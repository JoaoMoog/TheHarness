import { mkdtemp, mkdir, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { CloudEvidence } from '@shared/domain/cloudformation/model';
import { changesAddress, isRisky, mentionsCloud, readCloudCheckAnswer } from '@shared/domain/cloudformation/model';
import { lintTemplate, localCodePaths, looksLikeTemplate, requiredParameters } from '@shared/domain/cloudformation/lint';
import { alreadyDone, outcomeOf } from '@shared/domain/ai/flows';
import { t } from '@shared/presentation/textos';
import { cleanAsk, cloudCheckActions } from '@shared/application/cloudformation/cloud-check';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { migrate, toPersisted } from '@shared/application/persisted';
import { createCloudFormation, parseChanges, parseValidations, readTemplate } from '../../src/main/adapters/aws/cloudformation';
import { cloudformationTools } from '../../src/main/adapters/aws/cloudformation-tools';
// @ts-expect-error: substituto em JavaScript puro, compartilhado com os testes do app de verdade.
import { FAKE_AWS_KEYS, startFakeAws } from '../fixtures/fake-aws.mjs';

/* ------------------------------------------------------------ os modelos */

const API_YAML = `
AWSTemplateFormatVersion: '2010-09-09'
Parameters:
  Ambiente:
    Type: String
  Memoria:
    Type: Number
    Default: 256
Resources:
  Api:
    Type: AWS::ApiGateway::RestApi
    Properties:
      Name: !Sub "portal-\${Ambiente}"
  Boletos:
    Type: AWS::ApiGateway::Resource
    Properties:
      RestApiId: !Ref Api
      ParentId: !GetAtt Api.RootResourceId
      PathPart: boletos
  BoletosGet:
    Type: AWS::ApiGateway::Method
    Properties:
      RestApiId: !Ref Api
      ResourceId: !Ref Boletos
      HttpMethod: GET
      AuthorizationType: NONE
      Integration:
        Type: AWS_PROXY
        IntegrationHttpMethod: GET
        Uri: !Sub arn:aws:apigateway:\${AWS::Region}:lambda:path/2015-03-31/functions/\${Funcao.Arn}/invocations
  Deploy:
    Type: AWS::ApiGateway::Deployment
    Properties:
      RestApiId: !Ref Api
      StageName: hml
  Stage:
    Type: AWS::ApiGateway::Stage
    Properties:
      RestApiId: !Ref Api
      DeploymentId: !Ref Deploy
      StageName: hml
      MethodSettings:
        - ResourcePath: "/*"
          HttpMethod: "*"
          LoggingLevel: INFO
  Funcao:
    Type: AWS::Lambda::Function
    Properties:
      FunctionName: portal-boletos
      Runtime: nodejs22.x
      Handler: index.handler
      Role: !GetAtt Papel.Arn
      Code:
        ZipFile: "exports.handler = async () => ({ statusCode: 200 })"
  Dominio:
    Type: AWS::ApiGateway::DomainName
    Properties:
      DomainName: api.exemplo.com.br
      CertificateArn: arn:aws:acm:sa-east-1:123456789012:certificate/abc
Outputs:
  Url:
    Value: !Sub https://\${Api}.execute-api.\${AWS::Region}.amazonaws.com/hml
`;

const GOOD_YAML = `
AWSTemplateFormatVersion: '2010-09-09'
Resources:
  Api:
    Type: AWS::ApiGateway::RestApi
    Properties:
      Name: portal
  Get:
    Type: AWS::ApiGateway::Method
    Properties:
      RestApiId: !Ref Api
      ResourceId: !GetAtt Api.RootResourceId
      HttpMethod: GET
      AuthorizationType: NONE
      Integration:
        Type: AWS_PROXY
        IntegrationHttpMethod: POST
        Uri: !Sub arn:aws:apigateway:\${AWS::Region}:lambda:path/2015-03-31/functions/\${Funcao.Arn}/invocations
  Deploy20261213:
    Type: AWS::ApiGateway::Deployment
    DependsOn: [Get]
    Properties:
      RestApiId: !Ref Api
  Funcao:
    Type: AWS::Lambda::Function
    Properties:
      Runtime: nodejs22.x
      Handler: index.handler
      Role: arn:aws:iam::123456789012:role/x
      Code: { ZipFile: "x" }
  Permissao:
    Type: AWS::Lambda::Permission
    Properties:
      Action: lambda:InvokeFunction
      FunctionName: !Ref Funcao
      Principal: apigateway.amazonaws.com
`;

const rules = (text: string): string[] => {
  const read = readTemplate(text);
  return lintTemplate({ template: read.template, size: text.length, text }).map((each) => each.rule);
};

describe('a conferência local de um modelo', () => {
  it('lê YAML com as tags curtas do CloudFormation e JSON', () => {
    const read = readTemplate(API_YAML);
    expect(read.problem).toBeUndefined();
    const resources = (read.template as { Resources: Record<string, { Properties: Record<string, unknown> }> }).Resources;
    expect(resources['Boletos']!.Properties['ParentId']).toEqual({ 'Fn::GetAtt': ['Api', 'RootResourceId'] });
    expect(resources['Boletos']!.Properties['RestApiId']).toEqual({ Ref: 'Api' });
    expect(looksLikeTemplate(read.template)).toBe(true);
    expect(readTemplate('{"Resources": {"A": {"Type": "AWS::SNS::Topic"}}}').template).toEqual({ Resources: { A: { Type: 'AWS::SNS::Topic' } } });
    expect(readTemplate('a: [').problem).toMatch(/YAML inválido/);
    expect(looksLikeTemplate(readTemplate('name: build\nsteps: []').template)).toBe(false);
  });

  it('acha as armadilhas do API Gateway que derrubam a subida', () => {
    const found = rules(API_YAML);
    expect(found).toEqual(
      expect.arrayContaining([
        'deployment-depends-on',
        'deployment-not-redeployed',
        'stage-twice',
        'proxy-post',
        'lambda-permission',
        'logging-role',
        'edge-certificate',
        'bad-reference',
        'fixed-name',
      ]),
    );
    // Os erros vêm antes dos avisos e das dicas.
    const read = readTemplate(API_YAML);
    const severities = lintTemplate({ template: read.template, size: API_YAML.length }).map((each) => each.severity);
    expect(severities.indexOf('warning')).toBeGreaterThan(severities.lastIndexOf('error'));
    // A referência quebrada é o papel que não existe; o resto das referências existe.
    const broken = lintTemplate({ template: read.template, size: 1 }).filter((each) => each.rule === 'bad-reference');
    expect(broken.map((each) => each.message)).toEqual([expect.stringContaining('"Papel"')]);
  });

  it('um modelo bem feito só leva o aviso do Deployment', () => {
    expect(rules(GOOD_YAML)).toEqual(['deployment-not-redeployed']);
  });

  it('modelo grande, sem recursos, segredo escrito, SAM com código local e parâmetros sem padrão', () => {
    expect(rules('AWSTemplateFormatVersion: "2010-09-09"\nResources: {}')).toEqual(['no-resources']);
    const big = `${GOOD_YAML}\n# ${'x'.repeat(52_000)}`;
    expect(rules(big)).toContain('too-big');
    expect(rules(`${GOOD_YAML}\n  Chave:\n    Type: AWS::RDS::DBInstance\n    Properties:\n      Password: "Xk9pLm2qWz"\n`)).toContain('secret');
    const sam = readTemplate('Transform: AWS::Serverless-2016-10-31\nResources:\n  Fn:\n    Type: AWS::Serverless::Function\n    Properties:\n      CodeUri: ./src\n      Handler: a.b\n').template;
    expect(localCodePaths(sam)).toEqual(['Fn.CodeUri']);
    expect(requiredParameters(readTemplate(API_YAML).template)).toEqual(['Ambiente']);
  });

  it('API HTTP: PayloadFormatVersion e a permissão da Lambda', () => {
    const http = `
Resources:
  Api: { Type: AWS::ApiGatewayV2::Api, Properties: { Name: a, ProtocolType: HTTP } }
  Integ: { Type: AWS::ApiGatewayV2::Integration, Properties: { ApiId: !Ref Api, IntegrationType: AWS_PROXY, IntegrationUri: arn:x } }
  Rota: { Type: AWS::ApiGatewayV2::Route, Properties: { ApiId: !Ref Api, RouteKey: "GET /a", Target: !Sub "integrations/\${Integ}" } }
`;
    expect(rules(http)).toEqual(expect.arrayContaining(['payload-format', 'lambda-permission']));
  });
});

describe('o que a IA respondeu e o que a subida muda', () => {
  it('confere a resposta da IA e tira segredos dela', () => {
    expect(readCloudCheckAnswer('{"verdict":"talvez","summary":"x"}')).toBeNull();
    const answer = readCloudCheckAnswer({
      verdict: 'will-fail',
      summary: 'Vai falhar.',
      problems: [{ where: 'api.yaml', what: 'Sem DependsOn', fix: 'Ponha DependsOn', severity: 'grave' }, { what: '' }],
      impact: ['nada'],
      checked: ['api.yaml'],
      next: [],
    });
    expect(answer?.problems).toEqual([{ where: 'api.yaml', what: 'Sem DependsOn', fix: 'Ponha DependsOn', severity: 'warning' }]);
  });

  it('substituir a RestApi muda o endereço; mudar a Lambda sem substituir, não', () => {
    expect(changesAddress({ action: 'Modify', logicalId: 'Api', type: 'AWS::ApiGateway::RestApi', replacement: 'True' })).toBe(true);
    expect(changesAddress({ action: 'Modify', logicalId: 'Fn', type: 'AWS::Lambda::Function', replacement: 'True' })).toBe(false);
    expect(isRisky({ action: 'Modify', logicalId: 'Fn', type: 'AWS::Lambda::Function', replacement: 'False' })).toBe(false);
    expect(isRisky({ action: 'Remove', logicalId: 'Tabela', type: 'AWS::DynamoDB::Table' })).toBe(true);
    expect(mentionsCloud({ title: 'Nova rota no API Gateway', summary: '' })).toBe(true);
    expect(mentionsCloud({ title: 'Ajustar texto do botão', summary: 'Na tela de login' })).toBe(false);
  });

  it('cleanAsk só deixa pilha e região no formato da AWS', () => {
    expect(cleanAsk({ stack: ' portal-api-hml ', region: 'SA-EAST-1', question: ' ' })).toEqual({ stack: 'portal-api-hml', region: 'sa-east-1' });
    expect(cleanAsk({ stack: 'rm -rf /', region: 'brasil' })).toEqual({});
  });

  it('lê as mudanças e a validação da AWS (XML)', () => {
    const changes = parseChanges(
      '<Changes><member><ResourceChange><Action>Modify</Action><LogicalResourceId>Api</LogicalResourceId><ResourceType>AWS::ApiGateway::RestApi</ResourceType><Replacement>True</Replacement><Details><member><Target><RequiresRecreation>Always</RequiresRecreation></Target></member></Details></ResourceChange></member></Changes><NextToken>abc</NextToken>',
    );
    expect(changes).toEqual({ changes: [{ action: 'Modify', logicalId: 'Api', type: 'AWS::ApiGateway::RestApi', replacement: 'True' }], nextToken: 'abc' });
    const events = parseValidations(
      '<OperationEvents><member><EventType>VALIDATION_ERROR</EventType><LogicalResourceId>Fila</LogicalResourceId><ValidationFailureMode>FAIL</ValidationFailureMode><ValidationName>NAME_CONFLICT</ValidationName><ValidationStatusReason>Resource with name fila already exists</ValidationStatusReason></member></OperationEvents>',
    );
    expect(events.validations).toEqual([{ logicalId: 'Fila', mode: 'FAIL', name: 'NAME_CONFLICT', reason: 'Resource with name fila already exists' }]);
  });
});

/* -------------------------------------------- o rascunho na AWS de mentira */

describe('o rascunho da subida na AWS de mentira', () => {
  let fake: { url: string; cfn: { actions: Array<{ action: string; form: Record<string, string> }>; stacks: Map<string, { status: string }>; changeSets: Map<string, unknown> }; close(): Promise<void> } | undefined;
  afterEach(async () => {
    await fake?.close();
    fake = undefined;
  });

  const client = (url: string) =>
    createCloudFormation({
      settings: () => ({ region: 'us-east-1', ...FAKE_AWS_KEYS }),
      credentials: async () => FAKE_AWS_KEYS,
      fetch,
      endpoint: () => url,
      pollMs: 1,
    });

  const input = (stack: string) => ({ stack, region: 'us-east-1', templateBody: GOOD_YAML, parameters: {}, templateParameters: [], sam: false });

  it('pilha nova: cria o rascunho, lê, e apaga a pilha vazia em revisão; nunca executa', async () => {
    fake = await startFakeAws();
    const result = await client(fake!.url).dryRun(input('portal-api-hml'));
    expect(result).toMatchObject({ mode: 'create', status: 'ok', cleaned: true, changes: [{ action: 'Add', logicalId: 'Api', type: 'AWS::ApiGateway::RestApi' }] });
    const actions = fake!.cfn.actions.map((each) => each.action);
    expect(actions).not.toContain('ExecuteChangeSet');
    expect(actions).toContain('DeleteStack');
    expect(fake!.cfn.stacks.get('portal-api-hml')!.status).toBe('DELETE_COMPLETE');
    expect(fake!.cfn.changeSets.size).toBe(0);
    const created = fake!.cfn.actions.find((each) => each.action === 'CreateChangeSet')!.form;
    expect(created['ChangeSetType']).toBe('CREATE');
  });

  it('pilha que existe: UPDATE com os parâmetros anteriores, mostra o que seria substituído e apaga só o rascunho', async () => {
    fake = await startFakeAws({
      stacks: { 'portal-api-hml': { status: 'UPDATE_COMPLETE', parameters: ['Ambiente'] } },
      changeSet: { status: 'CREATE_COMPLETE', changes: [{ action: 'Modify', logicalId: 'Api', type: 'AWS::ApiGateway::RestApi', replacement: 'True' }] },
    });
    const result = await client(fake!.url).dryRun({ ...input('portal-api-hml'), templateParameters: [{ name: 'Ambiente', hasDefault: false }] });
    expect(result).toMatchObject({ mode: 'update', status: 'ok', cleaned: true });
    expect(changesAddress(result.changes[0]!)).toBe(true);
    const actions = fake!.cfn.actions.map((each) => each.action);
    expect(actions).not.toContain('DeleteStack');
    expect(actions).toContain('DeleteChangeSet');
    expect(fake!.cfn.stacks.get('portal-api-hml')!.status).toBe('UPDATE_COMPLETE');
    const created = fake!.cfn.actions.find((each) => each.action === 'CreateChangeSet')!.form;
    expect(created['Parameters.member.1.UsePreviousValue']).toBe('true');
  });

  it('a validação da AWS recusa (nome que já existe): o rascunho falha e é apagado', async () => {
    fake = await startFakeAws({
      changeSet: { status: 'FAILED', reason: 'The following hook(s)/validation failed: [AWS::EarlyValidation::ResourceExistenceCheck]', validations: [{ logicalId: 'Funcao', type: 'AWS::Lambda::Function', reason: 'Resource with name portal-boletos already exists' }] },
    });
    const result = await client(fake!.url).dryRun(input('portal-api-hml'));
    expect(result.status).toBe('failed');
    expect(result.validations[0]).toMatchObject({ logicalId: 'Funcao', mode: 'FAIL', reason: expect.stringContaining('already exists') });
    expect(result.cleaned).toBe(true);
    expect(fake!.cfn.stacks.get('portal-api-hml')!.status).toBe('DELETE_COMPLETE');
  });

  it('não mexe em pilha ocupada nem em ROLLBACK_COMPLETE, e diz o parâmetro que falta', async () => {
    fake = await startFakeAws({ stacks: { ocupada: { status: 'UPDATE_IN_PROGRESS' }, quebrada: { status: 'ROLLBACK_COMPLETE' } } });
    const aws = client(fake!.url);
    expect((await aws.dryRun(input('ocupada'))).status).toBe('skipped');
    expect((await aws.dryRun(input('quebrada'))).reason).toMatch(/ROLLBACK_COMPLETE/);
    const missing = await aws.dryRun({ ...input('nova'), templateParameters: [{ name: 'Ambiente', hasDefault: false }] });
    expect(missing).toMatchObject({ status: 'skipped', reason: expect.stringContaining('Ambiente') });
    expect(fake!.cfn.actions.map((each) => each.action)).not.toContain('CreateChangeSet');
  });

  it('as ferramentas do agente: conexão, conferência, e nada fora do repositório', async () => {
    fake = await startFakeAws();
    const root = await mkdtemp(join(tmpdir(), 'maestro-cfn-'));
    const repo = join(root, 'portal-api');
    await mkdir(join(repo, 'infra'), { recursive: true });
    await writeFile(join(repo, 'infra', 'api.yaml'), API_YAML);
    await writeFile(join(root, 'segredo.yaml'), 'senha: 123');
    await symlink(join(root, 'segredo.yaml'), join(repo, 'link.yaml'));
    const seen: CloudEvidence[] = [];
    const tools = cloudformationTools({
      client: client(fake!.url),
      canSign: () => true,
      region: () => 'us-east-1',
      repositories: [{ name: 'portal-api', path: repo }],
      record: (entry) => seen.push(entry),
      now: () => '2026-12-13T12:00:00.000Z',
    });
    const tool = (name: string) => tools.find((each) => each.name === name)!;

    const who = await tool('aws_conexao').run({});
    expect(JSON.parse(who.text)).toEqual({ conta: '1234••••9012', quem: 'maestro-dev', regiao: 'us-east-1' });

    const lint = await tool('cfn_conferir_modelo').run({ repositorio: 'portal-api', arquivo: 'infra/api.yaml' });
    const said = JSON.parse(lint.text) as { aws_validou: string; achados: Array<{ rule: string }>; parametros_sem_padrao: string[] };
    expect(said.aws_validou).toBe('aceito');
    expect(said.achados.map((each) => each.rule)).toContain('deployment-depends-on');
    expect(said.parametros_sem_padrao).toEqual(['Ambiente']);

    expect((await tool('cfn_conferir_modelo').run({ repositorio: 'portal-api', arquivo: '../segredo.yaml' })).isError).toBe(true);
    expect((await tool('cfn_conferir_modelo').run({ repositorio: 'portal-api', arquivo: 'link.yaml' })).text).toMatch(/Fora da pasta/);
    expect((await tool('cfn_rascunho_subida').run({ repositorio: 'portal-api', arquivo: 'infra/api.yaml', pilha: 'x; rm' })).isError).toBe(true);

    const dry = await tool('cfn_rascunho_subida').run({ repositorio: 'portal-api', arquivo: 'infra/api.yaml', pilha: 'portal-api-hml', parametros: { Ambiente: 'hml' } });
    expect(JSON.parse(dry.text)).toMatchObject({ feito: true, pilha: 'nova', resultado: 'ok', rascunho_apagado: true });
    expect(seen.map((each) => each.kind)).toEqual(['identity', 'lint', 'dry-run']);

    // Sem a conexão da AWS, só a conferência no computador.
    const offline = cloudformationTools({ client: client(fake!.url), canSign: () => false, region: () => 'us-east-1', repositories: [{ name: 'portal-api', path: repo }], record: () => undefined, now: () => '' });
    expect((await offline.find((each) => each.name === 'aws_conexao')!.run({})).isError).toBe(true);
    expect(JSON.parse((await offline.find((each) => each.name === 'cfn_conferir_modelo')!.run({ arquivo: 'infra/api.yaml' })).text).aws_validou).toBe('sem conexão da AWS');
  });
});

/* ------------------------------------------- o especialista numa tarefa */

describe('"Conferir CloudFormation" numa tarefa', () => {
  function setup() {
    let snapshot: Snapshot = buildSampleSnapshot(new Date('2026-12-13T12:00:00.000Z'));
    let sequence = 0;
    const read = (): Snapshot => snapshot;
    const write = (next: Snapshot): void => {
      snapshot = next;
    };
    const context = () => ({ now: '2026-12-13T12:00:00.000Z', newId: (prefix: string) => `${prefix}-${++sequence}` });
    const actions = cloudCheckActions({ read, write, context, services: createFakeServices({ delayMs: 0, projects: () => snapshot.azureProjects }), progressEveryMs: 0 });
    return { read, write, actions };
  }

  it('roda o especialista, junta o que a AWS respondeu e não guarda no disco', async () => {
    const { read, actions } = setup();
    const task = read().tasks.find((each) => {
      const system = read().systems.find((one) => one.id === each.systemId);
      return system?.aiAllowed && read().repositories.some((repository) => system.repositoryIds.includes(repository.id) && repository.localPath);
    })!;
    expect(task).toBeDefined();
    const started = actions.beginCloudCheck(task.id, { stack: 'portal-api-hml', region: 'sa-east-1' });
    expect(read().tasks.find((each) => each.id === task.id)!.cloudCheck?.status).toBe('running');
    actions.recordCloudEvidence(task.id, { kind: 'identity', at: '2026-12-13T12:00:00.000Z', ok: true, account: '999988887777', who: 'eu', region: 'sa-east-1' });
    await started.done;
    const run = read().tasks.find((each) => each.id === task.id)!.cloudCheck!;
    expect(run.status).toBe('done');
    expect(run.answer?.verdict).toBe('will-fail');
    expect(run.ask).toEqual({ stack: 'portal-api-hml', region: 'sa-east-1' });
    expect(run.evidence.map((each) => each.kind)).toEqual(['identity', 'identity', 'lint', 'dry-run']);
    // O gasto entra na conta da tarefa, como "Conferir CloudFormation".
    expect(read().tasks.find((each) => each.id === task.id)!.aiSpend?.byKind['cloud-check']?.credits).toBeGreaterThan(0);
    // O fluxo: "vai falhar" para para a pessoa olhar.
    const after = read().tasks.find((each) => each.id === task.id)!;
    expect(alreadyDone(after, 'cloudformation')).toBe(true);
    expect(outcomeOf(after, 'cloudformation', t.flows.outcome).kind).toBe('hold');
    // Fica guardada inteira: fechar o app não joga fora a conferência (e o que ela custou).
    const kept = JSON.parse(JSON.stringify(toPersisted(read())));
    const back = migrate(kept).tasks.find((each) => each.id === task.id)!;
    expect(back.cloudCheck).toEqual(run);
  });

  it('tarefa sem código: não chama a IA e diz por quê', async () => {
    const { read, write, actions } = setup();
    const task = read().tasks[0]!;
    write({ ...read(), tasks: read().tasks.map((each) => (each.id === task.id ? { ...each, systemId: undefined } : each)) });
    await actions.beginCloudCheck(task.id).done;
    expect(read().tasks.find((each) => each.id === task.id)!.cloudCheck).toMatchObject({ status: 'failed', problem: 'no-code' });
  });
});

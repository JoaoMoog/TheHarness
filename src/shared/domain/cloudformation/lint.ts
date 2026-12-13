import { findSecretsInLine } from '../review/secret-scan';
import type { CfnFinding } from './model';

/**
 * A conferência local de um modelo do CloudFormation, sem falar com a AWS: o
 * que dá para saber só lendo o arquivo. O foco é o que mais derruba uma subida
 * de API Gateway (Deployment sem DependsOn, Lambda sem permissão, proxy que não
 * é POST, log sem a função do CloudWatch na conta, certificado na região
 * errada), mais as referências quebradas que a AWS só acusa no meio da subida.
 *
 * Recebe o modelo já lido (JSON, ou YAML com as tags curtas !Ref, !Sub...
 * trocadas pela forma longa) e devolve os achados, do mais grave ao mais leve.
 */

/** A AWS recusa um TemplateBody maior que isto: precisa subir o arquivo para o S3 antes. */
export const TEMPLATE_BODY_MAX = 51_200;
/** O máximo de recursos de uma pilha. */
export const RESOURCES_MAX = 500;

const PSEUDO = new Set([
  'AWS::AccountId',
  'AWS::NotificationARNs',
  'AWS::NoValue',
  'AWS::Partition',
  'AWS::Region',
  'AWS::StackId',
  'AWS::StackName',
  'AWS::URLSuffix',
]);

/** Recursos em que um nome fixo impede a AWS de substituir sem apagar antes (a subida falha com "já existe"). */
const FIXED_NAMES: Readonly<Record<string, string>> = {
  'AWS::Lambda::Function': 'FunctionName',
  'AWS::DynamoDB::Table': 'TableName',
  'AWS::S3::Bucket': 'BucketName',
  'AWS::IAM::Role': 'RoleName',
  'AWS::SQS::Queue': 'QueueName',
  'AWS::SNS::Topic': 'TopicName',
  'AWS::Logs::LogGroup': 'LogGroupName',
};

type Doc = Record<string, unknown>;
const isObject = (value: unknown): value is Doc => typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

interface Resource {
  id: string;
  type: string;
  properties: Doc;
  dependsOn: string[];
  raw: Doc;
}

function resourcesOf(doc: Doc): Resource[] {
  const resources = isObject(doc['Resources']) ? doc['Resources'] : {};
  return Object.entries(resources).flatMap(([id, raw]): Resource[] => {
    if (!isObject(raw)) return [{ id, type: '', properties: {}, dependsOn: [], raw: {} }];
    const dependsOn = Array.isArray(raw['DependsOn']) ? raw['DependsOn'].filter((each): each is string => typeof each === 'string') : str(raw['DependsOn']) ? [raw['DependsOn'] as string] : [];
    return [{ id, type: str(raw['Type']) ?? '', properties: isObject(raw['Properties']) ? raw['Properties'] : {}, dependsOn, raw }];
  });
}

/** Todas as referências (Ref, Fn::GetAtt, ${X} do Fn::Sub) que um pedaço do modelo faz, com onde estão. */
function referencesIn(value: unknown, path: string, out: Array<{ name: string; path: string; kind: 'Ref' | 'GetAtt' | 'Sub' }>): void {
  if (Array.isArray(value)) {
    value.forEach((each, index) => referencesIn(each, `${path}/${index}`, out));
    return;
  }
  if (!isObject(value)) return;
  for (const [key, inner] of Object.entries(value)) {
    if (key === 'Ref' && typeof inner === 'string') out.push({ name: inner, path, kind: 'Ref' });
    else if (key === 'Fn::GetAtt') {
      const target = Array.isArray(inner) ? str(inner[0]) : str(inner)?.split('.')[0];
      if (target) out.push({ name: target, path, kind: 'GetAtt' });
    } else if (key === 'Fn::Sub') {
      const text = Array.isArray(inner) ? str(inner[0]) : str(inner);
      const local = Array.isArray(inner) && isObject(inner[1]) ? new Set(Object.keys(inner[1])) : new Set<string>();
      for (const match of (text ?? '').matchAll(/\$\{([^}!]+)\}/g)) {
        const name = match[1]!.trim().split('.')[0]!;
        if (!local.has(name)) out.push({ name, path, kind: 'Sub' });
      }
      if (Array.isArray(inner)) referencesIn(inner[1], `${path}/Fn::Sub`, out);
    }
    if (key !== 'Fn::Sub') referencesIn(inner, `${path}/${key}`, out);
  }
}

/** Se um valor aponta para uma Lambda (o ARN de integração do API Gateway, com Fn::GetAtt ou Fn::Sub). */
function mentionsLambda(value: unknown): boolean {
  const text = JSON.stringify(value ?? '');
  return /lambda:path\/2015-03-31\/functions/.test(text);
}

/** O nome do recurso de RestApi que um método usa (Ref RestApiId), quando dá para saber. */
const restApiOf = (properties: Doc): string | undefined => (isObject(properties['RestApiId']) ? str(properties['RestApiId']['Ref']) : undefined);

/** A região de um ARN de certificado, quando é um texto (não uma referência). */
const certificateRegion = (value: unknown): string | undefined => str(value)?.match(/^arn:aws[\w-]*:acm:([a-z0-9-]+):/)?.[1];

function endpointTypes(properties: Doc): string[] {
  const config = isObject(properties['EndpointConfiguration']) ? properties['EndpointConfiguration'] : undefined;
  const types = config && Array.isArray(config['Types']) ? config['Types'].filter((each): each is string => typeof each === 'string') : [];
  return types;
}

export interface LintInput {
  /** O modelo já lido. */
  template: unknown;
  /** O tamanho do arquivo, em bytes. */
  size: number;
  /** O texto do arquivo, para procurar segredos escritos nele. */
  text?: string;
}

/** Se o arquivo lido parece um modelo do CloudFormation (ou do SAM). */
export function looksLikeTemplate(template: unknown): boolean {
  if (!isObject(template)) return false;
  if ('AWSTemplateFormatVersion' in template) return true;
  const transform = JSON.stringify(template['Transform'] ?? '');
  if (transform.includes('AWS::Serverless')) return true;
  if (!isObject(template['Resources'])) return false;
  return Object.values(template['Resources']).some((each) => isObject(each) && /^(AWS|Custom|Alexa)::/.test(str(each['Type']) ?? ''));
}

/** Se o modelo usa o SAM (Transform AWS::Serverless): a AWS precisa do CAPABILITY_AUTO_EXPAND. */
export const usesSam = (template: unknown): boolean => isObject(template) && JSON.stringify(template['Transform'] ?? '').includes('AWS::Serverless');

/** As propriedades do SAM que apontam para código neste computador: o rascunho na AWS precisa do pacote antes (sam package). */
export function localCodePaths(template: unknown): string[] {
  if (!isObject(template)) return [];
  return resourcesOf(template).flatMap((resource) =>
    ['CodeUri', 'ContentUri', 'DefinitionUri'].flatMap((key) => {
      const value = str(resource.properties[key]);
      return value && !/^s3:\/\//.test(value) ? [`${resource.id}.${key}`] : [];
    }),
  );
}

/** Os parâmetros do modelo que não têm valor padrão: a subida precisa receber um valor. */
export function requiredParameters(template: unknown): string[] {
  if (!isObject(template) || !isObject(template['Parameters'])) return [];
  return Object.entries(template['Parameters']).flatMap(([name, value]) => (isObject(value) && !('Default' in value) ? [name] : []));
}

export function lintTemplate(input: LintInput): CfnFinding[] {
  const out: CfnFinding[] = [];
  const add = (finding: CfnFinding): void => {
    out.push(finding);
  };
  const doc = input.template;
  if (!isObject(doc) || !isObject(doc['Resources']) || Object.keys(doc['Resources']).length === 0) {
    add({ rule: 'no-resources', severity: 'error', message: 'O modelo não tem a seção Resources (ou ela está vazia).', fix: 'Todo modelo precisa de ao menos um recurso em Resources.' });
    return out;
  }
  const resources = resourcesOf(doc);
  const ids = new Set(resources.map((each) => each.id));
  const parameters = new Set(isObject(doc['Parameters']) ? Object.keys(doc['Parameters']) : []);
  const conditions = new Set(isObject(doc['Conditions']) ? Object.keys(doc['Conditions']) : []);
  const sam = usesSam(doc);

  if (input.size > TEMPLATE_BODY_MAX) {
    add({
      rule: 'too-big',
      severity: 'warning',
      message: `O arquivo tem ${Math.round(input.size / 1024)} KB: a AWS só aceita até 51 KB direto no pedido.`,
      fix: 'Suba o modelo para um bucket do S3 e use TemplateURL (o "aws cloudformation package" ou "sam deploy" já fazem isso).',
    });
  }
  if (resources.length > RESOURCES_MAX) {
    add({ rule: 'too-many', severity: 'error', message: `O modelo tem ${resources.length} recursos; uma pilha aceita até ${RESOURCES_MAX}.`, fix: 'Separe em pilhas aninhadas (AWS::CloudFormation::Stack).' });
  }

  // O tipo de cada recurso e as dependências.
  for (const resource of resources) {
    if (!resource.type) {
      add({ rule: 'no-type', severity: 'error', resource: resource.id, path: `Resources/${resource.id}`, message: `${resource.id} não tem Type.`, fix: 'Diga o tipo do recurso, por exemplo AWS::ApiGateway::RestApi.' });
    } else if (!/^(AWS|Custom|Alexa)::[A-Za-z0-9]+(::[A-Za-z0-9]+)?$/.test(resource.type) && !/^[A-Za-z0-9]+::[A-Za-z0-9]+::[A-Za-z0-9]+(::MODULE)?$/.test(resource.type)) {
      add({ rule: 'bad-type', severity: 'error', resource: resource.id, path: `Resources/${resource.id}/Type`, message: `O tipo "${resource.type}" de ${resource.id} não existe nesse formato.`, fix: 'Confira a grafia: AWS::Serviço::Recurso.' });
    }
    for (const target of resource.dependsOn) {
      if (!ids.has(target)) add({ rule: 'bad-depends-on', severity: 'error', resource: resource.id, path: `Resources/${resource.id}/DependsOn`, message: `${resource.id} depende de "${target}", que não existe no modelo.`, fix: 'Corrija o nome em DependsOn ou crie o recurso.' });
    }
    const condition = str(resource.raw['Condition']);
    if (condition && !conditions.has(condition)) add({ rule: 'bad-condition', severity: 'error', resource: resource.id, path: `Resources/${resource.id}/Condition`, message: `${resource.id} usa a condição "${condition}", que não existe em Conditions.`, fix: 'Crie a condição ou corrija o nome.' });
  }

  // As referências que não levam a lugar nenhum.
  const refs: Array<{ name: string; path: string; kind: 'Ref' | 'GetAtt' | 'Sub' }> = [];
  referencesIn(doc['Resources'], 'Resources', refs);
  referencesIn(doc['Outputs'], 'Outputs', refs);
  const seenRefs = new Set<string>();
  for (const ref of refs) {
    const known = ids.has(ref.name) || (ref.kind !== 'GetAtt' && (parameters.has(ref.name) || PSEUDO.has(ref.name)));
    // O SAM cria recursos por conta própria (ServerlessRestApi, <Função>Role...): não dá para conferir sem ele.
    if (known || (sam && /^Serverless|Role$|Stage$|Deployment$|Version$|Alias$/.test(ref.name))) continue;
    const key = `${ref.kind}:${ref.name}`;
    if (seenRefs.has(key)) continue;
    seenRefs.add(key);
    add({
      rule: 'bad-reference',
      severity: 'error',
      path: ref.path,
      resource: ref.path.split('/')[1],
      message: `${ref.kind === 'GetAtt' ? 'Fn::GetAtt' : ref.kind === 'Sub' ? 'Fn::Sub' : 'Ref'} aponta para "${ref.name}", que não é recurso${ref.kind === 'GetAtt' ? '' : ' nem parâmetro'} do modelo.`,
      fix: 'Corrija o nome ou crie o recurso/parâmetro. A AWS só acusa isso quando a subida já começou.',
    });
  }

  // API Gateway (REST, v1).
  const methods = resources.filter((each) => each.type === 'AWS::ApiGateway::Method');
  const deployments = resources.filter((each) => each.type === 'AWS::ApiGateway::Deployment');
  const stages = resources.filter((each) => each.type === 'AWS::ApiGateway::Stage');
  const permissions = resources.filter((each) => each.type === 'AWS::Lambda::Permission' && /apigateway/.test(JSON.stringify(each.properties['Principal'] ?? '')));
  const hasAccount = resources.some((each) => each.type === 'AWS::ApiGateway::Account');

  for (const deployment of deployments) {
    const api = restApiOf(deployment.properties);
    const methodsOfApi = methods.filter((method) => !api || !restApiOf(method.properties) || restApiOf(method.properties) === api);
    if (methodsOfApi.length > 0 && !methodsOfApi.some((method) => deployment.dependsOn.includes(method.id))) {
      add({
        rule: 'deployment-depends-on',
        severity: 'error',
        resource: deployment.id,
        path: `Resources/${deployment.id}`,
        message: `${deployment.id} (AWS::ApiGateway::Deployment) não tem DependsOn nos métodos. A AWS pode criar o Deployment antes deles e a subida falha com "The REST API doesn't contain any methods".`,
        fix: `Ponha em ${deployment.id} um DependsOn com os métodos (${methodsOfApi.slice(0, 3).map((each) => each.id).join(', ')}${methodsOfApi.length > 3 ? '...' : ''}).`,
      });
    }
    add({
      rule: 'deployment-not-redeployed',
      severity: 'warning',
      resource: deployment.id,
      path: `Resources/${deployment.id}`,
      message: `${deployment.id}: o CloudFormation só refaz um Deployment quando o id lógico dele muda. Mudança de método ou rota sobe, mas não chega ao stage, e a API continua respondendo como antes.`,
      fix: 'A cada mudança na API, troque o id lógico do Deployment (por exemplo com a data ou o commit no nome), ou use o SAM, que faz isso sozinho.',
    });
    const stageName = str(deployment.properties['StageName']);
    if (stageName && stages.some((stage) => str(stage.properties['StageName']) === stageName)) {
      add({
        rule: 'stage-twice',
        severity: 'error',
        resource: deployment.id,
        path: `Resources/${deployment.id}/Properties/StageName`,
        message: `O stage "${stageName}" é criado duas vezes: pelo StageName de ${deployment.id} e por um AWS::ApiGateway::Stage. A subida falha com "Stage already exists".`,
        fix: `Tire o StageName de ${deployment.id} e deixe o stage só no AWS::ApiGateway::Stage, apontando para o Deployment.`,
      });
    }
  }

  let lambdaProxy = false;
  for (const method of methods) {
    const integration = isObject(method.properties['Integration']) ? method.properties['Integration'] : undefined;
    if (!('AuthorizationType' in method.properties)) {
      add({ rule: 'method-auth', severity: 'error', resource: method.id, path: `Resources/${method.id}/Properties`, message: `${method.id} não tem AuthorizationType, que é obrigatório.`, fix: 'Use NONE, AWS_IAM, CUSTOM ou COGNITO_USER_POOLS.' });
    }
    if (!integration) continue;
    const type = str(integration['Type']);
    if (type === 'AWS_PROXY' || (type === 'AWS' && mentionsLambda(integration['Uri']))) {
      lambdaProxy = true;
      const verb = str(integration['IntegrationHttpMethod']);
      if (verb !== 'POST') {
        add({
          rule: 'proxy-post',
          severity: 'error',
          resource: method.id,
          path: `Resources/${method.id}/Properties/Integration/IntegrationHttpMethod`,
          message: `${method.id} chama a Lambda com IntegrationHttpMethod ${verb ? `"${verb}"` : 'vazio'}: com Lambda, tem de ser POST, mesmo quando o método da API é GET.`,
          fix: 'Ponha IntegrationHttpMethod: POST (o HttpMethod do método continua o que a API expõe).',
        });
      }
    }
  }
  if (lambdaProxy && permissions.length === 0) {
    add({
      rule: 'lambda-permission',
      severity: 'error',
      message: 'O API Gateway chama Lambda, mas o modelo não tem nenhum AWS::Lambda::Permission para apigateway.amazonaws.com. A subida passa, e a API responde 500 ("Invalid permissions on Lambda function").',
      fix: 'Crie um AWS::Lambda::Permission com Action lambda:InvokeFunction, Principal apigateway.amazonaws.com e SourceArn da API (arn:aws:execute-api:...).',
    });
  }

  for (const stage of stages) {
    const settings = Array.isArray(stage.properties['MethodSettings']) ? stage.properties['MethodSettings'] : [];
    const logs = settings.some((each) => isObject(each) && (str(each['LoggingLevel']) === 'INFO' || str(each['LoggingLevel']) === 'ERROR' || each['DataTraceEnabled'] === true));
    if (logs && !hasAccount) {
      add({
        rule: 'logging-role',
        severity: 'warning',
        resource: stage.id,
        path: `Resources/${stage.id}/Properties/MethodSettings`,
        message: `${stage.id} liga o log do API Gateway. Se a conta nunca configurou a função do CloudWatch do API Gateway, a subida falha com "CloudWatch Logs role ARN must be set in account settings".`,
        fix: 'Confira na conta (API Gateway › Settings) ou crie, uma vez por conta e região, um AWS::ApiGateway::Account com CloudWatchRoleArn.',
      });
    }
  }

  for (const domain of resources.filter((each) => each.type === 'AWS::ApiGateway::DomainName')) {
    const types = endpointTypes(domain.properties);
    const edge = types.length === 0 || types.includes('EDGE');
    const edgeRegion = certificateRegion(domain.properties['CertificateArn']);
    if (edge && edgeRegion && edgeRegion !== 'us-east-1') {
      add({
        rule: 'edge-certificate',
        severity: 'error',
        resource: domain.id,
        path: `Resources/${domain.id}/Properties/CertificateArn`,
        message: `${domain.id} é EDGE e o certificado está em ${edgeRegion}. Domínio EDGE só aceita certificado do ACM em us-east-1.`,
        fix: 'Peça o certificado em us-east-1, ou mude para REGIONAL e use RegionalCertificateArn.',
      });
    }
    if (types.includes('REGIONAL') && domain.properties['CertificateArn'] !== undefined && domain.properties['RegionalCertificateArn'] === undefined) {
      add({
        rule: 'regional-certificate',
        severity: 'error',
        resource: domain.id,
        path: `Resources/${domain.id}/Properties`,
        message: `${domain.id} é REGIONAL, mas usa CertificateArn. Domínio REGIONAL usa RegionalCertificateArn.`,
        fix: 'Troque CertificateArn por RegionalCertificateArn (certificado na mesma região da API).',
      });
    }
  }

  for (const resource of resources.filter((each) => each.type === 'AWS::ApiGateway::Resource')) {
    const part = str(resource.properties['PathPart']);
    if (part !== undefined && (part.includes('/') || !/^(\{[A-Za-z0-9._-]+\+?\}|[A-Za-z0-9._:-]+)$/.test(part))) {
      add({
        rule: 'path-part',
        severity: 'error',
        resource: resource.id,
        path: `Resources/${resource.id}/Properties/PathPart`,
        message: `${resource.id} tem PathPart "${part}". Cada AWS::ApiGateway::Resource é um pedaço só do caminho, sem barra.`,
        fix: 'Crie um recurso para cada pedaço (pedidos, {id}, itens), cada um com ParentId no anterior.',
      });
    }
  }

  // API Gateway HTTP (v2).
  for (const integration of resources.filter((each) => each.type === 'AWS::ApiGatewayV2::Integration')) {
    if (str(integration.properties['IntegrationType']) === 'AWS_PROXY' && integration.properties['PayloadFormatVersion'] === undefined) {
      add({
        rule: 'payload-format',
        severity: 'error',
        resource: integration.id,
        path: `Resources/${integration.id}/Properties`,
        message: `${integration.id} (API HTTP) chama a Lambda sem PayloadFormatVersion, que é obrigatório nesse caso.`,
        fix: 'Ponha PayloadFormatVersion: "2.0" (ou "1.0" se a Lambda espera o formato da API REST).',
      });
    }
  }
  const httpRoutes = resources.some((each) => each.type === 'AWS::ApiGatewayV2::Route');
  const httpLambda = resources.some((each) => each.type === 'AWS::ApiGatewayV2::Integration' && str(each.properties['IntegrationType']) === 'AWS_PROXY');
  if (httpRoutes && httpLambda && permissions.length === 0) {
    add({
      rule: 'lambda-permission',
      severity: 'error',
      message: 'A API HTTP chama Lambda, mas o modelo não tem AWS::Lambda::Permission para apigateway.amazonaws.com. A API responde 500.',
      fix: 'Crie um AWS::Lambda::Permission com Principal apigateway.amazonaws.com e SourceArn da API.',
    });
  }

  // Nomes fixos: se a mudança pede substituir o recurso, a subida falha com "já existe".
  for (const resource of resources) {
    const key = FIXED_NAMES[resource.type];
    if (key && typeof resource.properties[key] === 'string') {
      add({
        rule: 'fixed-name',
        severity: 'info',
        resource: resource.id,
        path: `Resources/${resource.id}/Properties/${key}`,
        message: `${resource.id} tem ${key} fixo. Se uma mudança pedir para substituir o recurso, a subida falha porque o nome já existe; e o mesmo modelo não sobe duas vezes na mesma conta.`,
        fix: `Deixe a AWS dar o nome, ou monte o nome com !Sub "\${AWS::StackName}-..." para cada ambiente ter o seu.`,
      });
    }
  }

  // Segredos escritos no modelo.
  if (input.text) {
    const kinds = new Set<string>();
    for (const line of input.text.split(/\r?\n/)) for (const found of findSecretsInLine(line)) kinds.add(found.kind);
    if (kinds.size > 0) {
      add({
        rule: 'secret',
        severity: 'error',
        message: 'O modelo tem o que parece uma senha ou chave escrita no arquivo.',
        fix: 'Use {{resolve:secretsmanager:...}} ou {{resolve:ssm:...}}, ou um parâmetro com NoEcho: true. E troque a chave, porque ela já está no repositório.',
      });
    }
  }

  const order = { error: 0, warning: 1, info: 2 } as const;
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}

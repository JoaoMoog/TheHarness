import type { CloudCheckAnswer, CloudEvidence } from '../../domain/cloudformation/model';

/**
 * "Conferir CloudFormation" no exemplo do app: um especialista de mentira que
 * acha os erros mais comuns do API Gateway num modelo inventado, com uma AWS
 * de mentira. Tudo aqui é inventado.
 */

export function pretendCloudCheck(at: string, region: string, stack = 'portal-api-hml'): CloudCheckAnswer & { evidence: CloudEvidence[] } {
  return {
    verdict: 'will-fail',
    summary:
      'Do jeito que está, a subida falha: o Deployment da API pode ser criado antes dos métodos. E, mesmo corrigindo isso, a rota nova de boletos responderia 500, porque falta a permissão para o API Gateway chamar a Lambda.',
    problems: [
      {
        where: 'portal-api/infra/api.yaml · ApiDeployment',
        what: 'O Deployment não tem DependsOn nos métodos. A AWS pode criá-lo antes deles e a subida para com "The REST API doesn\'t contain any methods".',
        fix: 'Em ApiDeployment, ponha DependsOn: [BoletosGet, BoletosPost].',
        severity: 'error',
      },
      {
        where: 'portal-api/infra/api.yaml · BoletosGet',
        what: 'A integração com a Lambda usa IntegrationHttpMethod GET. Com Lambda, tem de ser POST, mesmo quando a rota é GET.',
        fix: 'Troque IntegrationHttpMethod para POST (o HttpMethod da rota continua GET).',
        severity: 'error',
      },
      {
        where: 'portal-api/infra/api.yaml',
        what: 'Não há AWS::Lambda::Permission para apigateway.amazonaws.com: a subida passa, mas a API responde 500.',
        fix: 'Crie um AWS::Lambda::Permission com Principal apigateway.amazonaws.com e SourceArn da API.',
        severity: 'error',
      },
      {
        where: 'portal-api/infra/api.yaml · ApiDeployment',
        what: 'O id lógico do Deployment não muda entre subidas: as rotas novas sobem, mas não chegam ao stage hml.',
        fix: 'Mude o id lógico do Deployment a cada mudança na API (por exemplo ApiDeployment20261213).',
        severity: 'warning',
      },
    ],
    impact: ['Nenhum recurso seria substituído: o endereço da API continua o mesmo.', 'Seriam criados 2 métodos e 1 recurso (/boletos).'],
    checked: [
      'portal-api/infra/api.yaml, no computador e no ValidateTemplate da AWS.',
      `Conexão da AWS na conta 1234••••9012, região ${region}.`,
      `Rascunho da subida na pilha ${stack}: feito e apagado.`,
    ],
    next: ['Corrija os três erros no api.yaml e confira de novo antes de subir.'],
    evidence: [
      { kind: 'identity', at, ok: true, account: '123456789012', who: 'maestro-dev', region },
      {
        kind: 'lint',
        at,
        repository: 'portal-api',
        file: 'infra/api.yaml',
        errors: 3,
        warnings: 1,
        findings: [],
      },
      {
        kind: 'dry-run',
        at,
        repository: 'portal-api',
        file: 'infra/api.yaml',
        stack,
        region,
        mode: 'update',
        status: 'ok',
        changes: [
          { action: 'Add', logicalId: 'BoletosResource', type: 'AWS::ApiGateway::Resource' },
          { action: 'Add', logicalId: 'BoletosGet', type: 'AWS::ApiGateway::Method' },
          { action: 'Add', logicalId: 'BoletosPost', type: 'AWS::ApiGateway::Method' },
          { action: 'Modify', logicalId: 'BoletosFunction', type: 'AWS::Lambda::Function', replacement: 'False' },
        ],
        validations: [],
        cleaned: true,
      },
    ],
  };
}

// Uma AWS de mentira, para os testes: os três pedidos que o app faz com a
// assinatura do IAM (SigV4). CloudWatch DescribeAlarms (formulário, resposta
// em XML), CloudWatch Logs FilterLogEvents e Cost Explorer GetCostAndUsage
// (JSON com x-amz-target). Um pedido sem assinatura recebe 403 como a AWS
// responde; `deny` faz um serviço recusar por falta de permissão. Tudo nele é
// inventado.
//
// Importado pelos testes de unidade e pelos testes do app de verdade (`startFakeAws`).
import { createServer } from 'node:http';

export const FAKE_AWS_KEYS = { accessKeyId: 'AKIAFAKEFORTESTS0001', secretAccessKey: 'fake/secret/for/tests/only/0000000000000' };

export const FAKE_ALARMS = [
  { name: 'pagamentos-5xx', state: 'ALARM', reason: 'Threshold Crossed: 1 datapoint [42.0] was greater than the threshold (20.0).' },
  { name: 'portal-latencia', state: 'OK', reason: 'Threshold Crossed: no datapoints were greater than the threshold.' },
];

const escapeXml = (text) => String(text).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

const readBody = (request) =>
  new Promise((resolve) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });

/** O serviço que a assinatura diz: Credential=AKIA.../20261212/us-east-1/ce/aws4_request. */
const signedFor = (authorization) => /Credential=([^/]+)\/\d{8}\/([^/]+)\/([^/]+)\/aws4_request/.exec(authorization ?? '');

/**
 * Liga a AWS de mentira.
 *
 * - `alarms`: os alarmes do DescribeAlarms ({ name, state, reason }).
 * - `deny`: os serviços que recusam por falta de permissão ('monitoring', 'logs', 'ce').
 * - `costs`: os dias do Cost Explorer ({ day, groups: [{ key, amount }] }).
 */
export async function startFakeAws(options = {}) {
  let alarms = options.alarms ?? FAKE_ALARMS;
  const deny = new Set(options.deny ?? []);
  const requests = [];

  // O CloudFormation de mentira: pilhas, rascunhos (change sets) e o que cada pedido fez.
  const stacks = new Map(Object.entries(options.stacks ?? {}).map(([name, stack]) => [name, { id: `arn:aws:cloudformation:us-east-1:123456789012:stack/${name}/fake`, parameters: [], outputs: [], ...stack }]));
  const changeSets = new Map();
  const cfn = { actions: [], stacks, changeSets };
  const cfnError = (xml, code, message, status = 400) => xml(status, `<ErrorResponse><Error><Type>Sender</Type><Code>${code}</Code><Message>${escapeXml(message)}</Message></Error></ErrorResponse>`);
  const stackXml = (name, stack) =>
    `<member><StackName>${escapeXml(name)}</StackName><StackId>${escapeXml(stack.id)}</StackId><StackStatus>${stack.status}</StackStatus>${stack.reason ? `<StackStatusReason>${escapeXml(stack.reason)}</StackStatusReason>` : ''}<Parameters>${stack.parameters.map((key) => `<member><ParameterKey>${escapeXml(key)}</ParameterKey><ParameterValue>x</ParameterValue></member>`).join('')}</Parameters><Outputs>${stack.outputs.map((each) => `<member><OutputKey>${escapeXml(each.key)}</OutputKey><OutputValue>${escapeXml(each.value)}</OutputValue></member>`).join('')}</Outputs></member>`;
  const findStack = (asked) => [...stacks.entries()].find(([name, stack]) => name === asked || stack.id === asked);

  function cloudformation(form, xml) {
    const action = form.get('Action');
    cfn.actions.push({ action, form: Object.fromEntries(form) });
    if ((options.denyCfn ?? []).includes(action)) return cfnError(xml, 'AccessDenied', `User: arn:aws:iam::123456789012:user/maestro-dev is not authorized to perform: cloudformation:${action}`, 403);
    if (action === 'ValidateTemplate') {
      const body = form.get('TemplateBody') ?? '';
      if (options.invalidTemplate && body.includes(options.invalidTemplate)) return cfnError(xml, 'ValidationError', 'Template format error: Unresolved resource dependencies [Nada] in the Resources block of the template');
      return xml(200, '<ValidateTemplateResponse><ValidateTemplateResult><Parameters/></ValidateTemplateResult></ValidateTemplateResponse>');
    }
    if (action === 'DescribeStacks') {
      const found = findStack(form.get('StackName'));
      if (!found || found[1].status === 'DELETE_COMPLETE') return cfnError(xml, 'ValidationError', `Stack with id ${form.get('StackName')} does not exist`);
      return xml(200, `<DescribeStacksResponse><DescribeStacksResult><Stacks>${stackXml(found[0], found[1])}</Stacks></DescribeStacksResult></DescribeStacksResponse>`);
    }
    if (action === 'CreateChangeSet') {
      const name = form.get('StackName');
      const type = form.get('ChangeSetType');
      if (type === 'UPDATE' && !stacks.has(name)) return cfnError(xml, 'ValidationError', `Stack [${name}] does not exist`);
      if (type === 'CREATE') stacks.set(name, { id: `arn:aws:cloudformation:us-east-1:123456789012:stack/${name}/review`, status: 'REVIEW_IN_PROGRESS', parameters: [], outputs: [] });
      const id = `arn:aws:cloudformation:us-east-1:123456789012:changeSet/${form.get('ChangeSetName')}/fake`;
      const result = options.changeSet ?? { status: 'CREATE_COMPLETE', changes: [{ action: 'Add', logicalId: 'Api', type: 'AWS::ApiGateway::RestApi' }] };
      changeSets.set(id, { stack: name, polls: 0, ...result });
      return xml(200, `<CreateChangeSetResponse><CreateChangeSetResult><Id>${id}</Id><StackId>${stacks.get(name).id}</StackId></CreateChangeSetResult></CreateChangeSetResponse>`);
    }
    if (action === 'DescribeChangeSet') {
      const set = changeSets.get(form.get('ChangeSetName'));
      if (!set) return cfnError(xml, 'ChangeSetNotFound', 'ChangeSet does not exist');
      set.polls += 1;
      // Na primeira olhada ainda está sendo criado, como na AWS.
      const status = set.polls === 1 ? 'CREATE_IN_PROGRESS' : set.status;
      const changes = status === 'CREATE_COMPLETE' || status === 'FAILED' ? set.changes ?? [] : [];
      const members = changes
        .map((each) => `<member><Type>Resource</Type><ResourceChange><Action>${each.action}</Action><LogicalResourceId>${escapeXml(each.logicalId)}</LogicalResourceId><ResourceType>${escapeXml(each.type)}</ResourceType>${each.replacement ? `<Replacement>${each.replacement}</Replacement>` : ''}<Details/></ResourceChange></member>`)
        .join('');
      return xml(200, `<DescribeChangeSetResponse><DescribeChangeSetResult><Status>${status}</Status>${set.reason && status === 'FAILED' ? `<StatusReason>${escapeXml(set.reason)}</StatusReason>` : ''}<Changes>${members}</Changes></DescribeChangeSetResult></DescribeChangeSetResponse>`);
    }
    if (action === 'DescribeEvents') {
      const set = changeSets.get(form.get('ChangeSetName'));
      const events = (set?.validations ?? [])
        .map((each) => `<member><EventType>VALIDATION_ERROR</EventType><LogicalResourceId>${escapeXml(each.logicalId ?? '')}</LogicalResourceId><ResourceType>${escapeXml(each.type ?? '')}</ResourceType><ValidationFailureMode>${each.mode ?? 'FAIL'}</ValidationFailureMode><ValidationName>${each.name ?? 'PROPERTY_VALIDATION'}</ValidationName><ValidationStatus>FAILED</ValidationStatus><ValidationStatusReason>${escapeXml(each.reason)}</ValidationStatusReason><ValidationPath>${escapeXml(each.path ?? '')}</ValidationPath></member>`)
        .join('');
      return xml(200, `<DescribeEventsResponse><DescribeEventsResult><OperationEvents>${events}</OperationEvents></DescribeEventsResult></DescribeEventsResponse>`);
    }
    if (action === 'DeleteChangeSet') {
      changeSets.delete(form.get('ChangeSetName'));
      return xml(200, '<DeleteChangeSetResponse><DeleteChangeSetResult/></DeleteChangeSetResponse>');
    }
    if (action === 'DeleteStack') {
      const found = findStack(form.get('StackName'));
      if (found) {
        found[1].status = 'DELETE_COMPLETE';
        for (const [id, set] of changeSets) if (set.stack === found[0]) changeSets.delete(id);
      }
      return xml(200, '<DeleteStackResponse/>');
    }
    return cfnError(xml, 'InvalidAction', `Unknown action ${action}`);
  }

  const server = createServer(async (request, response) => {
    const body = await readBody(request);
    const signature = signedFor(request.headers.authorization);
    const target = request.headers['x-amz-target'] ?? '';
    const service = signature?.[3] ?? '';
    requests.push({ service, region: signature?.[2] ?? '', target: String(target), key: signature?.[1] ?? '', body });

    const json = (status, value) => {
      response.writeHead(status, { 'content-type': 'application/x-amz-json-1.1' });
      response.end(JSON.stringify(value));
    };
    const xml = (status, text) => {
      response.writeHead(status, { 'content-type': 'text/xml' });
      response.end(text);
    };

    if (!signature || !String(request.headers.authorization).startsWith('AWS4-HMAC-SHA256 ') || !request.headers['x-amz-date']) {
      return xml(403, '<ErrorResponse><Error><Code>MissingAuthenticationToken</Code><Message>Request is missing Authentication Token</Message></Error></ErrorResponse>');
    }
    if (signature[1] !== FAKE_AWS_KEYS.accessKeyId) {
      return xml(403, '<ErrorResponse><Error><Code>InvalidClientTokenId</Code><Message>The security token included in the request is invalid.</Message></Error></ErrorResponse>');
    }

    if (service === 'monitoring') {
      if (deny.has('monitoring')) return xml(403, `<ErrorResponse><Error><Code>AccessDenied</Code><Message>User: arn:aws:iam::123456789012:user/voce is not authorized to perform: cloudwatch:DescribeAlarms</Message></Error></ErrorResponse>`);
      const form = new URLSearchParams(body);
      const prefix = form.get('AlarmNamePrefix') ?? '';
      const members = alarms
        .filter((alarm) => alarm.name.startsWith(prefix))
        .map((alarm) => `<member><AlarmName>${escapeXml(alarm.name)}</AlarmName><StateValue>${alarm.state}</StateValue><StateReason>${escapeXml(alarm.reason ?? '')}</StateReason><StateTransitionedTimestamp>2026-12-12T10:00:00.000Z</StateTransitionedTimestamp><Dimensions><member><Name>Service</Name><Value>x</Value></member></Dimensions></member>`)
        .join('');
      return xml(200, `<DescribeAlarmsResponse xmlns="http://monitoring.amazonaws.com/doc/2010-08-01/"><DescribeAlarmsResult><CompositeAlarms/><MetricAlarms>${members}</MetricAlarms></DescribeAlarmsResult></DescribeAlarmsResponse>`);
    }

    if (service === 'logs' && target === 'Logs_20140328.FilterLogEvents') {
      if (deny.has('logs')) return json(400, { __type: 'AccessDeniedException', message: 'User is not authorized to perform: logs:FilterLogEvents' });
      return json(200, { events: [{ message: 'ERROR TimeoutError no gateway do PIX' }, { message: 'ERROR TimeoutError no gateway do PIX' }] });
    }

    if (service === 'ce' && target === 'AWSInsightsIndexService.GetCostAndUsage') {
      if (deny.has('ce')) return json(400, { __type: 'AccessDeniedException', message: 'User is not authorized to perform: ce:GetCostAndUsage' });
      const asked = JSON.parse(body || '{}');
      const start = asked.TimePeriod?.Start ?? '2026-12-11';
      const tagKey = asked.GroupBy?.[0]?.Key ?? 'sistema';
      const days = options.costs ?? [{ day: start, groups: [{ key: `${tagKey}$portal`, amount: 12.34 }, { key: `${tagKey}$pagamentos`, amount: 40.5 }] }];
      return json(200, {
        ResultsByTime: days.map((day) => ({
          TimePeriod: { Start: day.day },
          Estimated: true,
          Groups: day.groups.map((group) => ({ Keys: [group.key], Metrics: { UnblendedCost: { Amount: String(group.amount), Unit: 'USD' } } })),
        })),
      });
    }

    if (service === 'sts') {
      return xml(200, `<GetCallerIdentityResponse xmlns="https://sts.amazonaws.com/doc/2011-06-15/"><GetCallerIdentityResult><Arn>arn:aws:iam::123456789012:user/maestro-dev</Arn><UserId>AIDAFAKE</UserId><Account>123456789012</Account></GetCallerIdentityResult></GetCallerIdentityResponse>`);
    }

    if (service === 'cloudformation') return cloudformation(new URLSearchParams(body), xml);

    // A voz do Polly: a lista de vozes em português (DescribeVoices).
    if (service === 'polly' && request.method === 'GET' && String(request.url).startsWith('/v1/voices')) {
      if (deny.has('polly')) return json(403, { message: 'User is not authorized to perform: polly:DescribeVoices' });
      return json(200, {
        Voices: [
          { Id: 'Camila', LanguageCode: 'pt-BR', SupportedEngines: ['neural', 'generative', 'standard'] },
          { Id: 'Vitoria', LanguageCode: 'pt-BR', SupportedEngines: ['neural', 'standard'] },
          { Id: 'Thiago', LanguageCode: 'pt-BR', SupportedEngines: ['neural', 'generative'] },
        ],
      });
    }

    json(400, { __type: 'UnknownOperationException', message: `Unknown operation ${target}` });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/`;
  return {
    url,
    requests,
    cfn,
    setAlarms(list) {
      alarms = list;
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

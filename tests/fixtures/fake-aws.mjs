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

    json(400, { __type: 'UnknownOperationException', message: `Unknown operation ${target}` });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/`;
  return {
    url,
    requests,
    setAlarms(list) {
      alarms = list;
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

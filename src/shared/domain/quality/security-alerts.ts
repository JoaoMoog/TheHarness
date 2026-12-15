import type { Task } from '../model';

/**
 * Alertas de segurança do Azure (ideia 9 de dez/2026): a segurança avançada
 * do GitHub no Azure DevOps (CodeQL, bibliotecas vulneráveis e segredos)
 * aparece na aba Qualidade da tarefa, só com o que importa para ela: os
 * alertas de código nos arquivos que a tarefa mexe e os das bibliotecas do
 * repositório, os de produção antes dos só de desenvolvimento.
 *
 * Só lê. A correção não usa o Copilot Autofix do Azure: ele roda numa
 * pipeline da Microsoft e cobra créditos à parte na assinatura do Azure, e a
 * regra da casa é toda IA pelo Copilot da pessoa, neste computador. "Pedir
 * correção" vai para "Para aprovar"; aprovado, o agente que corrige trabalha
 * aqui, pelo Copilot, e abre o PR como nas outras correções. Sem a licença
 * de segurança avançada no projeto, o bloco fica escondido.
 */

export type SecurityAlertType = 'code' | 'dependency' | 'secret';
export type SecuritySeverity = 'critical' | 'high' | 'medium' | 'low';

export interface SecurityAlert {
  id: number;
  repository: string;
  type: SecurityAlertType;
  severity: SecuritySeverity;
  title: string;
  /** O arquivo e a linha (código e segredo) ou o arquivo que declara a biblioteca. */
  file?: string;
  line?: number;
  /** A biblioteca vulnerável e a que a trouxe ("lodash 4.17.20"). */
  dependency?: string;
  /** Biblioteca só de desenvolvimento e testes: pesa menos. */
  devOnly?: boolean;
  /** A ferramenta que achou (CodeQL, dependency scanning). */
  tool?: string;
  /** A página do alerta no Azure. */
  url?: string;
}

export interface TaskSecurity {
  at: string;
  /** Os alertas que importam para a tarefa, os mais graves primeiro. */
  alerts: SecurityAlert[];
  /** Quantos alertas abertos os repositórios têm ao todo (os outros ficam no Azure). */
  total: number;
  /** Repositórios em que a segurança avançada não está ligada (ou a pessoa não pode ver). */
  off: string[];
  problem?: string;
  /** "Pedir correção": o alerta espera a aprovação, ou já virou correção. */
  ask?: { alertId: number; repository: string; at: string; startedAt?: string };
}

const SEVERITY_ORDER: Record<SecuritySeverity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/** A gravidade do Azure no nosso jeito: "error" e "warning" do CodeQL viram alta e média. */
export function severityOf(raw: unknown): SecuritySeverity {
  switch (String(raw ?? '').toLowerCase()) {
    case 'critical':
      return 'critical';
    case 'high':
    case 'error':
      return 'high';
    case 'medium':
    case 'warning':
      return 'medium';
    default:
      return 'low';
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Um alerta como a API do Azure devolve (Alerts - List, 7.2-preview.1), no
 * nosso jeito; um tipo que não interessa (malware, desconhecido) fica de fora.
 */
export function readAzureAlert(raw: unknown, repository: string, alertsUrl?: string): SecurityAlert | null {
  if (!isRecord(raw)) return null;
  const id = Number(raw['alertId']);
  const type = raw['alertType'];
  if (!Number.isFinite(id) || (type !== 'code' && type !== 'dependency' && type !== 'secret')) return null;
  const title = typeof raw['title'] === 'string' ? raw['title'].slice(0, 240) : '';
  if (!title) return null;
  const physical = Array.isArray(raw['physicalLocations']) ? raw['physicalLocations'].find(isRecord) : undefined;
  const file = typeof physical?.['filePath'] === 'string' ? physical['filePath'].replace(/^\/+/, '') : undefined;
  const region = isRecord(physical?.['region']) ? physical['region'] : undefined;
  const line = typeof region?.['lineStart'] === 'number' ? region['lineStart'] : undefined;
  const logical = Array.isArray(raw['logicalLocations']) ? raw['logicalLocations'].filter(isRecord) : [];
  const component = logical.find((each) => each['kind'] === 'component' || each['kind'] === 'vulnerableDependency');
  const dependency = typeof component?.['fullyQualifiedName'] === 'string' ? component['fullyQualifiedName'].replace(/^[a-z]+:/i, '').trim() : undefined;
  const tools = Array.isArray(raw['tools']) ? raw['tools'].filter(isRecord) : [];
  const tool = typeof tools[0]?.['name'] === 'string' ? tools[0]['name'] : undefined;
  return {
    id,
    repository,
    type,
    severity: severityOf(raw['severity']),
    title,
    ...(file ? { file } : {}),
    ...(line !== undefined ? { line } : {}),
    ...(dependency ? { dependency } : {}),
    ...(raw['isDevDependency'] === true ? { devOnly: true } : {}),
    ...(tool ? { tool } : {}),
    ...(alertsUrl ? { url: `${alertsUrl}/${id}` } : {}),
  };
}

/** Os mais graves primeiro; numa mesma gravidade, os de produção antes dos só de desenvolvimento. */
export function sortAlerts(alerts: readonly SecurityAlert[]): SecurityAlert[] {
  return [...alerts].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || Number(Boolean(a.devOnly)) - Number(Boolean(b.devOnly)) || a.id - b.id);
}

/**
 * Os alertas que importam para a tarefa: de código e de segredo, só nos
 * arquivos que ela mexe (quando se sabe quais; sem a lista, todos); de
 * biblioteca, todos os do repositório.
 */
export function alertsForTask(alerts: readonly SecurityAlert[], changed: ReadonlyMap<string, readonly string[]>): SecurityAlert[] {
  const touched = (alert: SecurityAlert): boolean => {
    const files = changed.get(alert.repository);
    if (!files || files.length === 0) return true;
    return Boolean(alert.file) && files.some((file) => file.replace(/^\/+/, '') === alert.file);
  };
  return sortAlerts(alerts.filter((alert) => alert.type === 'dependency' || touched(alert)));
}

/** O que vai para o agente que corrige: uma frase com o alerta, o lugar e a gravidade. */
export function alertForFix(alert: SecurityAlert): { title: string; type: SecurityAlertType; severity: SecuritySeverity; repository: string; file?: string; line?: number; dependency?: string } {
  return {
    title: alert.title,
    type: alert.type,
    severity: alert.severity,
    repository: alert.repository,
    ...(alert.file ? { file: alert.file } : {}),
    ...(alert.line !== undefined ? { line: alert.line } : {}),
    ...(alert.dependency ? { dependency: alert.dependency } : {}),
  };
}

/** O alerta que espera o ok para virar correção, se ainda está lá e nenhuma correção começou por ele. */
export function waitingSecurityFix(task: Task): SecurityAlert | undefined {
  const ask = task.security?.ask;
  if (!ask || ask.startedAt) return undefined;
  return task.security?.alerts.find((alert) => alert.id === ask.alertId && alert.repository === ask.repository);
}

/**
 * O endereço da API de segurança avançada para a organização:
 * "https://dev.azure.com/empresa" (ou "https://empresa.visualstudio.com")
 * vira "https://advsec.dev.azure.com/empresa". Outro formato: null.
 */
export function advsecBase(org: string): string | null {
  const clean = org.trim().replace(/\/+$/, '');
  const modern = /^https:\/\/dev\.azure\.com\/([^/]+)$/i.exec(clean);
  if (modern) return `https://advsec.dev.azure.com/${modern[1]}`;
  const old = /^https:\/\/([^./]+)\.visualstudio\.com$/i.exec(clean);
  if (old) return `https://advsec.dev.azure.com/${old[1]}`;
  return null;
}

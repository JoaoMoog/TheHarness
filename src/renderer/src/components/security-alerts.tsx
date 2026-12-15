import { ExternalLink, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import type { SecurityAlert, SecuritySeverity } from '@shared/domain/quality/security-alerts';
import { timeAgo } from '@shared/presentation/format/dates';
import { pageOf } from '@shared/kernel/page';
import { Button, Code, Panel, PanelHeader, Pill } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Alertas de segurança do Azure (ideia 9, dez/2026) na aba Qualidade: os
 * alertas abertos nos arquivos que a tarefa mexe e nas bibliotecas, os mais
 * graves primeiro, e "Pedir correção", que vai para "Para aprovar". Sem a
 * segurança avançada ligada, uma linha só diz isso.
 */

const ALERTS_PAGE = 5;
const TONE: Record<SecuritySeverity, Tone> = { critical: 'danger', high: 'danger', medium: 'warn', low: 'neutral' };

export function SecurityAlertsPanel({ task }: { task: Task }): ReactNode {
  const { api, snapshot, now, features, notify } = useApp();
  const s = t.security;
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  if (!features.azure) return null;
  const security = task.security;
  const allOff = Boolean(security) && security!.alerts.length === 0 && security!.total === 0 && security!.off.length > 0 && !security!.problem;
  const system = snapshot.systems.find((each) => each.id === task.systemId);
  const canFix = features.fix && Boolean(system?.aiAllowed) && task.stage !== 'done';
  const shown = pageOf(security?.alerts ?? [], page, ALERTS_PAGE);
  const working = task.fix?.status === 'running' && task.fix.why === 'security';

  async function check(): Promise<void> {
    setBusy(true);
    try {
      await api.checkSecurityAlerts(task.id);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel aria-labelledby="quality-security-title">
      <PanelHeader
        id="quality-security-title"
        title={s.title}
        action={
          <Button size="sm" variant="secondary" busy={busy} icon={<RefreshCw aria-hidden className="size-3.5" />} onClick={() => void check()}>
            {busy ? s.checking : s.check}
          </Button>
        }
      />
      <div className="flex flex-col gap-3 px-5 pb-5">
        {!security ? (
          <p className="text-sm text-muted-foreground">
            {s.intro} {s.never}
          </p>
        ) : allOff ? (
          <p className="text-sm text-muted-foreground">{s.allOff}</p>
        ) : (
          <>
            <p className="text-caption text-muted-foreground">
              {s.checkedAt(timeAgo(security.at, now))}
              {security.off.length > 0 ? ` · ${s.off(security.off.join(', '))}` : ''}
            </p>
            {security.problem ? <p className="text-sm text-destructive">{s.problem(security.problem)}</p> : null}
            {security.alerts.length === 0 && !security.problem ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <ShieldCheck aria-hidden className="size-4 text-success" />
                {s.none}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {shown.items.map((alert) => (
                  <AlertRow key={`${alert.repository}-${alert.id}`} task={task} alert={alert} canFix={canFix} working={working} onAsk={() => void api.askSecurityFix(task.id, alert.repository, alert.id).then(() => notify(s.asked))} />
                ))}
              </ul>
            )}
            {security.alerts.length > ALERTS_PAGE ? <Pager label={s.title} page={shown} onPage={setPage} /> : null}
            {security.total > security.alerts.length ? <p className="text-caption text-muted-foreground">{s.others(security.total - security.alerts.length)}</p> : null}
            {security.alerts.length > 0 ? <p className="text-caption text-muted-foreground">{canFix ? s.why : s.noFix}</p> : null}
          </>
        )}
      </div>
    </Panel>
  );
}

function AlertRow({ task, alert, canFix, working, onAsk }: { task: Task; alert: SecurityAlert; canFix: boolean; working: boolean; onAsk: () => void }): ReactNode {
  const { api } = useApp();
  const s = t.security;
  const ask = task.security?.ask;
  const mine = ask?.alertId === alert.id && ask.repository === alert.repository;
  return (
    <li className={`flex flex-col gap-1.5 rounded-md border border-border px-3 py-2.5 ${alert.devOnly ? 'opacity-75' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={TONE[alert.severity]}>{s.severity[alert.severity]}</Pill>
        <span className="text-caption text-muted-foreground">{s.type[alert.type]}</span>
        {alert.devOnly ? <span className="text-caption text-muted-foreground">· {s.devOnly}</span> : null}
      </div>
      <p className="flex items-start gap-2 font-medium">
        <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0">{alert.title}</span>
      </p>
      <p className="min-w-0 text-caption text-muted-foreground">
        {alert.file ? <Code>{s.at(alert.file, alert.line)}</Code> : null}
        {alert.dependency ? <span> {alert.dependency}</span> : null}
        <span> · {alert.repository}</span>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {mine && working ? (
          <span className="text-caption text-muted-foreground">{s.started}</span>
        ) : mine && !ask?.startedAt ? (
          <>
            <span className="text-caption font-medium">{s.asked}</span>
            <Button size="sm" variant="ghost" onClick={() => void api.cancelSecurityFix(task.id)}>
              {s.cancel}
            </Button>
          </>
        ) : canFix && !ask ? (
          <Button size="sm" variant="primary" onClick={onAsk}>
            {s.ask}
          </Button>
        ) : null}
        {alert.url ? (
          <Button size="sm" variant="ghost" icon={<ExternalLink aria-hidden className="size-3.5" />} onClick={() => void window.open(alert.url, '_blank', 'noreferrer')}>
            {s.open}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

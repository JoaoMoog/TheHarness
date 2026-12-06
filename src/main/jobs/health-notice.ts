import { Notification } from 'electron';
import type { Snapshot } from '@shared/contracts/api';
import { healthReasons } from '@shared/domain/delivery/health';
import { t } from '@shared/presentation/textos';
import { data } from '../app/data';

/**
 * O aviso do sistema operacional quando produção fica ruim depois de uma
 * Subida: um só por Subida, na hora em que o app percebe. Um aviso dado antes
 * de o app abrir de novo não volta.
 */

const keyOf = (id: string, at: string): string => `${id}@${at}`;

/** As Subidas com um aviso de saúde ruim, e o que dizer de cada uma. */
export function healthWarnings(snapshot: Snapshot): Array<{ key: string; name: string; why: string }> {
  return (snapshot.releases ?? []).flatMap((release) => {
    const health = release.health;
    if (!health?.warnedAt) return [];
    const why = healthReasons(health, { alarm: t.health.reasonAlarm, errors: t.health.reasonErrors }).join('; ');
    return [{ key: keyOf(release.id, health.warnedAt), name: release.name, why }];
  });
}

export function watchHealthNotices(open: () => void): void {
  const told = new Set(healthWarnings(data().getSnapshot()).map((each) => each.key));
  data().subscribe(() => {
    for (const warning of healthWarnings(data().getSnapshot())) {
      if (told.has(warning.key)) continue;
      told.add(warning.key);
      if (!Notification.isSupported()) continue;
      const notice = new Notification({ title: t.health.notice.title, body: t.health.notice.body(warning.name, warning.why), urgency: 'critical' });
      notice.on('click', open);
      notice.show();
    }
  });
}

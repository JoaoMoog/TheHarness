import type { ReactNode } from 'react';
import type { Snapshot } from '@shared/contracts/api';
import { isBlockHidden } from '@shared/domain/settings/functions';
import { Segmented } from '@/components/kit';
import { DatadogServices } from '@/components/datadog-services';
import { useApp } from '@/lib/app';
import { useHiddenFunctions } from '@/lib/functions';
import { useRemembered } from '@/lib/remembered';
import { t } from '@/textos';
import { HealthGrid } from './health';

/**
 * Blocos que mostravam a mesma coisa viraram um só (0.60.0), com um seletor no
 * canto: a Saúde por repositório e os Serviços no Datadog são a saúde, por
 * repositório ou por serviço. O jeito escolhido fica lembrado. (O Fluxo ao vivo
 * e a Linha do tempo saíram da Sala na 0.64.0.)
 */

const m = t.control.merged;
const HEALTH_VIEWS = ['health', 'services'] as const;

/** Há o que mostrar dos serviços do Datadog: conectado, ou com uma leitura guardada. */
export const datadogShown = (snapshot: Snapshot): boolean => Boolean(snapshot.datadog) || snapshot.connections.some((each) => each.id === 'datadog' && each.status === 'connected');

/** A Saúde por repositório e os Serviços no Datadog num bloco: Repositórios ou Serviços. */
export function HealthBlock({ start = 'health', both: chosen = true }: { start?: (typeof HEALTH_VIEWS)[number]; both?: boolean }): ReactNode {
  const { snapshot } = useApp();
  const off = useHiddenFunctions();
  const both = chosen && datadogShown(snapshot) && !isBlockHidden('health', off) && !isBlockHidden('services', off);
  const [view, setView] = useRemembered('sala-saude', HEALTH_VIEWS, start);
  const shown = both ? view : start;
  const alerting = (snapshot.datadog?.services ?? []).filter((each) => each.state === 'alert' || each.state === 'warn').length;
  const switcher = both ? (
    <Segmented
      size="sm"
      label={m.healthLabel}
      value={shown}
      options={[
        { value: 'health', label: m.repositories },
        { value: 'services', label: m.services(alerting) },
      ]}
      onChange={setView}
    />
  ) : undefined;
  return shown === 'services' ? <DatadogServices switcher={switcher} /> : <HealthGrid switcher={switcher} />;
}

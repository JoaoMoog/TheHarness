import type { ChatSettingChange } from '@shared/domain/chat/model';
import type { Settings } from '@shared/domain/model';
import type { AlertGroup } from '@shared/domain/control/alerts';
import { ALERT_GROUPS } from '@shared/domain/control/alerts';
import type { AppFunctionId } from '@shared/domain/settings/functions';
import { toggleFunction } from '@shared/domain/settings/functions';
import { dayLogSettingsOf } from '@shared/domain/checkin/day-log';
import type { MaestroApi } from '@shared/contracts/api';
import type { ThemeChoice } from '@/lib/theme';
import { t } from '@/textos';

/**
 * Os ajustes por conversa (ideia 7): como cada um está agora, o antes e o
 * depois em palavras, e como mudar (e desfazer). Os do motor vão por
 * `saveSettings`; os deste computador (as funções escondidas, o tema) pelos
 * mesmos lugares que os Ajustes usam. É do próprio app: não passa pela fila de
 * aprovação, e tem "Desfazer".
 */

export interface SettingDeps {
  settings: Settings;
  hidden: readonly AppFunctionId[];
  theme: ThemeChoice;
}

const s = t.chat.setting;

/** Meia hora antes de uma hora "HH:mm". */
export const halfHourBefore = (time: string): string => {
  const [h, m] = time.split(':').map(Number);
  const total = Math.max(0, (h ?? 0) * 60 + (m ?? 0) - 30);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

/** Como o ajuste está agora, no mesmo formato do pedido: é o que "Desfazer" devolve. */
export function settingNow(change: ChatSettingChange, deps: SettingDeps): ChatSettingChange {
  const { settings } = deps;
  switch (change.kind) {
    case 'day-log': {
      const day = dayLogSettingsOf(settings);
      return { kind: 'day-log', on: day.on, at: day.at };
    }
    case 'mute':
      return { kind: 'mute', groups: [...(settings.mutedAlerts ?? [])], muted: true };
    case 'function':
      return { kind: 'function', functionId: change.functionId, hidden: deps.hidden.includes(change.functionId as AppFunctionId) };
    case 'sound':
      return { kind: 'sound', on: settings.sound };
    case 'read-aloud':
      return { kind: 'read-aloud', on: settings.conversation.readAloud };
    case 'workday':
      return { kind: 'workday', start: settings.workday.start, end: settings.workday.end };
    case 'max-tasks':
      return { kind: 'max-tasks', value: settings.maxTasksInProgress };
    case 'theme':
      return { kind: 'theme', theme: deps.theme === 'light' ? 'light' : 'dark' };
  }
}

/** Os grupos silenciados depois do pedido. */
function mutedAfter(change: Extract<ChatSettingChange, { kind: 'mute' }>, before: readonly string[]): AlertGroup[] {
  const groups = change.groups.filter((group): group is AlertGroup => (ALERT_GROUPS as readonly string[]).includes(group));
  if (change.onlyProduction) return groups;
  const set = new Set(before as readonly AlertGroup[]);
  for (const group of groups) {
    if (change.muted) set.add(group);
    else set.delete(group);
  }
  return ALERT_GROUPS.filter((group) => set.has(group));
}

/** O ajuste em palavras: "Lembrete de registrar o dia às 17:30". `as` é como ele fica depois do pedido. */
export function describeSetting(change: ChatSettingChange, deps: SettingDeps, as: 'now' | 'after'): string {
  const value = as === 'now' ? settingNow(change, deps) : change;
  switch (value.kind) {
    case 'day-log':
      return s.dayLog(value.on, value.at ?? dayLogSettingsOf(deps.settings).at);
    case 'mute': {
      const groups = as === 'now' ? value.groups : mutedAfter(value, deps.settings.mutedAlerts ?? []);
      if (as === 'after' && value.onlyProduction) return s.onlyProduction;
      return s.mute(groups.map((group) => t.chat.alertGroup[group as AlertGroup] ?? group));
    }
    case 'function':
      return s.fn(t.chat.functionName[value.functionId as AppFunctionId] ?? value.functionId, value.hidden);
    case 'sound':
      return s.sound(value.on);
    case 'read-aloud':
      return s.readAloud(value.on);
    case 'workday':
      return s.workday(value.start ?? deps.settings.workday.start, value.end ?? deps.settings.workday.end);
    case 'max-tasks':
      return s.maxTasks(value.value);
    case 'theme':
      return s.theme(value.theme);
  }
}

/** Muda o ajuste. As funções escondidas e o tema são deste computador; o resto vai para o motor. */
export async function applySetting(
  change: ChatSettingChange,
  deps: SettingDeps & { api: MaestroApi; setHidden: (change: (hidden: readonly AppFunctionId[]) => readonly AppFunctionId[]) => void; setTheme: (choice: ThemeChoice) => void },
): Promise<void> {
  const { api, settings } = deps;
  switch (change.kind) {
    case 'day-log': {
      const day = dayLogSettingsOf(settings);
      await api.saveSettings({ dayLog: { ...day, on: change.on, ...(change.at ? { at: change.at } : {}) } });
      return;
    }
    case 'mute':
      await api.saveSettings({ mutedAlerts: mutedAfter(change, settings.mutedAlerts ?? []) });
      return;
    case 'function':
      deps.setHidden((hidden) => toggleFunction(hidden, change.functionId as AppFunctionId, !change.hidden));
      return;
    case 'sound':
      await api.saveSettings({ sound: change.on });
      return;
    case 'read-aloud':
      await api.saveSettings({ conversation: { ...settings.conversation, readAloud: change.on } });
      return;
    case 'workday':
      await api.saveSettings({ workday: { start: change.start ?? settings.workday.start, end: change.end ?? settings.workday.end } });
      return;
    case 'max-tasks':
      await api.saveSettings({ maxTasksInProgress: change.value });
      return;
    case 'theme':
      deps.setTheme(change.theme);
      return;
  }
}

/** Para desfazer: o "antes" vira um pedido completo (a lista inteira de silenciados, não só a diferença). */
export function undoOf(change: ChatSettingChange, deps: SettingDeps): ChatSettingChange {
  const before = settingNow(change, deps);
  if (before.kind === 'mute') return { kind: 'mute', groups: before.groups, muted: true, onlyProduction: true };
  return before;
}

/** O pedido não muda nada: já está assim. */
export function sameAsNow(change: ChatSettingChange, deps: SettingDeps): boolean {
  return describeSetting(change, deps, 'now') === describeSetting(change, deps, 'after');
}

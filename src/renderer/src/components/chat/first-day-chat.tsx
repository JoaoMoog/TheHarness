import { ArrowRight, Check } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { layoutForRole } from '@shared/domain/control/roles';
import type { RoomRole } from '@shared/domain/control/roles';
import { dayLogSettingsOf } from '@shared/domain/checkin/day-log';
import type { ConnectionId } from '@shared/domain/connections/model';
import { Button, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { useRoomLayout } from '@/lib/room-layout';
import { addMessages, newThread, openChat, updateMessage } from '@/lib/chat';
import type { ChatMessage, FirstDayStep } from '@/lib/chat';
import { halfHourBefore } from '@/lib/chat-settings';
import { endTour } from '@/lib/tour';
import { t } from '@/textos';

/**
 * O primeiro dia conversado (ideia 6): na primeira vez que o app abre, a
 * conversa abre sozinha com quatro perguntas de clicar (o papel, os sistemas, o
 * que o time usa e a hora em que o dia termina). Com as respostas, a Sala fica
 * do papel, o filtro de sistema fica no da pessoa, as conexões que faltam
 * aparecem e o lembrete do dia fica na hora certa. O passeio continua no "?".
 */

const fd = t.chat.firstDay;
const STORAGE_KEY = 'maestro-primeiro-dia-conversado';

/** Se a conversa do primeiro dia já foi vista neste computador. */
function seen(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return true;
  }
}

function usedBefore(): boolean {
  try {
    return localStorage.getItem('maestro-passeio-visto') !== null;
  } catch {
    return false;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(STORAGE_KEY, new Date().toISOString());
  } catch {
    // Vale nesta sessão.
  }
}

/** Abre a conversa do primeiro dia, numa conversa nova. */
export function startFirstDayChat(): void {
  markSeen();
  newThread();
  addMessages([
    { role: 'maestro', text: fd.hello },
    { role: 'maestro', text: fd.role.ask, firstDay: 'role' },
  ]);
  openChat();
}

/**
 * Na primeira vez que a pessoa abre o app: a conversa do primeiro dia, em vez
 * do passeio (que fica no "?"). Um navegador controlado por robô (os testes)
 * não é uma pessoa abrindo o app pela primeira vez.
 */
export function startFirstDayIfFirstTime(): boolean {
  if (navigator.webdriver === true || seen()) return false;
  // Quem já usava o app (já viu o passeio) não é o primeiro dia.
  if (usedBefore()) {
    markSeen();
    return false;
  }
  startFirstDayChat();
  // O passeio não abre por cima: ele continua no "?" do alto.
  endTour();
  return true;
}

const ROLES: readonly RoomRole[] = ['dev', 'po', 'lead', 'qa'];
const HAS: ReadonlyArray<{ id: 'azure' | 'teams' | 'datadog' | 'aws'; connection: ConnectionId }> = [
  { id: 'azure', connection: 'azure' },
  { id: 'teams', connection: 'teams' },
  { id: 'datadog', connection: 'datadog' },
  { id: 'aws', connection: 'bedrock' },
];

/** Responde a pergunta: a resposta da pessoa, e a próxima pergunta (ou o fim). */
function answer(message: ChatMessage, said: string, next: FirstDayStep, nextText: string): void {
  updateMessage(message.id, (each) => ({ ...each, firstDay: each.firstDay, setting: { state: 'applied' } }));
  addMessages([
    { role: 'me', text: said },
    { role: 'maestro', text: nextText, firstDay: next },
  ]);
}

export function FirstDayStepView({ message, active }: { message: ChatMessage; active: boolean }): ReactNode {
  const { api, snapshot, setSystemId, notify } = useApp();
  const [, changeLayout] = useRoomLayout();
  const [systems, setSystems] = useState<readonly string[]>([]);
  const [has, setHas] = useState<readonly string[]>([]);
  const answered = !active || message.setting?.state === 'applied';
  const step = message.firstDay;

  const question = <p className="text-[0.9375rem]">{message.text}</p>;
  const counter = step && step !== 'done' ? <span className="text-caption text-muted-foreground">{fd.question(['role', 'systems', 'has', 'end-of-day'].indexOf(step) + 1)}</span> : null;
  const skip =
    !answered && step !== 'done' ? (
      <button
        type="button"
        onClick={() => answer(message, fd.skip, 'done', [fd.done, fd.tourHint].join(' '))}
        className="cursor-pointer self-start text-caption font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
      >
        {fd.skip}
      </button>
    ) : null;

  if (step === 'done') {
    const missing = HAS.some((each) => snapshot.connections.find((connection) => connection.id === each.connection)?.status !== 'connected');
    return (
      <div className="flex flex-col gap-2" data-first-day="done">
        {question}
        {missing ? (
          <Button size="sm" className="self-start" icon={<ArrowRight aria-hidden className="size-3.5" />} onClick={() => navigate({ screen: 'connections' })}>
          {fd.openConnections}
        </Button>
        ) : null}
      </div>
    );
  }

  if (step === 'role') {
    return (
      <div className="flex flex-col gap-2" data-first-day="role">
        {question}
        {answered ? null : (
          <div role="group" aria-label={fd.role.ask} className="flex flex-wrap gap-2">
            {ROLES.map((role) => (
              <Button
                key={role}
                size="sm"
                variant={role === 'dev' ? 'primary' : 'secondary'}
                onClick={() => {
                  changeLayout(() => layoutForRole(role));
                  answer(message, fd.role.options[role], 'systems', snapshot.systems.length > 0 ? fd.systems.ask : `${fd.systems.ask} ${fd.systems.none}`);
                }}
              >
                {fd.role.options[role]}
              </Button>
            ))}
          </div>
        )}
        {counter}
        {skip}
      </div>
    );
  }

  if (step === 'systems') {
    const toggle = (id: string): void => setSystems((before) => (before.includes(id) ? before.filter((each) => each !== id) : [...before, id]));
    return (
      <div className="flex flex-col gap-2" data-first-day="systems">
        {question}
        {answered ? null : (
          <>
            {snapshot.systems.length > 0 ? (
              <div role="group" aria-label={fd.systems.ask} className="flex flex-wrap gap-2">
                {snapshot.systems.map((system) => (
                  <Chip key={system.id} on={systems.includes(system.id)} onClick={() => toggle(system.id)}>
                    {system.name}
                  </Chip>
                ))}
              </div>
            ) : null}
            <Button
              size="sm"
              variant="primary"
              className="self-start"
              onClick={() => {
                const names = snapshot.systems.filter((system) => systems.includes(system.id)).map((system) => system.name);
                setSystemId(systems.length === 1 ? systems[0]! : null);
                answer(message, names.length > 0 ? names.join(', ') : fd.systems.all, 'has', fd.has.ask);
              }}
            >
              {fd.systems.next}
            </Button>
          </>
        )}
        {counter}
        {skip}
      </div>
    );
  }

  if (step === 'has') {
    const toggle = (id: string): void => setHas((before) => (before.includes(id) ? before.filter((each) => each !== id) : [...before, id]));
    return (
      <div className="flex flex-col gap-2" data-first-day="has">
        {question}
        {answered ? null : (
          <>
            <div role="group" aria-label={fd.has.ask} className="flex flex-wrap gap-2">
              {HAS.map((each) => (
                <Chip key={each.id} on={has.includes(each.id)} onClick={() => toggle(each.id)}>
                  {fd.has.options[each.id]}
                </Chip>
              ))}
            </div>
            <Button
              size="sm"
              variant="primary"
              className="self-start"
              onClick={() => {
                const chosen = HAS.filter((each) => has.includes(each.id));
                const missing = chosen.filter((each) => snapshot.connections.find((connection) => connection.id === each.connection)?.status !== 'connected').map((each) => fd.has.options[each.id]);
                const said = chosen.length > 0 ? chosen.map((each) => fd.has.options[each.id]).join(', ') : fd.systems.all;
                answer(message, said, 'end-of-day', [missing.length > 0 ? fd.missing(missing) : fd.nothingMissing, fd.endOfDay.ask].join(' '));
              }}
            >
              {fd.has.next}
            </Button>
          </>
        )}
        {counter}
        {skip}
      </div>
    );
  }

  // A hora em que o dia termina: o dia de trabalho e o lembrete de registrar o dia meia hora antes.
  return (
    <div className="flex flex-col gap-2" data-first-day="end-of-day">
      {question}
      {answered ? null : (
        <div role="group" aria-label={fd.endOfDay.ask} className="flex flex-wrap gap-2">
          {fd.endOfDay.options.map((end) => (
            <Button
              key={end}
              size="sm"
              onClick={() => {
                const remind = halfHourBefore(end);
                const day = dayLogSettingsOf(snapshot.settings);
                void api
                  .saveSettings({ workday: { ...snapshot.settings.workday, end }, dayLog: { ...day, on: true, at: remind } })
                  .then(() => notify(t.chat.setting.applied))
                  .catch(() => undefined);
                answer(message, end, 'done', [fd.endOfDaySet(end, remind), fd.done, fd.tourHint].join(' '));
              }}
            >
              {end}
            </Button>
          ))}
          <Button size="sm" variant="ghost" onClick={() => answer(message, fd.endOfDay.keep, 'done', [fd.done, fd.tourHint].join(' '))}>
            {fd.endOfDay.keep}
          </Button>
        </div>
      )}
      {counter}
      {skip}
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }): ReactNode {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        'inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-sm',
        on ? 'border-primary bg-primary/10 font-medium text-foreground' : 'border-border bg-background hover:border-border-strong hover:bg-muted',
      )}
    >
      {on ? <Check aria-hidden className="size-3.5 text-primary" /> : null}
      {children}
    </button>
  );
}

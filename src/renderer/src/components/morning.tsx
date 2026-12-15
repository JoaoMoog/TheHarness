import { Pause, Play, RotateCcw, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { MORNING_SEEN_KEY, morningBrief, offerMorning } from '@shared/domain/control/morning';
import { meetingAt } from '@shared/domain/calendar/calendar';
import { morningVoiceOn } from '@shared/domain/settings/outside';
import { toLocalDateString } from '@shared/kernel/time';
import { Button, Modal, useDismiss } from '@/components/kit';
import { useApp } from '@/lib/app';
import { readRemembered, writeRemembered } from '@/lib/remembered';
import { chosenReadingVoice, read, readingVoices } from '@/lib/speech';
import type { Speaking } from '@/lib/speech';
import { t } from '@/textos';

/**
 * O bom dia falado (0.49.0): um minuto com o resumo do dia, oferecido na
 * primeira abertura do dia. O texto é montado por regra; a voz é a do Amazon
 * Polly quando a AWS está conectada (com pausa e a barra do quanto já foi
 * falado) e, sem ela, a voz deste computador.
 */

/** Espera a tela assentar (o passeio, as novidades) antes de oferecer. */
const SETTLE_MS = 1500;

export const markMorningSeen = (now: Date): void => writeRemembered(MORNING_SEEN_KEY, toLocalDateString(now));

/** Oferece o bom dia uma vez por dia, quando nada mais está aberto por cima. */
export function useMorningOffer(): void {
  const { snapshot, now, open, overlay } = useApp();
  const busy = overlay !== null;
  const enabled = morningVoiceOn(snapshot.settings);
  const inMeeting = Boolean(meetingAt(snapshot.meetings?.items ?? [], now));
  const asked = useRef(false);
  useEffect(() => {
    // Um robô de teste não ganha o bom dia sozinho: os testes abrem pela busca.
    if (asked.current || busy || navigator.webdriver === true) return;
    if (!offerMorning({ enabled, seenDay: readRemembered(MORNING_SEEN_KEY), now, inMeeting })) return;
    const timer = window.setInterval(() => {
      if (document.querySelector('[role="dialog"]')) return;
      window.clearInterval(timer);
      asked.current = true;
      open({ kind: 'morning' });
    }, SETTLE_MS);
    return () => window.clearInterval(timer);
  }, [busy, enabled, inMeeting, now, open]);
}

const clockOf = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

type Playback =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'playing'; at: number; total: number; paused: boolean; polly: boolean }
  | { state: 'done'; total: number; polly: boolean }
  | { state: 'failed' };

export function MorningDialog(): ReactNode {
  const { snapshot, now, close } = useApp();
  // O resumo é o do momento em que o modal abriu: não muda enquanto a pessoa ouve.
  const [lines] = useState(() => t.foraDaTela.morning.script(morningBrief(snapshot, now)));
  const [brief] = useState(() => morningBrief(snapshot, now));
  const [playback, setPlayback] = useState<Playback>({ state: 'idle' });
  const inMeeting = Boolean(meetingAt(snapshot.meetings?.items ?? [], now));
  const player = useRef<{ context?: AudioContext; speaking?: Speaking; frame?: number } | null>(null);
  const m = t.foraDaTela.morning;
  const text = useMemo(() => lines.join(' '), [lines]);

  // Abriu, está visto: hoje não é oferecido de novo.
  useEffect(() => markMorningSeen(now), [now]);

  // Fechar o modal cala a voz.
  useEffect(() => () => stop(), []);

  function stop(): void {
    const current = player.current;
    player.current = null;
    if (!current) return;
    if (current.frame !== undefined) cancelAnimationFrame(current.frame);
    current.speaking?.stop();
    void current.context?.close().catch(() => undefined);
  }

  async function listen(): Promise<void> {
    stop();
    setPlayback({ state: 'loading' });
    const handle: NonNullable<typeof player.current> = {};
    player.current = handle;
    const speech = window.desktop?.speech;
    const here = speech ? await speech.available().catch(() => ({ polly: false, faber: false })) : { polly: false, faber: false };
    if (player.current !== handle) return;
    if (here.polly && speech) {
      // O Polly: o som inteiro chega de uma vez, então dá para pausar e mostrar quanto falta.
      const said = await speech.say(text, 'polly').catch(() => null);
      if (player.current !== handle) return;
      if (said && said.samples.length > 0) {
        try {
          const context = new AudioContext();
          const buffer = context.createBuffer(1, said.samples.length, said.sampleRate);
          buffer.copyToChannel(Float32Array.from(said.samples), 0);
          const source = context.createBufferSource();
          source.buffer = buffer;
          source.connect(context.destination);
          handle.context = context;
          const total = buffer.duration;
          source.onended = () => {
            if (player.current !== handle) return;
            if (handle.frame !== undefined) cancelAnimationFrame(handle.frame);
            setPlayback({ state: 'done', total, polly: true });
          };
          source.start();
          const tick = (): void => {
            if (player.current !== handle) return;
            setPlayback({ state: 'playing', at: Math.min(total, context.currentTime), total, paused: context.state === 'suspended', polly: true });
            handle.frame = requestAnimationFrame(tick);
          };
          tick();
          return;
        } catch {
          // Sem som neste computador: tenta a voz daqui.
        }
      }
    }
    // Sem o Polly: a voz escolhida nos Ajustes (a Faber ou a do Windows), sem pausa.
    const voices = await readingVoices().catch(() => []);
    if (player.current !== handle) return;
    const voice = chosenReadingVoice(voices.filter((each) => each.engine !== 'polly'), snapshot.settings.speechVoice);
    if (!voice) {
      setPlayback({ state: 'failed' });
      return;
    }
    const speaking = read(text, voice, voices);
    handle.speaking = speaking;
    setPlayback({ state: 'playing', at: 0, total: 0, paused: false, polly: false });
    const how = await speaking.done;
    if (player.current !== handle) return;
    setPlayback(how === 'failed' ? { state: 'failed' } : { state: 'done', total: 0, polly: false });
  }

  function togglePause(): void {
    const context = player.current?.context;
    if (!context) {
      // A voz deste computador não pausa: para.
      stop();
      setPlayback({ state: 'idle' });
      return;
    }
    if (context.state === 'suspended') void context.resume();
    else void context.suspend();
  }

  const playing = playback.state === 'playing';
  const share = playing && playback.total > 0 ? playback.at / playback.total : playback.state === 'done' ? 1 : 0;

  return (
    <Modal
      title={m.title(brief.period, brief.name)}
      onClose={close}
      footer={<Footer playback={playback} inMeeting={inMeeting} onListen={() => void listen()} onPause={togglePause} />}
    >
      <div data-morning className="flex flex-col gap-4">
        <p className="text-muted-foreground">{m.offer}</p>
        {playing || playback.state === 'done' ? (
          <div className="flex flex-col gap-1.5">
            <div
              role="progressbar"
              aria-label={m.progressLabel}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(share * 100)}
              className="h-2 overflow-hidden rounded-full bg-muted"
            >
              <div className="h-full rounded-full bg-kind-agent transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${Math.round(share * 100)}%` }} />
            </div>
            <p className="flex justify-between text-caption text-muted-foreground">
              <span>{playback.polly ? m.pollyVoice : m.localVoice}</span>
              {playing && playback.total > 0 ? <span className="font-mono tabular-nums">{m.progress(clockOf(playback.at), clockOf(playback.total))}</span> : null}
            </p>
          </div>
        ) : null}
        {playback.state === 'loading' ? <p className="text-sm text-muted-foreground" role="status">{m.loading}</p> : null}
        {playback.state === 'failed' ? <p className="text-sm text-warning" role="status">{m.failed}</p> : null}
        {inMeeting ? <p className="text-sm text-muted-foreground">{m.inMeeting}</p> : null}
        <ul data-morning-text className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/40 p-4 text-sm leading-relaxed">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

function Footer({ playback, inMeeting, onListen, onPause }: { playback: Playback; inMeeting: boolean; onListen: () => void; onPause: () => void }): ReactNode {
  const dismiss = useDismiss();
  const m = t.foraDaTela.morning;
  return (
    <>
      <Button variant="ghost" onClick={dismiss}>
        {playback.state === 'idle' ? m.skip : m.close}
      </Button>
      {playback.state === 'playing' ? (
        <Button variant="primary" icon={!playback.polly ? <Square aria-hidden className="size-4" /> : playback.paused ? <Play aria-hidden className="size-4" /> : <Pause aria-hidden className="size-4" />} onClick={onPause}>
          {!playback.polly ? m.stop : playback.paused ? m.resume : m.pause}
        </Button>
      ) : (
        <Button
          variant="primary"
          data-autofocus
          disabled={inMeeting}
          busy={playback.state === 'loading'}
          title={inMeeting ? m.inMeeting : undefined}
          icon={playback.state === 'done' ? <RotateCcw aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}
          onClick={onListen}
        >
          {playback.state === 'done' ? m.again : m.listen}
        </Button>
      )}
    </>
  );
}

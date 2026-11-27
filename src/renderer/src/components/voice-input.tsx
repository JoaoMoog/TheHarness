import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Heard } from '@shared/domain';
import type { MicProblem } from '@shared/rules/voice';
import { Button, ToneIcon } from '@/components/kit';
import { Spinner } from '@/components/ui/spinner';
import { useApp } from '@/lib/app';
import { MicError, openMicrophone, openPretendMicrophone } from '@/lib/voice-capture';
import type { Listening } from '@/lib/voice-capture';
import { t } from '@/textos';

/**
 * "Falar": opens the microphone only while "Ouvindo…" is on the screen,
 * stops when the person stops talking (or presses Parar or Esc), and hands
 * over what was said as text. Problems are said here, in plain words.
 *
 * The microphone is let go if the window is hidden or the screen changes, and
 * whatever was being heard is dropped.
 */

type Stage = 'idle' | 'opening' | 'listening' | 'understanding';

export interface VoiceInputProps {
  /** What was said, as text, once understood. */
  onHeard(heard: { text: string; seconds: number }): void;
  /** While the microphone or the voice is at work: the screen can hold its other buttons meanwhile. */
  onWorking?(working: boolean): void;
  disabled?: boolean;
  /** The words on the button: "Falar" by default. */
  label?: string;
  /** Starts listening by itself, a moment after it appears (the Conversa, after reading the question aloud). */
  autoStart?: boolean;
}

/** How full the level bar is for a level: the room barely moves it, a voice fills half or more. */
const levelPercent = (level: number): number => Math.round(Math.min(1, Math.sqrt(Math.max(0, level) / 0.25)) * 100);

export function VoiceInput({ onHeard, onWorking, disabled = false, label = t.voice.talk, autoStart = false }: VoiceInputProps): ReactNode {
  const { api } = useApp();
  const [stage, setStage] = useState<Stage>('idle');
  const [trouble, setTrouble] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const listening = useRef<Listening | null>(null);
  /** Set when what is being heard must be dropped: the window was hidden or the screen changed. */
  const dropped = useRef(false);
  const mounted = useRef(false);
  const working = stage !== 'idle';
  // The latest callbacks, without starting the microphone over when the screen draws again.
  const handlers = useRef({ onHeard, onWorking });
  handlers.current = { onHeard, onWorking };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      dropped.current = true;
      listening.current?.stop();
      void api.cancelTranscription();
    };
  }, [api]);

  // The moment after it appears, when asked to: the person opened the Conversa to talk.
  const startedAlone = useRef(false);
  useEffect(() => {
    if (!autoStart || disabled || startedAlone.current) return;
    const timer = setTimeout(() => {
      startedAlone.current = true;
      void start();
    }, 300);
    return () => clearTimeout(timer);
  }, [autoStart, disabled]);

  /** Parar: stop listening and keep what was said, or stop turning it into text. */
  function stop(): void {
    if (listening.current) listening.current.stop();
    else if (stage === 'understanding') void api.cancelTranscription();
  }

  useEffect(() => {
    if (!working) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (listening.current) listening.current.stop();
      else void api.cancelTranscription();
    };
    const onHidden = (): void => {
      if (document.visibilityState !== 'hidden') return;
      dropped.current = true;
      listening.current?.stop();
      void api.cancelTranscription();
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, [working, api]);

  /** Told right away, not after the next drawing: the screen may take this button away with what was heard. */
  function end(problem: string | null): void {
    listening.current = null;
    handlers.current.onWorking?.(false);
    if (!mounted.current) return;
    setLevel(0);
    setTrouble(problem);
    setStage('idle');
  }

  async function start(): Promise<void> {
    dropped.current = false;
    setTrouble(null);
    setStage('opening');
    handlers.current.onWorking?.(true);
    let session: Listening;
    try {
      session = await (window.desktop ? openMicrophone : openPretendMicrophone)({ onLevel: (value) => mounted.current && setLevel(value) });
    } catch (error) {
      end(t.voice.mic[await micTrouble(error)]);
      return;
    }
    if (!mounted.current || dropped.current) {
      session.stop();
      return end(null);
    }
    listening.current = session;
    setStage('listening');

    let samples: Float32Array;
    try {
      samples = (await session.done).samples;
    } catch {
      return end(t.voice.mic.other);
    }
    listening.current = null;
    if (dropped.current) return end(null);
    if (samples.length === 0) return end(t.voice.nothing);

    setStage('understanding');
    let heard: Heard;
    try {
      heard = await api.transcribe(samples);
    } catch {
      heard = { problem: 'crashed' };
    }
    if (dropped.current) return end(null);
    if ('problem' in heard) return end(heard.problem === 'stopped' ? null : t.voice.problem[heard.problem]);
    if (!heard.text) return end(t.voice.unclear);
    end(null);
    handlers.current.onHeard(heard);
  }

  const percent = levelPercent(level);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {working ? (
          <Button variant="primary" icon={<Square aria-hidden className="size-4" />} disabled={stage === 'opening'} onClick={stop}>
            {t.voice.stop}
          </Button>
        ) : (
          <Button variant="primary" icon={<Mic aria-hidden className="size-4" />} disabled={disabled} onClick={() => void start()}>
            {label}
          </Button>
        )}
        {stage === 'listening' ? (
          <div
            role="meter"
            aria-label={t.voice.level}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-2 w-32 overflow-hidden rounded-full bg-muted"
          >
            <div className="h-full rounded-full bg-primary transition-[width] duration-75" style={{ width: `${percent}%` }} />
          </div>
        ) : null}
        <span role="status" className="inline-flex items-center gap-2 text-sm empty:hidden">
          {stage === 'opening' ? t.voice.opening : null}
          {stage === 'listening' ? <span className="font-medium">{t.voice.listening}</span> : null}
          {stage === 'understanding' ? (
            <>
              <Spinner />
              {t.voice.understanding}
            </>
          ) : null}
        </span>
      </div>
      {stage === 'listening' ? <p className="text-caption text-muted-foreground">{t.voice.listeningHint}</p> : null}
      <div aria-live="polite" className="empty:hidden">
        {trouble ? (
          <p className="flex items-start gap-2 text-sm">
            <ToneIcon tone="warn" className="mt-0.5 shrink-0" />
            <span>{trouble}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Why the microphone did not open. A refusal from Windows can look like a
 * busy microphone to the page, so Windows is asked (in the app only).
 */
async function micTrouble(error: unknown): Promise<MicProblem> {
  const problem = error instanceof MicError ? error.problem : 'other';
  if (problem === 'missing' || !window.desktop) return problem;
  const access = await window.desktop.micAccess().catch(() => 'unknown');
  return access === 'denied' || access === 'restricted' ? 'blocked' : problem;
}

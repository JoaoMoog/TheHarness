import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Heard } from '@shared/domain/model';
import type { MicProblem } from '@shared/domain/checkin/voice';
import { Button, ToneIcon } from '@/components/kit';
import { Spinner } from '@/components/ui/spinner';
import { useApp } from '@/lib/app';
import { MicError, openMicrophone, openPretendMicrophone } from '@/lib/voice-capture';
import type { Listening } from '@/lib/voice-capture';
import { t } from '@/textos';
import { useHiddenFunctions } from '@/lib/functions';

/**
 * "Falar": abre o microfone só enquanto "Ouvindo…" está na tela, para quando a
 * pessoa para de falar (ou aperta Parar ou Esc) e entrega o que foi dito como
 * texto. Os problemas são ditos aqui, em palavras simples.
 *
 * O microfone é liberado se a janela é escondida ou a tela muda, e o que estava
 * sendo ouvido é descartado.
 */

type Stage = 'idle' | 'opening' | 'listening' | 'understanding';

export interface VoiceInputProps {
  /** O que foi dito, como texto, depois de entendido. */
  onHeard(heard: { text: string; seconds: number }): void;
  /** Enquanto o microfone ou a voz está trabalhando: a tela pode segurar os outros botões nesse meio-tempo. */
  onWorking?(working: boolean): void;
  disabled?: boolean;
  /** As palavras no botão: "Falar", se nada for dito. */
  label?: string;
  /** Começa a escutar sozinho, um instante depois de aparecer (a Conversa, depois de ler a pergunta em voz alta). */
  autoStart?: boolean;
  /**
   * Só o botão do microfone, com o ícone, para ficar ao lado de um campo (o "Novo pedido ou card", a conversa).
   * O que acontece com a voz ("Ouvindo…", o nível, um problema) vem antes do botão, numa linha que
   * ocupa a largura toda de uma grade (`col-span-full row-start-1`): o botão e a linha entram na grade de quem usa.
   */
  compact?: boolean;
}

/** Quanto a barra de nível enche para um nível: o som da sala quase não a mexe, uma voz enche metade ou mais. */
const levelPercent = (level: number): number => Math.round(Math.min(1, Math.sqrt(Math.max(0, level) / 0.25)) * 100);

/** O microfone; some quando a pessoa escondeu a voz em Ajustes › Funções. */
export function VoiceInput(props: VoiceInputProps): ReactNode {
  const hidden = useHiddenFunctions();
  return hidden.includes('voice') ? null : <VoiceInputOn {...props} />;
}

function VoiceInputOn({ onHeard, onWorking, disabled = false, label = t.voice.talk, autoStart = false, compact = false }: VoiceInputProps): ReactNode {
  const { api, snapshot } = useApp();
  /** Na primeira vez, o modelo da voz ainda está chegando: o "Virando texto…" diz quanto falta. */
  const preparing = snapshot.localAi?.voice.downloading;
  const understandingText = preparing === undefined ? t.voice.understanding : t.voice.preparing(preparing);
  const [stage, setStage] = useState<Stage>('idle');
  const [trouble, setTrouble] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const listening = useRef<Listening | null>(null);
  /** Definido quando o que está sendo ouvido deve ser descartado: a janela foi escondida ou a tela mudou. */
  const dropped = useRef(false);
  const mounted = useRef(false);
  const working = stage !== 'idle';
  // Os callbacks mais recentes, sem recomeçar o microfone quando a tela é desenhada de novo.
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

  // Logo depois de aparecer, quando pedido: a pessoa abriu a Conversa para falar.
  const startedAlone = useRef(false);
  useEffect(() => {
    if (!autoStart || disabled || startedAlone.current) return;
    const timer = setTimeout(() => {
      startedAlone.current = true;
      void start();
    }, 300);
    return () => clearTimeout(timer);
  }, [autoStart, disabled]);

  /** Parar: para de escutar e fica com o que foi dito, ou para de transformar isso em texto. */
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

  /** Avisado na hora, e não depois do próximo desenho: a tela pode tirar este botão junto com o que foi ouvido. */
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
  const meter =
    stage === 'listening' ? (
      <div
        role="meter"
        aria-label={t.voice.level}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2 w-32 shrink-0 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary transition-[width] duration-75" style={{ width: `${percent}%` }} />
      </div>
    ) : null;

  if (compact) {
    return (
      <>
        <div data-voice-status className="col-span-full row-start-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm empty:hidden">
          {stage === 'opening' ? <span role="status">{t.voice.opening}</span> : null}
          {stage === 'listening' ? (
            <>
              <span role="status" className="inline-flex items-center gap-2 font-medium">
                <span aria-hidden className="size-2 animate-pulse rounded-full bg-destructive" />
                {t.voice.listening}
              </span>
              {meter}
              <span className="text-caption text-muted-foreground">{t.voice.listeningHint}</span>
            </>
          ) : null}
          {stage === 'understanding' ? (
            <span role="status" className="inline-flex items-center gap-2">
              <Spinner />
              {understandingText}
            </span>
          ) : null}
          {trouble && stage === 'idle' ? (
            <p role="status" className="flex items-start gap-2">
              <ToneIcon tone="warn" className="mt-0.5 shrink-0" />
              <span>{trouble}</span>
            </p>
          ) : null}
        </div>
        {working ? (
          <Button
            variant="primary"
            aria-label={t.voice.stop}
            title={t.voice.stop}
            icon={<Square aria-hidden className="size-4" />}
            disabled={stage === 'opening'}
            onClick={stop}
            className="w-10 px-0"
          />
        ) : (
          <Button aria-label={label} title={label} icon={<Mic aria-hidden className="size-4" />} disabled={disabled} onClick={() => void start()} className="w-10 px-0" />
        )}
      </>
    );
  }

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
        {meter}
        <span role="status" className="inline-flex items-center gap-2 text-sm empty:hidden">
          {stage === 'opening' ? t.voice.opening : null}
          {stage === 'listening' ? <span className="font-medium">{t.voice.listening}</span> : null}
          {stage === 'understanding' ? (
            <>
              <Spinner />
              {understandingText}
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
 * Por que o microfone não abriu. Uma recusa do Windows pode parecer, para a
 * página, um microfone ocupado, então o Windows é consultado (só no app).
 */
async function micTrouble(error: unknown): Promise<MicProblem> {
  const problem = error instanceof MicError ? error.problem : 'other';
  if (problem === 'missing' || !window.desktop) return problem;
  const access = await window.desktop.micAccess().catch(() => 'unknown');
  return access === 'denied' || access === 'restricted' ? 'blocked' : problem;
}

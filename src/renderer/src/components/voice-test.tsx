import { ClipboardCopy, RotateCcw, Square, Volume2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { LocalAiTest } from '@shared/domain/model';
import { meetingAt } from '@shared/domain/calendar/calendar';
import { PROOF_SIZE, proofScore, proofSentences, wordErrors } from '@shared/domain/checkin/voice';
import type { ProofAnswer } from '@shared/domain/checkin/voice';
import { Button, Disclosure, Panel, Select, Switch } from '@/components/kit';
import { Progress } from '@/components/ui/progress';
import { VoiceInput } from '@/components/voice-input';
import { useApp } from '@/lib/app';
import { chosenReadingVoice, read, readingVoices } from '@/lib/speech';
import type { ReadingVoice } from '@/lib/speech';
import type { Speaking } from '@/lib/speech';
import { t } from '@/textos';

/**
 * "Teste de voz", em Ajustes: o microfone é ouvido, e com que frequência a voz
 * erra as palavras da pessoa? "Testar microfone" transforma uma frase em texto;
 * "Prova da voz" pede para a pessoa ler doze e diz quantas palavras saíram
 * erradas e quanto tempo cada uma levou. Nada fica guardado: sair da tela
 * esquece tudo.
 */
export function VoiceTestCard(): ReactNode {
  const { api, snapshot } = useApp();
  const sendAloneId = useId();
  const voice = snapshot.localAi?.voice;
  if (!voice) return null;
  const conversation = snapshot.settings.conversation;
  const s = t.conversation.settings;
  // Sem o modelo ainda, o microfone funciona do mesmo jeito: o app baixa a voz na primeira vez.
  const ready = snapshot.settings.localAi.voice;
  const v = t.voiceTest;

  return (
    <Panel aria-labelledby="voice-test-title" className="flex max-w-3xl flex-col gap-5 p-5">
      <div className="flex flex-col gap-1">
        <h2 id="voice-test-title" className="text-base font-semibold">
          {v.title}
        </h2>
        <p className="text-muted-foreground">{v.intro}</p>
        {!ready ? <p className="text-sm">{v.off}</p> : voice.model ? null : <p className="text-sm text-muted-foreground">{v.noModel}</p>}
      </div>
      <div className="flex items-start justify-between gap-6">
        <div>
          <h3 id={sendAloneId} className="font-sans text-[0.9375rem] font-semibold">
            {s.sendAlone}
          </h3>
          <p className="text-sm text-muted-foreground">{s.sendAloneHint}</p>
        </div>
        <Switch
          checked={conversation.sendAlone}
          onChange={(sendAlone) => void api.saveSettings({ conversation: { ...conversation, sendAlone } })}
          labelledBy={sendAloneId}
        />
      </div>
      <MicTest ready={ready} />
      <ProofTest ready={ready} model={voice.model?.name ?? voice.available?.name ?? ''} tested={voice.test} />
      <ListenTest />
    </Panel>
  );
}

/** "Ouvir": a voz que vai ler as perguntas (a neural deste app, ou uma do Windows), e qual é ela. */
function ListenTest(): ReactNode {
  const { api, snapshot, now } = useApp();
  const [voices, setVoices] = useState<ReadingVoice[] | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = useRef<Speaking | null>(null);
  const selectId = useId();
  const v = t.voiceTest;

  useEffect(() => {
    let alive = true;
    void readingVoices().then((found) => alive && setVoices(found));
    return () => {
      alive = false;
      current.current?.stop();
    };
  }, []);

  const inMeeting = Boolean(meetingAt(snapshot.meetings?.items ?? [], now));
  const voice = voices ? chosenReadingVoice(voices, snapshot.settings.speechVoice) : undefined;

  async function listen(): Promise<void> {
    if (!voice || inMeeting) return;
    setFailed(false);
    setSpeaking(true);
    const reading = read(v.listenSample, voice, voices ?? []);
    current.current = reading;
    const how = await reading.done;
    if (current.current !== reading) return;
    current.current = null;
    setSpeaking(false);
    setFailed(how === 'failed');
  }

  return (
    <section aria-labelledby="listen-title" className="flex flex-col gap-3">
      <div>
        <h3 id="listen-title" className="font-sans text-[0.9375rem] font-semibold">
          {v.listenTitle}
        </h3>
        <p className="text-sm text-muted-foreground">{v.listenHint}</p>
      </div>
      {voices === null ? <p className="text-sm text-muted-foreground">{v.listenLooking}</p> : null}
      {voices !== null && voices.length === 0 ? <p className="text-sm">{v.listenNone}</p> : null}
      {voice ? (
        <div className="flex flex-wrap items-end gap-3">
          {voices && voices.length > 1 ? (
            <div className="flex flex-col gap-1">
              <label htmlFor={selectId} className="text-sm font-medium">
                {v.listenVoice}
              </label>
              <Select
                id={selectId}
                wrapperClassName="w-64"
                value={voice.id}
                onChange={(event) => void api.saveSettings({ speechVoice: event.target.value })}
              >
                {voices.map((each) => (
                  <option key={each.id} value={each.id}>
                    {each.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            <p className="text-sm">{voice.label}</p>
          )}
          {speaking ? (
            <Button icon={<Square aria-hidden className="size-4" />} onClick={() => current.current?.stop()}>
              {v.listenStop}
            </Button>
          ) : (
            <Button icon={<Volume2 aria-hidden className="size-4" />} disabled={inMeeting} onClick={() => void listen()}>
              {v.listen}
            </Button>
          )}
        </div>
      ) : null}
      {voice && inMeeting ? <p className="text-sm text-muted-foreground">{v.listenMeeting}</p> : null}
      <div aria-live="polite" className="empty:hidden">
        {failed ? <p className="text-sm">{v.listenFailed}</p> : null}
      </div>
    </section>
  );
}

/** Uma frase, qualquer frase: o que a voz entendeu, e quanto tempo levou. */
function MicTest({ ready }: { ready: boolean }): ReactNode {
  const [heard, setHeard] = useState<{ text: string; seconds: number } | null>(null);
  const v = t.voiceTest;
  return (
    <section aria-labelledby="mic-test-title" className="flex flex-col gap-3">
      <div>
        <h3 id="mic-test-title" className="font-sans text-[0.9375rem] font-semibold">
          {v.mic}
        </h3>
        <p className="text-sm text-muted-foreground">{v.micHint}</p>
      </div>
      <VoiceInput disabled={!ready} onHeard={setHeard} onWorking={(working) => working && setHeard(null)} />
      <div aria-live="polite" className="empty:hidden">
        {heard ? (
          <figure className="flex flex-col gap-1 rounded-md bg-muted p-4">
            <figcaption className="text-sm text-muted-foreground">{v.heard}</figcaption>
            <blockquote className="text-[0.9375rem]">{heard.text}</blockquote>
            <p className="text-caption text-muted-foreground">{t.voice.took(heard.seconds)}</p>
          </figure>
        ) : null}
      </div>
    </section>
  );
}

type Proof =
  | { kind: 'idle' }
  | { kind: 'reading'; sentences: string[]; answers: Array<ProofAnswer | null>; current: { heard: string; seconds: number } | null }
  | { kind: 'done'; sentences: string[]; answers: Array<ProofAnswer | null> };

/** Doze frases, lidas em voz alta uma por uma; no fim, quantas palavras saíram erradas. */
function ProofTest({ ready, model, tested }: { ready: boolean; model: string; tested: LocalAiTest | undefined }): ReactNode {
  const { snapshot, notify } = useApp();
  const [proof, setProof] = useState<Proof>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const v = t.voiceTest;

  function begin(): void {
    // Os nomes da própria pessoa, nunca os de uma reunião: um sistema, um repositório, o card de uma tarefa aberta.
    const open = snapshot.tasks.filter((task) => task.stage !== 'done');
    const sentences = proofSentences({
      systems: snapshot.systems.map((system) => system.name),
      repositories: snapshot.repositories.map((repository) => repository.name),
      cards: [...open, ...snapshot.tasks].flatMap((task) => (task.cardId ? [task.cardId] : [])),
    });
    setProof({ kind: 'reading', sentences, answers: [], current: null });
  }

  function next(answer: ProofAnswer | null): void {
    if (proof.kind !== 'reading') return;
    const answers = [...proof.answers, answer];
    setProof(
      answers.length >= proof.sentences.length
        ? { kind: 'done', sentences: proof.sentences, answers }
        : { kind: 'reading', sentences: proof.sentences, answers, current: null },
    );
  }

  function stopProof(): void {
    if (proof.kind !== 'reading') return;
    setProof(proof.answers.some(Boolean) ? { kind: 'done', sentences: proof.sentences, answers: proof.answers } : { kind: 'idle' });
  }

  async function copy(text: string): Promise<void> {
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    notify(v.proofCopied);
  }

  return (
    <section aria-labelledby="proof-title" className="flex flex-col gap-3">
      <div>
        <h3 id="proof-title" className="font-sans text-[0.9375rem] font-semibold">
          {v.proof}
        </h3>
        <p className="text-sm text-muted-foreground">{v.proofHint(PROOF_SIZE)}</p>
      </div>

      {proof.kind === 'idle' ? (
        <div>
          <Button disabled={!ready} onClick={begin}>
            {v.proofStart}
          </Button>
        </div>
      ) : null}

      {proof.kind === 'reading' ? (
        <ProofStep
          key={proof.answers.length}
          at={proof.answers.length}
          sentences={proof.sentences}
          current={proof.current}
          busy={busy}
          onBusy={setBusy}
          onHeard={(current) => setProof({ ...proof, current })}
          onAgain={() => setProof({ ...proof, current: null })}
          onNext={() =>
            proof.current &&
            next({ said: proof.sentences[proof.answers.length]!, heard: proof.current.heard, seconds: proof.current.seconds })
          }
          onSkip={() => next(null)}
          onStop={stopProof}
        />
      ) : null}

      {proof.kind === 'done' ? (
        <ProofResult
          sentences={proof.sentences}
          answers={proof.answers}
          model={model}
          tested={tested}
          onCopy={(text) => void copy(text)}
          onRedo={begin}
        />
      ) : null}
    </section>
  );
}

function ProofStep({
  at,
  sentences,
  current,
  busy,
  onBusy,
  onHeard,
  onAgain,
  onNext,
  onSkip,
  onStop,
}: {
  at: number;
  sentences: string[];
  current: { heard: string; seconds: number } | null;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onHeard: (current: { heard: string; seconds: number }) => void;
  onAgain: () => void;
  onNext: () => void;
  onSkip: () => void;
  onStop: () => void;
}): ReactNode {
  const v = t.voiceTest;
  const said = sentences[at]!;
  const last = at === sentences.length - 1;
  const step = v.proofStep(at + 1, sentences.length);
  return (
    <div className="flex flex-col gap-4 rounded-md border border-border p-4">
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{step}</p>
        <Progress value={Math.round((at / sentences.length) * 100)} aria-label={step} className="max-w-sm" />
      </div>
      <figure className="flex flex-col gap-1">
        <figcaption className="text-sm text-muted-foreground">{v.proofRead}</figcaption>
        <blockquote className="font-heading text-lg font-semibold">{said}</blockquote>
      </figure>

      {current ? (
        <div aria-live="polite" className="flex flex-col gap-1 rounded-md bg-muted p-3">
          <p className="text-sm text-muted-foreground">{v.proofHeard}</p>
          <p className="text-[0.9375rem]">{current.heard}</p>
          <p className="text-caption text-muted-foreground">
            {v.proofWrong(wordErrors(said, current.heard).errors)} {t.voice.took(current.seconds)}
          </p>
        </div>
      ) : (
        <VoiceInput onHeard={({ text, seconds }) => onHeard({ heard: text, seconds })} onWorking={onBusy} />
      )}

      <div className="flex flex-wrap items-center gap-2">
        {current ? (
          <>
            <Button variant="primary" onClick={onNext}>
              {last ? v.proofFinish : v.proofNext}
            </Button>
            <Button icon={<RotateCcw aria-hidden className="size-4" />} onClick={onAgain}>
              {v.proofAgain}
            </Button>
          </>
        ) : (
          <Button variant="ghost" disabled={busy} onClick={onSkip}>
            {v.proofSkip}
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={onStop}>
          {v.proofStop}
        </Button>
      </div>
    </div>
  );
}

function ProofResult({
  sentences,
  answers,
  model,
  tested,
  onCopy,
  onRedo,
}: {
  sentences: string[];
  answers: Array<ProofAnswer | null>;
  model: string;
  tested: LocalAiTest | undefined;
  onCopy: (text: string) => void;
  onRedo: () => void;
}): ReactNode {
  const v = t.voiceTest;
  const read = answers.filter((answer): answer is ProofAnswer => answer !== null);
  const score = proofScore(read);
  const percent = Math.round(score.wer * 1000) / 10;
  const report = [
    v.report.title(__APP_VERSION__),
    v.report.model(model),
    ...(tested?.ok ? [t.settings.localAiTested.voice(tested.loadSeconds ?? 0, tested.answerSeconds ?? 0)] : []),
    v.report.cores(navigator.hardwareConcurrency || 0),
    v.report.result(percent, score.errors, score.words),
    v.report.times(score.middleSeconds, score.slowestSeconds),
    '',
    ...answers.flatMap((answer, index) =>
      answer
        ? [v.report.line(index + 1, wordErrors(answer.said, answer.heard).errors, answer.seconds), v.report.said(answer.said), v.report.got(answer.heard)]
        : [v.report.skipped(index + 1)],
    ),
  ].join('\n');

  return (
    <div className="flex flex-col gap-3 rounded-md bg-muted p-4" aria-live="polite">
      <p className="text-[0.9375rem] font-medium">{v.proofResult(percent, score.middleSeconds, score.slowestSeconds)}</p>
      <p className="text-sm text-muted-foreground">{v.proofCount(read.length, sentences.length)}</p>
      <Disclosure summary={v.proofEach}>
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
          {answers.map((answer, index) => (
            <li key={index}>
              {answer ? (
                <>
                  <span className="block">
                    {v.proofSaid}: {answer.said}
                  </span>
                  <span className="block text-muted-foreground">
                    {v.proofGot}: {answer.heard}
                  </span>
                  <span className="block text-caption text-muted-foreground">
                    {v.proofWrong(wordErrors(answer.said, answer.heard).errors)} {t.voice.took(answer.seconds)}
                  </span>
                </>
              ) : (
                <span className="text-muted-foreground">{v.report.skipped(index + 1)}</span>
              )}
            </li>
          ))}
        </ol>
      </Disclosure>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" icon={<ClipboardCopy aria-hidden className="size-4" />} onClick={() => onCopy(report)}>
          {v.proofCopy}
        </Button>
        <Button icon={<RotateCcw aria-hidden className="size-4" />} onClick={onRedo}>
          {v.proofRedo}
        </Button>
      </div>
      <p className="text-caption text-muted-foreground">{v.proofKept}</p>
    </div>
  );
}

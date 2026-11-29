import { FolderOpen, MousePointerClick } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, Panel, ToneIcon } from '@/components/kit';
import { openCaptureFolder, startCaptureTest, useCaptureTest } from '@/lib/capture-test';
import { t } from '@/textos';

/**
 * Deixa a pessoa conferir, no próprio computador, que pegar uma mensagem da
 * tela funciona: faz uma captura de verdade e mostra o que voltou. Só o app
 * instalado consegue fazer isso, então o cartão não é desenhado no navegador.
 */
export function CaptureTestCard(): ReactNode {
  const { status, running, result, cancelled } = useCaptureTest();
  if (!window.desktop) return null;
  const c = t.captureTest;

  return (
    <Panel aria-labelledby="capture-test-title" className="flex max-w-3xl flex-col gap-4 p-5">
      <div className="flex flex-col gap-1">
        <h2 id="capture-test-title" className="text-base font-semibold">
          {c.title}
        </h2>
        <p className="text-muted-foreground">{c.intro}</p>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          variant="primary"
          busy={running}
          icon={<MousePointerClick aria-hidden className="size-4" />}
          onClick={startCaptureTest}
        >
          {c.start}
        </Button>
        {status ? (
          status.shortcut.registered ? (
            <span className="text-sm text-muted-foreground">{c.shortcut(status.shortcut.keys)}</span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-sm">
              <ToneIcon tone="warn" />
              {c.shortcutTaken(status.shortcut.keys)}
            </span>
          )
        ) : null}
      </div>

      {status && status.reader !== 'ready' ? (
        <p className="text-sm text-muted-foreground">
          {status.reader === 'blocked' ? c.readerBlocked : window.desktop.platform === 'win32' ? c.readerNotFound : c.readerMissing}
        </p>
      ) : null}

      {/* Sempre na página, para o que chegar ser anunciado. */}
      <div aria-live="polite" className="flex flex-col gap-4 empty:hidden">
        {cancelled && !running ? <p className="text-sm text-muted-foreground">{c.cancelled}</p> : null}

        {result ? (
          <section aria-labelledby="capture-test-result" className="flex flex-col gap-3 rounded-md bg-muted p-4">
            <h3 id="capture-test-result" className="text-sm font-semibold">
              {c.result}
            </h3>

            {result.image ? (
              <img
                src={result.image.src}
                width={result.image.width}
                height={result.image.height}
                alt={c.print}
                className="h-auto max-w-full rounded-md border border-border"
              />
            ) : (
              <p className="text-muted-foreground">{c.noPrint}</p>
            )}

            <p className="flex items-start gap-2">
              <ToneIcon tone={result.how === 'nothing' ? 'warn' : 'ok'} className="mt-0.5" />
              <span>{c.how[result.how]}</span>
            </p>
            {result.reader === 'ok' ? null : <p className="text-sm text-muted-foreground">{c.readerProblem[result.reader]}</p>}

            <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[auto_minmax(0,1fr)]">
              {result.from ? (
                <>
                  <dt className="text-sm text-muted-foreground">{c.from}</dt>
                  <dd className="font-medium">{result.from}</dd>
                </>
              ) : null}
              {result.text ? (
                <>
                  <dt className="text-sm text-muted-foreground">{c.text}</dt>
                  <dd className="whitespace-pre-line">{result.text}</dd>
                </>
              ) : null}
              {result.window ? (
                <>
                  <dt className="text-sm text-muted-foreground">{c.window}</dt>
                  <dd className="[overflow-wrap:anywhere]">
                    {[result.window.title, result.window.process].filter(Boolean).join(' · ')}
                  </dd>
                </>
              ) : null}
            </dl>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Button size="sm" icon={<FolderOpen aria-hidden className="size-4" />} onClick={openCaptureFolder}>
                {c.openFolder}
              </Button>
              <span className="text-caption text-muted-foreground">{c.took(result.ms)}</span>
            </div>
            <p className="text-caption text-muted-foreground">{c.sendHint}</p>
          </section>
        ) : null}
      </div>
    </Panel>
  );
}

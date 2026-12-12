import { ArrowRight, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { compareVersions } from '@shared/domain/help/whats-new';
import { RELEASE_NOTES } from '@shared/presentation/textos-whats-new';
import type { NewsItem } from '@shared/presentation/textos-whats-new';
import { Button, Modal, closeDialogThen } from '@/components/kit';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { markNewsSeen, unseen } from '@/lib/whats-new';
import { t } from '@/textos';

/**
 * "Novidades desta versão": o que mudou desde a última vez, versão por versão,
 * com o botão de onde ver cada coisa. Fechar (ou ir ver) conta como visto.
 */

const w = t.whatsNew;

export function WhatsNewDialog({ all = false }: { all?: boolean }): ReactNode {
  const { close, open } = useApp();
  // Decide uma vez, ao abrir: marcar como visto não pode esvaziar a janela aberta.
  const [versions] = useState(() => (all ? [...RELEASE_NOTES].sort((a, b) => compareVersions(b.version, a.version)) : unseen()));

  function done(): void {
    markNewsSeen();
    close();
  }

  function go(item: NewsItem, element: Element | null): void {
    markNewsSeen();
    const to = item.go?.to;
    if (!to) return;
    closeDialogThen(element, () => (to === 'glossary' ? open({ kind: 'glossary' }) : navigate(to)));
  }

  return (
    <Modal
      title={w.title}
      onClose={done}
      width="lg"
      footer={
        <Button variant="primary" onClick={(event) => closeDialogThen(event.currentTarget, markNewsSeen)} data-autofocus>
          {w.ok}
        </Button>
      }
    >
      {versions.length === 0 ? (
        <p className="text-muted-foreground">{w.none}</p>
      ) : (
        <div className="flex flex-col gap-5">
          {all ? null : <p className="text-muted-foreground">{w.intro}</p>}
          {versions.map((version) => (
            <section key={version.version} aria-labelledby={`news-${version.version}`} className="flex flex-col gap-2">
              <h3 id={`news-${version.version}`} className="flex items-center gap-2 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                <Sparkles aria-hidden className="size-3.5 text-kind-release" />
                {w.version(version.version)}
              </h3>
              <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
                {version.items.map((item) => (
                  <li key={item.title} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="min-w-0">
                      <p className="font-medium">{item.title}</p>
                      <p className="text-sm text-muted-foreground">{item.text}</p>
                    </div>
                    {item.go ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="-ml-2.5 shrink-0 sm:ml-0"
                        onClick={(event) => go(item, event.currentTarget)}
                      >
                        {item.go.label}
                        <ArrowRight aria-hidden className="size-3.5" />
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}

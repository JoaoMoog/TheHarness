import { AudioLines, MessagesSquare, NotebookPen, StickyNote, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, FormEvent, KeyboardEvent, ReactNode, RefObject } from 'react';
import type { InboxSource } from '@shared/domain';
import { parsePastedRequest } from '@shared/rules/request';
import { Button, Field, TextArea, closeDialogThen, cx, intentOf, submitWith } from '@/components/kit';
import { PickButton } from '@/components/pick';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Anotar um pedido: a única coisa que precisa ser sem esforço, porque acontece
 * no meio de outra coisa. Só o texto: colar uma mensagem copiada de um chat diz
 * quem pediu, e a IA (ou a pessoa, na tarefa) preenche o resto. "Virar tarefa"
 * cria a tarefa na hora.
 *
 * O mesmo formulário aparece de dois jeitos: uma caixa discreta no topo de uma
 * tela (`QuickCapture`) e a janela "Anotar pedido" (`CaptureFields`).
 */

export const SOURCE_ICON: Record<InboxSource, LucideIcon> = {
  teams: MessagesSquare,
  meeting: Users,
  other: StickyNote,
  conversation: AudioLines,
};

/** O que o botão "Virar tarefa" quer dizer quando envia o formulário. */
const THEN_CONVERT = 'convert';

interface Capture {
  text: string;
  /** De quem é a mensagem reconhecida no que foi colado, se houver. */
  recognized: string | undefined;
  field: RefObject<HTMLTextAreaElement>;
  setText: (text: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

function useCapture(pasted?: string): Capture {
  const { api, systemId, notify, setPicked } = useApp();
  const start = useMemo(() => (pasted ? parsePastedRequest(pasted) : undefined), [pasted]);

  const [text, setText] = useState(start?.text ?? '');
  // Quem pediu e de onde veio só se sabe por uma mensagem colada; ninguém precisa digitar isso.
  const [from, setFrom] = useState(start?.from ?? '');
  const [source, setSource] = useState<InboxSource>(start?.source ?? 'other');
  const [recognized, setRecognized] = useState(start?.from);

  const field = useRef<HTMLTextAreaElement>(null);
  const saving = useRef(false);

  // O texto que chegou com a janela está lá para ser completado, e não trocado.
  useEffect(() => {
    const element = field.current;
    if (element && start) element.setSelectionRange(element.value.length, element.value.length);
  }, [start]);

  /** Enter guarda, como num chat; Shift+Enter começa uma linha nova. */
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    // Enquanto um método de entrada ainda está compondo uma palavra, o Enter é dele.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.currentTarget.form?.requestSubmit();
  }

  /** Uma mensagem copiada de um chat é arrumada; qualquer outra coisa é colada como sempre. */
  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>): void {
    const target = event.currentTarget;
    const replacesEverything = target.selectionStart === 0 && target.selectionEnd === target.value.length;
    if (!replacesEverything) return;
    const parsed = parsePastedRequest(event.clipboardData.getData('text/plain'));
    if (!parsed.from) return;

    event.preventDefault();
    setText(parsed.text);
    setFrom(parsed.from);
    setSource(parsed.source ?? 'other');
    setRecognized(parsed.from);
  }

  function clear(): void {
    setText('');
    setFrom('');
    setSource('other');
    setRecognized(undefined);
  }

  async function save(form: HTMLFormElement, thenConvert: boolean): Promise<void> {
    const request = text.trim();
    if (!request) {
      field.current?.focus();
      return;
    }
    if (saving.current) return;
    saving.current = true;
    try {
      // O sistema escolhido no topo do app, se houver um: a IA ou a pessoa pode mudá-lo na tarefa.
      const item = await api.addInboxItem({ text: request, from: from.trim() || undefined, source, systemId: systemId ?? undefined });
      clear();
      if (thenConvert) {
        // A tarefa é criada na hora; o aviso a acompanha e oferece abri-la.
        closeDialogThen(form, () => {
          setPicked(item.id);
          void api.makeTask(item.id);
        });
        return;
      }
      // Com o Automático ligado, o aviso acompanha o pedido enquanto ele vira tarefa; senão, diz que ele foi guardado.
      if (api.getSnapshot().settings.automatic) setPicked(item.id);
      else notify(t.capture.saved);
      // Na própria janela, o formulário some; numa tela, ele fica, pronto para o próximo.
      closeDialogThen(form, () => field.current?.focus());
    } finally {
      saving.current = false;
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void save(event.currentTarget, intentOf(event) === THEN_CONVERT);
  }

  return {
    text,
    recognized,
    field,
    // Quando o texto some, some também o motivo para dizer de quem ele era.
    setText: (value) => {
      setText(value);
      if (!value) {
        setRecognized(undefined);
        setFrom('');
        setSource('other');
      }
    },
    onKeyDown,
    onPaste,
    onSubmit,
  };
}

function RecognizedNote({ capture, className }: { capture: Capture; className?: string }): ReactNode {
  // Sempre na página, para o anúncio ser ouvido quando as palavras chegarem.
  return (
    <p aria-live="polite" className={cx('text-caption text-muted-foreground', className)}>
      {capture.recognized ? t.capture.recognized(capture.recognized) : null}
    </p>
  );
}

/** A caixa discreta no topo de uma tela: digite ou cole, aperte Enter e siga em frente. */
export function QuickCapture(): ReactNode {
  const capture = useCapture();
  const formId = useId();
  const textId = useId();

  return (
    <form
      id={formId}
      onSubmit={capture.onSubmit}
      className={cx(
        'rounded-lg border border-border bg-card shadow-xs',
        'has-[textarea:focus-visible]:border-primary has-[textarea:focus-visible]:outline-2',
        'has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-primary',
      )}
    >
      <div className="flex items-center justify-between gap-3 px-4 pt-3.5">
        <label htmlFor={textId} className="inline-flex items-center gap-2 text-sm font-semibold">
          <NotebookPen aria-hidden className="size-4 text-primary" />
          {t.capture.title}
        </label>
        <span className="flex items-center gap-3">
          <span className="text-caption text-muted-foreground max-lg:hidden">{t.capture.keys}</span>
          <PickButton compact className="lg:hidden" />
        </span>
      </div>

      <textarea
        id={textId}
        ref={capture.field}
        required
        rows={2}
        placeholder={t.capture.textPlaceholder}
        value={capture.text}
        onChange={(event) => capture.setText(event.target.value)}
        onKeyDown={capture.onKeyDown}
        onPaste={capture.onPaste}
        // Cresce com o texto onde o navegador consegue; nos outros, fica com duas linhas e rola.
        className={cx(
          'block w-full resize-none bg-transparent px-4 pt-2 pb-2.5 text-[1.0625rem] leading-normal',
          'field-sizing-content max-h-[calc(10lh+1.125rem)] min-h-[calc(2lh+1.125rem)]',
          'placeholder:text-muted-foreground focus-visible:outline-none',
        )}
      />

      <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2.5">
        <RecognizedNote capture={capture} className="min-w-0 flex-1 px-1" />
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => submitWith(formId, THEN_CONVERT)}>
            {t.capture.saveAndConvert}
          </Button>
          <Button size="sm" variant="primary" type="submit">
            {t.capture.save}
          </Button>
        </span>
      </div>
    </form>
  );
}

/** O mesmo formulário com espaço para respirar, para a janela "Anotar pedido". */
export function CaptureFields({ formId, pasted }: { formId: string; pasted?: string }): ReactNode {
  const { snapshot } = useApp();
  const capture = useCapture(pasted);
  const textId = useId();

  return (
    <form id={formId} onSubmit={capture.onSubmit} className="flex flex-col gap-4">
      <Field label={t.capture.text} htmlFor={textId}>
        <TextArea
          id={textId}
          ref={capture.field}
          data-autofocus
          required
          grow
          placeholder={t.capture.textPlaceholder}
          value={capture.text}
          onChange={(event) => capture.setText(event.target.value)}
          onKeyDown={capture.onKeyDown}
          onPaste={capture.onPaste}
          className="min-h-[calc(4lh+1rem+2px)] text-[1.0625rem]"
        />
        <RecognizedNote capture={capture} />
      </Field>

      <p className="text-caption text-muted-foreground">
        {t.capture.keys}. {t.capture.hint(snapshot.settings.captureShortcut)}
      </p>
    </form>
  );
}

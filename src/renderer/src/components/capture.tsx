import { AudioLines, Mail, MessagesSquare, StickyNote, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent, FormEvent, KeyboardEvent, ReactNode, RefObject } from 'react';
import type { InboxSource } from '@shared/domain/model';
import { parsePastedRequest } from '@shared/domain/tasks/request';
import { cardRequired } from '@shared/domain/tasks/card-required';
import { Button, Field, TextArea, closeDialogThen, cx, intentOf, submitWith } from '@/components/kit';
import { useApp } from '@/lib/app';
import { VoiceInput } from '@/components/voice-input';
import { AttachButton, AttachmentsEditor, useAttachments } from '@/components/attachments';
import type { Attachments } from '@/components/attachments';
import { t } from '@/textos';

/**
 * Anotar um pedido: a única coisa que precisa ser sem esforço, porque acontece
 * no meio de outra coisa. Só o texto: colar uma mensagem copiada de um chat diz
 * quem pediu, e a IA (ou a pessoa, na tarefa) preenche o resto. "Virar tarefa"
 * cria a tarefa na hora.
 *
 * O mesmo formulário aparece de dois jeitos: uma caixa discreta na
 * Sala (a caixa de "Minhas tarefas") e a janela "Novo pedido ou card" (`CaptureFields`).
 */

export const SOURCE_ICON: Record<InboxSource, LucideIcon> = {
  teams: MessagesSquare,
  email: Mail,
  meeting: Users,
  other: StickyNote,
  conversation: AudioLines,
};

/** O que o botão "Virar tarefa" quer dizer quando envia o formulário. */
const THEN_CONVERT = 'convert';
/** "Criar card no Azure": o texto vira o rascunho do card (ou dos cards), para conferir antes de criar. */
export const AS_CARD = 'card';

export interface Capture {
  text: string;
  /** De quem é a mensagem reconhecida no que foi colado, se houver. */
  recognized: string | undefined;
  field: RefObject<HTMLTextAreaElement | null>;
  setText: (text: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  /** Os anexos (17/12): vão com o pedido, ou para o rascunho do card. */
  attachments: Attachments;
  onDrop: (event: DragEvent<HTMLElement>) => void;
}

export function useCapture(pasted?: string): Capture {
  const { api, systemId, notify, setPicked, open } = useApp();
  const start = useMemo(() => (pasted ? parsePastedRequest(pasted) : undefined), [pasted]);

  const [text, setText] = useState(start?.text ?? '');
  // Quem pediu e de onde veio só se sabe por uma mensagem colada; ninguém precisa digitar isso.
  const [from, setFrom] = useState(start?.from ?? '');
  const [source, setSource] = useState<InboxSource>(start?.source ?? 'other');
  const [recognized, setRecognized] = useState(start?.from);

  const field = useRef<HTMLTextAreaElement>(null);
  const saving = useRef(false);
  const attachments = useAttachments();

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
    // Um print ou arquivo colado vira anexo; o texto que vier junto é colado como sempre.
    const files = Array.from(event.clipboardData.files);
    if (files.length > 0) {
      attachments.add(files);
      if (!event.clipboardData.getData('text/plain')) {
        event.preventDefault();
        return;
      }
    }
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
    attachments.clear();
  }

  /** Arquivos arrastados para o formulário viram anexos. */
  function onDrop(event: DragEvent<HTMLElement>): void {
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    attachments.add(event.dataTransfer.files);
  }

  async function save(form: HTMLFormElement, thenConvert: boolean): Promise<void> {
    const request = text.trim();
    if (!request) {
      field.current?.focus();
      return;
    }
    // Enquanto um anexo é guardado, espera: o pedido não sai sem ele.
    if (saving.current || attachments.saving > 0) return;
    saving.current = true;
    try {
      // O sistema escolhido no topo do app, se houver um: a IA ou a pessoa pode mudá-lo na tarefa.
      const { images, files } = attachments;
      const item = await api.addInboxItem({
        text: request,
        from: from.trim() || undefined,
        source,
        systemId: systemId ?? undefined,
        ...(images.length > 0 ? { images } : {}),
        ...(files.length > 0 ? { files } : {}),
      });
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
    const intent = intentOf(event);
    // Com o Azure ligado, uma tarefa nasce como card: "Virar tarefa" leva ao rascunho do card, nunca a uma tarefa só daqui.
    if (intent === AS_CARD || (intent === THEN_CONVERT && cardRequired(api.getSnapshot()))) {
      const said = text.trim();
      if (!said) {
        field.current?.focus();
        return;
      }
      // Nada é guardado ainda: o modal muda para o rascunho do card, e só o "Criar" de lá manda para o Azure.
      if (attachments.saving > 0) return;
      const { images, files } = attachments;
      open({ kind: 'spoken-card', text: said, ...(images.length > 0 ? { images } : {}), ...(files.length > 0 ? { files } : {}) });
      return;
    }
    void save(event.currentTarget, intent === THEN_CONVERT);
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
    attachments,
    onDrop,
  };
}

export function RecognizedNote({ capture, className }: { capture: Capture; className?: string }): ReactNode {
  // Sempre na página, para o anúncio ser ouvido quando as palavras chegarem.
  return (
    <p aria-live="polite" className={cx('text-caption text-muted-foreground', className)}>
      {capture.recognized ? t.capture.recognized(capture.recognized) : null}
    </p>
  );
}

/** "Virar tarefa": guarda o pedido do formulário e já o transforma em tarefa. */
export function ConvertButton({ formId, size = 'sm', variant }: { formId: string; size?: 'sm'; variant?: 'ghost' }): ReactNode {
  const { features } = useApp();
  return (
    <Button size={size} variant={variant} onClick={() => submitWith(formId, THEN_CONVERT)}>
      {features.cardsCreate ? t.cardRequired.makeCard : t.capture.saveAndConvert}
    </Button>
  );
}

/** O mesmo formulário com espaço para respirar, para o modal "Novo pedido ou card", com o microfone ao lado do texto. */
export function CaptureFields({ formId, pasted, listen = false, onListening }: { formId: string; pasted?: string; listen?: boolean; onListening?: (working: boolean) => void }): ReactNode {
  const { snapshot } = useApp();
  const capture = useCapture(pasted);
  const textId = useId();
  const [dragging, setDragging] = useState(false);

  return (
    <form
      id={formId}
      onSubmit={capture.onSubmit}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        setDragging(false);
        capture.onDrop(event);
      }}
      className={cx('flex flex-col gap-4 rounded-md transition-shadow', dragging && 'ring-2 ring-primary ring-offset-4 ring-offset-background')}
    >
      <Field label={t.capture.text} htmlFor={textId}>
        {/* O microfone (só o botão) fica ao lado do texto; o que ele ouve entra no texto, como se tivesse sido digitado. */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1">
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
          <div className="flex flex-col gap-2">
            <VoiceInput
              compact
              label={t.spoken.talk}
              autoStart={listen}
              onWorking={onListening}
              onHeard={({ text }) => capture.setText(capture.text.trim() ? `${capture.text.trim()} ${text}` : text)}
            />
            <AttachButton onFiles={(files) => capture.attachments.add(files)} />
          </div>
        </div>
        <AttachmentsEditor attachments={capture.attachments} />
        <RecognizedNote capture={capture} />
      </Field>

      <p className="text-caption text-muted-foreground">
        {t.capture.keys}. {t.attachments.hint}. {t.capture.hint(snapshot.settings.captureShortcut)}
      </p>
    </form>
  );
}

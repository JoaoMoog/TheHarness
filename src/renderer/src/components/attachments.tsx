import { File, FileArchive, FileImage, FileSpreadsheet, FileText, FileType, FileVideo, Link2, LoaderCircle, Paperclip, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { AttachedFile, CapturedImage } from '@shared/domain/model';
import { FILES_MAX, FILE_BYTES_MAX, acceptedFile, fileKindOf, sizeLabel } from '@shared/domain/tasks/attachments';
import type { Attachment, FileKind } from '@shared/domain/tasks/attachments';
import { cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Anexos nos pedidos (17/12): o clipe do "Anotar pedido", colar e arrastar, e
 * a fileira de anexos (ícone + nome) que aparece no pedido, na tarefa e no
 * modal do card. Prints continuam prints; o resto vai para o card no "Criar".
 */

const KIND_ICON: Record<FileKind, LucideIcon> = {
  image: FileImage,
  pdf: FileType,
  sheet: FileSpreadsheet,
  doc: FileText,
  text: FileText,
  archive: FileArchive,
  video: FileVideo,
  other: File,
};

/** O que o seletor do sistema mostra: só o que o Maestro guarda. */
const ACCEPT = '.png,.jpg,.jpeg,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.log,.md,.json,.xml,.sql,.yaml,.yml,.har,.eml,.msg,.zip,.mp4,.mov';

/** Quantos prints um pedido leva (os outros viram anexo comum). */
const IMAGES_MAX = 3;

async function base64Of(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

export interface Attachments {
  list: Attachment[];
  saving: number;
  add: (files: FileList | readonly globalThis.File[]) => void;
  remove: (index: number) => void;
  clear: () => void;
  images: CapturedImage[];
  files: AttachedFile[];
}

/** Os anexos de um formulário: cada arquivo é guardado na hora (pelo app), e o formulário só leva a referência. */
export function useAttachments(): Attachments {
  const { api, notify } = useApp();
  const [list, setList] = useState<Attachment[]>([]);
  const [saving, setSaving] = useState(0);
  const count = useRef(0);

  function add(chosen: FileList | readonly globalThis.File[]): void {
    for (const file of Array.from(chosen)) {
      const name = file.name || `print-${Date.now()}.png`;
      if (!acceptedFile(name) || file.size > FILE_BYTES_MAX) {
        notify(t.attachments.refused(name));
        continue;
      }
      if (count.current >= FILES_MAX + IMAGES_MAX) {
        notify(t.attachments.tooMany(FILES_MAX));
        break;
      }
      count.current += 1;
      setSaving((value) => value + 1);
      void (async () => {
        try {
          const saved = await api.saveAttachment({ name, type: file.type, data: await base64Of(file) });
          if (!saved) {
            count.current -= 1;
            notify(t.attachments.refused(name));
            return;
          }
          setList((current) => {
            const images = current.filter((each) => each.kind === 'image').length;
            if (saved.image && images < IMAGES_MAX) return [...current, { kind: 'image', image: saved.image, name, size: file.size }];
            if (saved.file) return [...current, { kind: 'file', file: saved.file }];
            // Um print a mais que os 3 que a IA lê: vai como anexo comum, com o mesmo arquivo.
            if (saved.image) return [...current, { kind: 'file', file: { src: saved.image.src, name, type: file.type, size: file.size } }];
            return current;
          });
        } finally {
          setSaving((value) => value - 1);
        }
      })();
    }
  }

  return {
    list,
    saving,
    add,
    remove: (index) => {
      count.current -= 1;
      setList((current) => current.filter((_, at) => at !== index));
    },
    clear: () => {
      count.current = 0;
      setList([]);
    },
    images: list.flatMap((each) => (each.kind === 'image' ? [each.image] : [])),
    files: list.flatMap((each) => (each.kind === 'file' ? [each.file] : [])),
  };
}

/** O clipe: abre o seletor de arquivos do sistema. */
export function AttachButton({ onFiles, disabled }: { onFiles: (files: FileList) => void; disabled?: boolean }): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        aria-label={t.attachments.attach}
        title={t.attachments.attach}
        onClick={() => input.current?.click()}
        className="grid size-9 shrink-0 place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
        data-testid="attach-button"
      >
        <Paperclip aria-hidden className="size-4" />
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        hidden
        data-testid="attach-input"
        onChange={(event) => {
          if (event.target.files?.length) onFiles(event.target.files);
          event.target.value = '';
        }}
      />
    </>
  );
}

type Chip = { key: string; name: string; size: number; kind: FileKind; thumb?: string; url?: string };

function chipsOf(images: readonly CapturedImage[], files: readonly AttachedFile[], names?: readonly string[]): Chip[] {
  return [
    ...images.map((image, index): Chip => ({ key: image.src, name: names?.[index] ?? `print-${index + 1}`, size: 0, kind: 'image', thumb: image.src })),
    ...files.map((file, index): Chip => ({ key: file.src ?? file.url ?? `${file.name}-${index}`, name: file.name, size: file.size, kind: fileKindOf(file.name), ...(!file.src && file.url ? { url: file.url } : {}) })),
  ];
}

/**
 * A fileira de anexos: ícone, nome e tamanho, um por pílula. Com `onRemove`, cada um tem o "x". Um anexo que
 * só tem link (do Teams, sem permissão para baixar) mostra o ícone de link e abre onde está.
 */
export function AttachmentChips({
  images = [],
  files = [],
  names,
  onRemove,
  saving = 0,
  className,
}: {
  images?: readonly CapturedImage[];
  files?: readonly AttachedFile[];
  /** Os nomes dos prints, quando se sabem (os que a pessoa escolheu). */
  names?: readonly string[];
  onRemove?: (index: number) => void;
  saving?: number;
  className?: string;
}): ReactNode {
  const chips = chipsOf(images, files, names);
  if (chips.length === 0 && saving === 0) return null;
  return (
    <ul aria-label={t.attachments.list} className={cx('flex flex-wrap gap-1.5', className)} data-testid="attachments">
      {chips.map((chip, index) => {
        const Icon = chip.url ? Link2 : KIND_ICON[chip.kind];
        const label = (
          <>
            {chip.thumb ? <img src={chip.thumb} alt="" className="size-5 shrink-0 rounded-sm object-cover" /> : <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
            <span className="min-w-0 truncate">{chip.name}</span>
            {chip.size ? <span className="shrink-0 text-muted-foreground">{sizeLabel(chip.size)}</span> : null}
          </>
        );
        return (
          <li key={chip.key} className="inline-flex h-8 max-w-64 items-center gap-1.5 rounded-full border border-border bg-muted/50 pr-1 pl-2.5 text-caption">
            {chip.url ? (
              <a href={chip.url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1.5 hover:underline" title={t.attachments.linkOnly} aria-label={t.attachments.open(chip.name)}>
                {label}
              </a>
            ) : (
              <span className="inline-flex min-w-0 items-center gap-1.5 pr-1.5" title={chip.name}>
                {label}
              </span>
            )}
            {onRemove ? (
              <button
                type="button"
                aria-label={t.attachments.remove(chip.name)}
                onClick={() => onRemove(index)}
                className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <X aria-hidden className="size-3.5" />
              </button>
            ) : null}
          </li>
        );
      })}
      {saving > 0 ? (
        <li className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-border px-2.5 text-caption text-muted-foreground" aria-live="polite">
          <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
          {t.attachments.saving}
        </li>
      ) : null}
    </ul>
  );
}

/** A fileira de um formulário: na ordem em que a pessoa anexou, cada um com o "x". */
export function AttachmentsEditor({ attachments, className }: { attachments: Attachments; className?: string }): ReactNode {
  // Os prints vêm antes na fileira: o índice de cada pílula é traduzido para a posição na lista.
  const order = [...attachments.list.map((each, index) => ({ each, index })).filter(({ each }) => each.kind === 'image'), ...attachments.list.map((each, index) => ({ each, index })).filter(({ each }) => each.kind === 'file')];
  return (
    <AttachmentChips
      images={attachments.images}
      files={attachments.files}
      names={attachments.list.flatMap((each) => (each.kind === 'image' ? [each.name] : []))}
      saving={attachments.saving}
      onRemove={(at) => {
        const found = order[at];
        if (found) attachments.remove(found.index);
      }}
      className={className}
    />
  );
}

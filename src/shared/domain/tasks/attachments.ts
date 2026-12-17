import type { AttachedFile, CapturedImage } from './model';

/**
 * Os anexos de um pedido (17/12): o que a pessoa anexa ao anotar e o que vem
 * numa mensagem do Teams. Prints continuam como `images` (a IA os lê); o resto
 * vira `files` e vai anexado ao card no "Criar".
 */

/** O maior anexo guardado: o Azure DevOps aceita bem mais, mas um pedido não precisa. */
export const FILE_BYTES_MAX = 20_000_000;
/** Quantos anexos (sem contar os prints) um pedido leva. */
export const FILES_MAX = 10;

/** As extensões que o app guarda, com o tipo de cada uma. Nada que se execute. */
export const FILE_TYPES: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv',
  txt: 'text/plain',
  log: 'text/plain',
  md: 'text/markdown',
  json: 'application/json',
  xml: 'application/xml',
  sql: 'text/plain',
  yaml: 'text/plain',
  yml: 'text/plain',
  har: 'application/json',
  eml: 'message/rfc822',
  msg: 'application/vnd.ms-outlook',
  zip: 'application/zip',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

/** A extensão do nome, em minúsculas ("" quando não tem). */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** O app guarda este arquivo? Só pela extensão, que é o que o disco mostra. */
export const acceptedFile = (name: string): boolean => extensionOf(name) in FILE_TYPES;

/** O tipo pelo nome, quando quem mandou não disse. */
export const typeOfFile = (name: string, given?: string): string => (given && given !== 'application/octet-stream' ? given : (FILE_TYPES[extensionOf(name)] ?? 'application/octet-stream'));

/** Um nome que serve de nome de anexo no card: sem pasta, sem caracteres que o Windows recusa, curto. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const clean = base.replace(/[<>:"|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'anexo';
  if (clean.length <= 120) return clean;
  const extension = extensionOf(clean);
  return extension ? `${clean.slice(0, 115 - extension.length)}….${extension}` : clean.slice(0, 120);
}

/** O que o ícone do anexo mostra. */
export type FileKind = 'image' | 'pdf' | 'sheet' | 'doc' | 'text' | 'archive' | 'video' | 'other';

export function fileKindOf(name: string): FileKind {
  const extension = extensionOf(name);
  if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(extension)) return 'image';
  if (extension === 'pdf') return 'pdf';
  if (['xls', 'xlsx', 'csv'].includes(extension)) return 'sheet';
  if (['doc', 'docx', 'ppt', 'pptx', 'eml', 'msg'].includes(extension)) return 'doc';
  if (['txt', 'log', 'md', 'json', 'xml', 'sql', 'yaml', 'yml', 'har'].includes(extension)) return 'text';
  if (extension === 'zip') return 'archive';
  if (['mp4', 'mov'].includes(extension)) return 'video';
  return 'other';
}

/** "1,2 MB", "340 KB": só para a pessoa ter uma ideia. */
export function sizeLabel(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1).replace('.', ',')} MB`;
}

/** Os anexos lidos de volta do disco (ou de um rascunho guardado): só o que tem forma de anexo. */
export function readFiles(value: unknown): AttachedFile[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const kept = value.flatMap((raw): AttachedFile[] => {
    if (typeof raw !== 'object' || raw === null) return [];
    const entry = raw as Record<string, unknown>;
    const name = typeof entry['name'] === 'string' ? cleanFileName(entry['name']) : '';
    const src = typeof entry['src'] === 'string' && entry['src'].length <= 300 ? entry['src'] : undefined;
    const url = typeof entry['url'] === 'string' && /^https:\/\//.test(entry['url']) && entry['url'].length <= 2000 ? entry['url'] : undefined;
    if (!name || (!src && !url)) return [];
    const size = Number(entry['size']);
    return [{ name, type: typeof entry['type'] === 'string' ? entry['type'].slice(0, 200) : typeOfFile(name), size: Number.isFinite(size) && size > 0 ? Math.round(size) : 0, ...(src ? { src } : {}), ...(url ? { url } : {}) }];
  });
  return kept.length > 0 ? kept.slice(0, FILES_MAX) : undefined;
}

/** Um anexo que a pessoa escolheu: print (a IA lê) ou arquivo (vai para o card). */
export type Attachment = { kind: 'image'; image: CapturedImage; name: string; size: number } | { kind: 'file'; file: AttachedFile };

/** Separa o que a pessoa anexou em prints e arquivos, como o pedido os guarda. */
export function splitAttachments(attachments: readonly Attachment[]): { images: CapturedImage[]; files: AttachedFile[] } {
  return {
    images: attachments.flatMap((each) => (each.kind === 'image' ? [each.image] : [])),
    files: attachments.flatMap((each) => (each.kind === 'file' ? [each.file] : [])),
  };
}

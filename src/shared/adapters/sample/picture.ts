import type { CapturedImage } from '../../domain/model';

/**
 * Um desenho que faz as vezes do pedaço de tela de onde uma mensagem foi pega:
 * quem escreveu, quando, e as primeiras linhas. O app de verdade guarda um print
 * de verdade.
 */
export function messagePicture(name: string, time: string, lines: string[]): CapturedImage {
  const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const initialsOf = name
    .split(' ')
    .map((word) => word.charAt(0))
    .slice(0, 2)
    .join('');
  const width = 560;
  const height = 64 + lines.length * 22;
  const text = lines
    .map((line, index) => `<text x="64" y="${58 + index * 22}" font-size="15" fill="#242424">${escape(line)}</text>`)
    .join('');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Segoe UI, system-ui, sans-serif">` +
    `<rect width="${width}" height="${height}" fill="#f5f5f5"/>` +
    `<rect x="52" y="12" width="${width - 68}" height="${height - 24}" rx="6" fill="#ffffff"/>` +
    `<circle cx="28" cy="32" r="16" fill="#c7d1f5"/>` +
    `<text x="28" y="37" font-size="12" font-weight="600" text-anchor="middle" fill="#23439e">${escape(initialsOf)}</text>` +
    `<text x="64" y="34" font-size="13" font-weight="600" fill="#242424">${escape(name)}</text>` +
    `<text x="${72 + name.length * 7.4}" y="34" font-size="12" fill="#616161">${escape(time)}</text>` +
    text +
    `</svg>`;
  return { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width, height };
}

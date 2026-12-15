import { deflateSync } from 'node:zlib';

/**
 * Os desenhos pequenos da barra de tarefas (0.49.0): a bolinha de estado no
 * canto do ícone e os três ícones dos botões da miniatura (Aprovar, Check-in,
 * Foco). Desenhados aqui, por conta, em vez de arquivos de imagem: são formas
 * simples, ficam nítidos em qualquer escala e não precisam do instalador.
 *
 * Sem Electron: o resultado é um PNG em memória, que `nativeImage` lê.
 */

export type Rgb = readonly [number, number, number];

/** As cores da bolinha: as mesmas do app (success, warning, destructive). */
export const TONE_RGB = {
  calm: [34, 197, 94],
  warn: [245, 158, 11],
  bad: [239, 68, 68],
} as const satisfies Record<string, Rgb>;

/** Uma forma: a distância (em pixels, negativa por dentro) de um ponto até a borda dela. */
type Shape = (x: number, y: number) => number;

const circle = (cx: number, cy: number, r: number): Shape => (x, y) => Math.hypot(x - cx, y - cy) - r;

/** Um traço reto de (ax, ay) a (bx, by), com a ponta redonda. */
const segment = (ax: number, ay: number, bx: number, by: number, width: number): Shape => (x, y) => {
  const px = x - ax;
  const py = y - ay;
  const dx = bx - ax;
  const dy = by - ay;
  const along = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - dx * along, py - dy * along) - width / 2;
};

const ring = (cx: number, cy: number, r: number, width: number): Shape => (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) - width / 2;

const roundRect = (x0: number, y0: number, x1: number, y1: number, r: number): Shape => (x, y) => {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const qx = Math.abs(x - cx) - (x1 - x0) / 2 + r;
  const qy = Math.abs(y - cy) - (y1 - y0) / 2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};

const union = (...shapes: Shape[]): Shape => (x, y) => Math.min(...shapes.map((shape) => shape(x, y)));
const minus = (a: Shape, b: Shape): Shape => (x, y) => Math.max(a(x, y), -b(x, y));

/** Pinta uma forma num quadrado de `size` pixels, com a borda suave. RGBA, linha por linha. */
function paint(size: number, layers: ReadonlyArray<{ shape: Shape; rgb: Rgb }>): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // O centro do pixel, numa grade de 0 a 1 (as formas são desenhadas nessa escala).
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const at = (y * size + x) * 4;
      for (const { shape, rgb } of layers) {
        const coverage = Math.max(0, Math.min(1, 0.5 - shape(u, v) * size));
        if (coverage === 0) continue;
        const under = pixels[at + 3]! / 255;
        const alpha = coverage + under * (1 - coverage);
        for (let channel = 0; channel < 3; channel++) {
          pixels[at + channel] = Math.round((rgb[channel]! * coverage + pixels[at + channel]! * under * (1 - coverage)) / alpha);
        }
        pixels[at + 3] = Math.round(alpha * 255);
      }
    }
  }
  return pixels;
}

/* ------------------------------------------------------------- PNG */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** Um PNG RGBA de 8 bits a partir dos pixels. */
export function encodePng(pixels: Uint8Array, size: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bits por canal
  header[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // sem filtro
    Buffer.from(pixels.buffer, pixels.byteOffset + y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]);
}

/* ------------------------------------------------------- os desenhos */

const WHITE: Rgb = [255, 255, 255];
const OUTLINE: Rgb = [24, 24, 27];

/** A bolinha de estado: a cor, com uma borda escura fina, para aparecer em qualquer fundo da barra. */
export function dotPng(rgb: Rgb, size = 32): Buffer {
  return encodePng(paint(size, [{ shape: circle(0.5, 0.5, 0.46), rgb: OUTLINE }, { shape: circle(0.5, 0.5, 0.36), rgb }]), size);
}

/** Aprovar: um visto. */
export function approveGlyph(size = 32): Buffer {
  return encodePng(paint(size, [{ shape: union(segment(0.18, 0.52, 0.4, 0.74, 0.13), segment(0.4, 0.74, 0.82, 0.28, 0.13)), rgb: WHITE }]), size);
}

/** Check-in: um balão de conversa. */
export function checkInGlyph(size = 32): Buffer {
  const bubble = union(roundRect(0.12, 0.16, 0.88, 0.68, 0.14), segment(0.3, 0.6, 0.24, 0.86, 0.12));
  const lines = union(segment(0.28, 0.36, 0.72, 0.36, 0.08), segment(0.28, 0.5, 0.56, 0.5, 0.08));
  return encodePng(paint(size, [{ shape: minus(bubble, lines), rgb: WHITE }]), size);
}

/** Foco: um alvo. */
export function focusGlyph(size = 32): Buffer {
  return encodePng(paint(size, [{ shape: union(ring(0.5, 0.5, 0.34, 0.1), circle(0.5, 0.5, 0.12)), rgb: WHITE }]), size);
}

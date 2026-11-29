// Desenha os arquivos de ícone do app a partir da marca usada na interface. Rode
// `npm run icons` depois de mudar a marca; os resultados entram no repositório.
//
// Um .ico guarda uma imagem por tamanho. Os tamanhos pequenos ficam como bitmaps
// simples e o maior como PNG: o formato que toda ferramenta do Windows entende.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28">
  <rect width="28" height="28" rx="7" fill="#195ab4"/>
  <path d="M7 19.5 L14 14 L21 8.5" stroke="#fff" stroke-width="2" stroke-linecap="round" fill="none"/>
  <circle cx="7" cy="19.5" r="2.6" fill="#fff"/>
  <circle cx="14" cy="14" r="2.6" fill="#fff"/>
  <circle cx="21" cy="8.5" r="2.6" fill="#195ab4" stroke="#fff" stroke-width="2"/>
</svg>`;

/** Uma entrada de bitmap: pixels de 32 bits, de baixo para cima, seguidos de uma máscara de transparência (vazia). */
function bitmapEntry(size, rgba) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // linhas de cor mais linhas da máscara
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = ((size - 1 - y) * size + x) * 4;
      const to = (y * size + x) * 4;
      pixels[to] = rgba[from + 2];
      pixels[to + 1] = rgba[from + 1];
      pixels[to + 2] = rgba[from];
      pixels[to + 3] = rgba[from + 3];
    }
  }
  const maskRow = Math.ceil(size / 32) * 4;
  return Buffer.concat([header, pixels, Buffer.alloc(maskRow * size)]);
}

function ico(pictures) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pictures.length, 4);
  let offset = 6 + 16 * pictures.length;
  const directory = pictures.map(({ size, data }) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });
  return Buffer.concat([header, ...directory, ...pictures.map((picture) => picture.data)]);
}

const browser = await chromium.launch();
const page = await browser.newPage();

/** A marca desenhada num tamanho: os pixels dela e a mesma imagem em PNG. */
async function draw(size) {
  const result = await page.evaluate(
    async ([svg, side]) => {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = side;
      canvas.height = side;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0, side, side);
      return {
        rgba: Array.from(context.getImageData(0, 0, side, side).data),
        png: canvas.toDataURL('image/png').split(',')[1],
      };
    },
    [MARK, size],
  );
  return { size, rgba: Uint8Array.from(result.rgba), png: Buffer.from(result.png, 'base64') };
}

const entry = (picture) => ({
  size: picture.size,
  data: picture.size >= 256 ? picture.png : bitmapEntry(picture.size, picture.rgba),
});

const drawn = new Map();
for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256, 512]) drawn.set(size, await draw(size));
await browser.close();

mkdirSync(at('../build'), { recursive: true });
mkdirSync(at('../resources/icons'), { recursive: true });
writeFileSync(at('../build/icon.ico'), ico([16, 24, 32, 48, 64, 128, 256].map((size) => entry(drawn.get(size)))));
writeFileSync(at('../build/icon.png'), drawn.get(512).png);
writeFileSync(at('../resources/icons/tray.ico'), ico([16, 20, 24, 32, 40, 48].map((size) => entry(drawn.get(size)))));
writeFileSync(at('../resources/icons/icon.png'), drawn.get(256).png);
console.log('icons: build/icon.ico, build/icon.png, resources/icons/tray.ico, resources/icons/icon.png');

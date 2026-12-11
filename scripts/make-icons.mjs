// Desenha os arquivos de ícone do app a partir da marca usada na interface. Rode
// `npm run icons` depois de mudar a marca; os resultados entram no repositório.
//
// Um .ico guarda uma imagem por tamanho. Os tamanhos pequenos ficam como bitmaps
// simples e o maior como PNG: o formato que toda ferramenta do Windows entende.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

/**
 * Um M de Maestro e a batuta: o M é o dev, a batuta amarela rege, e os pontos
 * em arco são o gesto que os agentes seguem. O ponto no meio do M é a tarefa
 * em andamento, como já era no ícone antigo. O fundo é preto; a borda clara fina
 * mantém o ícone visível sobre fundos escuros (barra de tarefas, tema escuro).
 */
const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="bg" x1="10" y1="2" x2="54" y2="62" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#3F3F46"/>
      <stop offset="0.5" stop-color="#18181B"/>
      <stop offset="1" stop-color="#050505"/>
    </linearGradient>
    <linearGradient id="shine" x1="0" y1="0" x2="0" y2="64" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.25"/>
      <stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="15" fill="url(#bg)"/>
  <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="14.25" fill="url(#shine)" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="1.5"/>
  <path d="M10 22 Q 32 6 54 16" fill="none" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="0.1 5.5"/>
  <path d="M14 50 V26 L31 42 L48 26 V50" fill="none" stroke="#FFFFFF" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M42 18 L55 10" stroke="#FFC857" stroke-width="3.6" stroke-linecap="round"/>
  <circle cx="31" cy="42" r="4.4" fill="#FFC857" stroke="#111113" stroke-width="2.2"/>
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
// O ícone da janela e da barra de tarefas, no app de computador.
writeFileSync(at('../resources/icons/icon.ico'), ico([16, 20, 24, 32, 40, 48, 64, 256].map((size) => entry(drawn.get(size)))));
console.log('icons: build/icon.ico, build/icon.png, resources/icons/tray.ico, resources/icons/icon.ico, resources/icons/icon.png');

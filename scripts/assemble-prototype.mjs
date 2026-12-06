// Transforma o build do protótipo (um script, uma folha de estilos) na página única
// que é publicada para revisão. Quem hospeda a página fornece o esqueleto do
// documento, então a saída é só o conteúdo da página: título, estilos, o ponto de
// montagem, scripts.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

const FONTS =
  'https://fonts.googleapis.com/css2?family=Inter:wght@400..700&family=Manrope:wght@500..800&family=JetBrains+Mono:wght@400..600&display=swap';

const css = readFileSync(at('../dist-prototype/prototype.css'), 'utf8');
const bundle = readFileSync(at('../dist-prototype/prototype.js'), 'utf8');

// A página não tem com o que carregar módulos: uma biblioteca que o bundler
// deixou como uma chamada a `require`, ou como uma global que não seja o React,
// quebraria a página só depois de publicada. Melhor parar aqui. O React vai junto no script.
const PAGE_GLOBALS = new Set();
const problems = [];
if (/(?<![\w$.])(?:__)?require\s*\(/.test(bundle)) problems.push('the script still asks for a module with require()');
const globals = /\}\)\(([\w$,\s]*)\);?\s*$/.exec(bundle);
if (!globals) problems.push('the script is not one self-contained function');
else {
  const unknown = globals[1].split(',').map((name) => name.trim()).filter((name) => name && !PAGE_GLOBALS.has(name));
  if (unknown.length > 0) problems.push(`the script expects globals the page does not load: ${unknown.join(', ')}`);
}
if (problems.length > 0) {
  console.error(`prototype: not assembled, ${problems.join('; ')}.`);
  console.error('Bundle the library into the prototype.');
  process.exit(1);
}

// Um script inline termina na primeira tag de fechamento que tiver, onde quer que ela esteja.
// E a página pode ser lida sem dizer que é UTF-8: as letras fora do ASCII viram escapes \uXXXX,
// que valem igual em textos, expressões regulares e nomes.
const js = bundle
  .replaceAll('</script', '<\\/script')
  .replace(/[^\x00-\x7f]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

const page = `<title>Mesa de Controle mharness</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="${FONTS}">
<style>
${css}
</style>
<div id="root"></div>
<script>
${js}
</script>
`;

const output = at('../dist-prototype/mesa-de-controle-harness.html');
writeFileSync(output, page);
const size = Math.round(Buffer.byteLength(page) / 1024);
console.log(`prototype: ${output} (${size} kB)`);
// Uma página deste tamanho ainda abre rápido; muito maior, em geral, é algo pesado que entrou sem querer.
if (size > 1200) console.warn(`prototype: ${size} kB is more than the usual 1200 kB (React included). Check what was added to the bundle.`);

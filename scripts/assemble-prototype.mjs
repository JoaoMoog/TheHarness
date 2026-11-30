// Transforma o build do protótipo (um script, uma folha de estilos) na página única
// que é publicada para revisão. Quem hospeda a página fornece o esqueleto do
// documento, então a saída é só o conteúdo da página: título, estilos, o ponto de
// montagem, scripts.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

// A página carrega o mesmo React usado no build do app.
const REACT_VERSION = JSON.parse(readFileSync(at('../package.json'), 'utf8')).devDependencies.react;
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs';
const FONTS =
  'https://fonts.googleapis.com/css2?family=Inter:wght@400..700&family=Manrope:wght@500..800&family=JetBrains+Mono:wght@400..600&display=swap';

const css = readFileSync(at('../dist-prototype/prototype.css'), 'utf8');
const bundle = readFileSync(at('../dist-prototype/prototype.js'), 'utf8');

// A página não tem com o que carregar módulos: uma biblioteca que o bundler
// deixou como uma chamada a `require`, ou como uma global que não seja o React,
// quebraria a página só depois de publicada. Melhor parar aqui.
const PAGE_GLOBALS = new Set(['React', 'ReactDOM']);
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
  console.error('Bundle the library into the prototype, or load it on the page like React.');
  process.exit(1);
}

// Um script inline termina na primeira tag de fechamento que tiver, onde quer que ela esteja.
const js = bundle.replaceAll('</script', '<\\/script');

const page = `<title>Mesa de Controle mharness</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="${FONTS}">
<style>
${css}
</style>
<div id="root"></div>
<script src="${CDN}/react/${REACT_VERSION}/umd/react.production.min.js"></script>
<script src="${CDN}/react-dom/${REACT_VERSION}/umd/react-dom.production.min.js"></script>
<script>
${js}
</script>
`;

const output = at('../dist-prototype/mesa-de-controle-harness.html');
writeFileSync(output, page);
const size = Math.round(Buffer.byteLength(page) / 1024);
console.log(`prototype: ${output} (${size} kB)`);
// Uma página deste tamanho ainda abre rápido; muito maior, em geral, é algo pesado que entrou sem querer.
if (size > 700) console.warn(`prototype: ${size} kB is more than the usual 700 kB. Check what was added to the bundle.`);

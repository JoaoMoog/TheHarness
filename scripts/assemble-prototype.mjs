// Turns the prototype build (one script, one stylesheet) into the single page
// that is published for review. The page host supplies the document skeleton,
// so the output is page content only: title, styles, the mount point, scripts.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

// The page loads the same React the app is built against.
const REACT_VERSION = JSON.parse(readFileSync(at('../package.json'), 'utf8')).devDependencies.react;
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs';
const FONTS =
  'https://fonts.googleapis.com/css2?family=Inter:wght@400..700&family=Manrope:wght@500..800&family=JetBrains+Mono:wght@400..600&display=swap';

const css = readFileSync(at('../dist-prototype/prototype.css'), 'utf8');
const bundle = readFileSync(at('../dist-prototype/prototype.js'), 'utf8');

// The page has nothing to load modules with: a library the bundler left as a
// `require` call, or as a global other than React, would break the page only
// once it is published. Stop here instead.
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

// An inline script ends at the first closing tag it contains, wherever it is.
const js = bundle.replaceAll('</script', '<\\/script');

const page = `<title>Mesa de Controle Harness</title>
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
// A page this size still opens quickly; much bigger usually means something heavy came in by accident.
if (size > 600) console.warn(`prototype: ${size} kB is more than the usual 600 kB. Check what was added to the bundle.`);

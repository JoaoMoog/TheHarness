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
  'https://fonts.googleapis.com/css2?family=Inter:wght@400..700&family=Overpass:wght@500..800&family=Overpass+Mono:wght@400..600&display=swap';

const css = readFileSync(at('../dist-prototype/prototype.css'), 'utf8');
// An inline script ends at the first closing tag it contains, wherever it is.
const js = readFileSync(at('../dist-prototype/prototype.js'), 'utf8').replaceAll('</script', '<\\/script');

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
console.log(`prototype: ${output} (${Math.round(page.length / 1024)} kB)`);

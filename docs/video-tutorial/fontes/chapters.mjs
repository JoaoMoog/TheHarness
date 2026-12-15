import { CAPS } from './roteiro.mjs'; import fs from 'fs';
fs.writeFileSync('build/chapters.json', JSON.stringify(CAPS.map(c => ({ id: c.id, chap: c.chap }))));

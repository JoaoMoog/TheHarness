// Mede o arquivo de dados do Maestro neste computador, sem mudar nada: o
// tamanho do state.json, o que pesa mais nele, quanto tempo leva para
// escrevê-lo e quanto o arquivo das tarefas concluídas há mais de 90 dias tiraria.
//
//   npm run medir:estado                 (a pasta de sempre: %LOCALAPPDATA%\Harness\dados)
//   npm run medir:estado -- C:\outra\pasta\dados
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? process.env.HARNESS_DATA_DIR ?? join(process.env.LOCALAPPDATA ?? join(process.env.HOME ?? '.', '.local', 'share'), 'Harness', 'dados');
const file = join(dir, 'state.json');
let text;
try {
  text = readFileSync(file, 'utf8');
} catch {
  console.error(`Não achei ${file}. Passe a pasta: npm run medir:estado -- <pasta>`);
  process.exit(1);
}
const state = JSON.parse(text);
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
const size = (value) => Buffer.byteLength(JSON.stringify(value ?? null));

console.log(`Arquivo: ${file}`);
console.log(`Tamanho: ${kb(statSync(file).size)}`);

let started = performance.now();
for (let i = 0; i < 10; i++) JSON.stringify(state, null, 2);
console.log(`Montar o texto: ${((performance.now() - started) / 10).toFixed(1)} ms por gravação`);

console.log('\nO que mais pesa:');
for (const [key, value] of Object.entries(state).map(([key, value]) => [key, size(value)]).sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log(`  ${key.padEnd(18)} ${kb(value)}`);

const tasks = Array.isArray(state.tasks) ? state.tasks : [];
const done = tasks.filter((task) => task.stage === 'done');
const DAY = 86_400_000;
const FIELDS = ['prevalidation', 'reproduction', 'fix', 'testPlan', 'cardChange', 'prReplies', 'cardMessages', 'wikiDraft', 'slicing', 'quality', 'secretScan', 'handoff', 'flowRun', 'homologPost'];
const old = done.filter((task) => !task.archivedAt && Date.now() - Date.parse(task.lastActivityAt) >= 90 * DAY);
const freed = old.reduce((sum, task) => sum + FIELDS.reduce((part, field) => part + (task[field] === undefined ? 0 : size(task[field])), 0) + (Array.isArray(task.history) && task.history.length > 30 ? size(task.history.slice(30)) : 0), 0);
console.log(`\nTarefas: ${tasks.length} (${done.length} concluídas, ${tasks.filter((task) => task.archivedAt).length} já arquivadas)`);
console.log(`Concluídas há mais de 90 dias: ${old.length}; o arquivo tiraria ${kb(freed)} do state.json`);

const fields = {};
for (const task of tasks) for (const [key, value] of Object.entries(task)) fields[key] = (fields[key] ?? 0) + size(value);
console.log('\nO que mais pesa nas tarefas:');
for (const [key, value] of Object.entries(fields).sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`  ${key.padEnd(18)} ${kb(value)}`);

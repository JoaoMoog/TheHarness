// Tira os prints de cada passo do roteiro e mede o destaque (ring) pelo próprio DOM.
import { chromium } from 'playwright';
import fs from 'fs';
import { CAPS } from './roteiro.mjs';
const BASE = process.env.BASE || 'http://localhost:5190/';
const DSF = 1.5, W = 1440, H = 900;
const only = process.argv.slice(2);
const out = 'build/steps.json';
const all = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : {};
fs.mkdirSync('build/shots', { recursive: true });
const b = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
for (const cap of CAPS) {
  if (only.length && !only.includes(cap.id)) continue;
  const storage = cap.init ?? { 'maestro-sala-do-meu-jeito': JSON.stringify({ mode: 'complete' }) };
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DSF, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', reducedMotion: 'reduce', colorScheme: 'dark' });
  const p = await ctx.newPage();
  await p.addInitScript(([st, human]) => {
    if (sessionStorage.getItem('__init')) return; sessionStorage.setItem('__init', '1');
    for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v);
    if (!human) { localStorage.setItem('maestro-passeio-visto', '99'); }
    if (human) Object.defineProperty(navigator, 'webdriver', { get: () => false });
  }, [storage, !!cap.human]);
  await p.clock.setFixedTime(new Date(cap.time || '2026-12-15T10:40:00-03:00'));
  await p.goto(BASE + (cap.url || '#sala'));
  await p.waitForTimeout(1800);
  if (cap.setup) await cap.setup(p);
  const res = [];
  for (const [i, st] of cap.steps.entries()) {
    const tag = `${cap.id}-${String(i).padStart(2, '0')}`;
    try {
      if (st.go) { await p.evaluate((h) => { location.hash = h; }, st.go); await p.waitForTimeout(1200); }
      if (st.act) { await st.act(p); await p.waitForTimeout(st.wait ?? 800); }
    } catch (e) { console.log('ACT FALHOU', tag, String(e).split('\n')[0]); }
    if (st.file) {
      const { execFileSync } = await import('child_process');
      const r = JSON.parse(execFileSync('python3', ['-I', new URL('./padimg.py', import.meta.url).pathname, st.file, `build/shots/${tag}.jpg`, JSON.stringify(st.fring || null)]).toString());
      res.push({ img: tag, ring: r, cam: st.cam || null, say: st.say, lab: st.lab || '' }); process.stdout.write('f'); continue;
    }
    let ring = null;
    if (st.ring) {
      try {
        const loc = st.ring(p).first();
        await loc.waitFor({ state: 'visible', timeout: 4000 });
        if (!st.noscroll) await loc.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
        await p.waitForTimeout(300);
        const bb = await loc.boundingBox();
        if (bb) {
          const x = Math.max(0, bb.x), y = Math.max(0, bb.y);
          ring = [x, y, Math.min(W, bb.x + bb.width) - x, Math.min(H, bb.y + bb.height) - y].map((v) => Math.round(v));
        }
      } catch (e) { console.log('RING FALHOU', tag, String(e).split('\n')[0]); }
    }
    await p.mouse.move(W - 5, H - 5);
    await p.screenshot({ path: `build/shots/${tag}.jpg`, type: 'jpeg', quality: 86 });
    res.push({ img: tag, ring, cam: st.cam || null, say: st.say, lab: st.lab || '' });
    process.stdout.write('.');
  }
  all[cap.id] = res;
  await ctx.close();
  console.log(' ', cap.id, res.length);
}
await b.close();
fs.writeFileSync(out, JSON.stringify(all, null, 1));

import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '../../src/shared/adapters/sample/snapshot';
import { runProgress, sameTaskbar, taskbarState } from '../../src/shared/domain/control/taskbar';
import { MAGNIFIER_FINDINGS, MAGNIFIER_MAX_CHARS, lookUp } from '../../src/shared/domain/control/magnifier';
import { MAGNIFIER_SHORTCUT, magnifierKeys } from '../../src/shared/domain/settings/outside';
import { foraDaTelaTexts } from '../../src/shared/presentation/textos-fora-da-tela';
import { readSettings } from '../../src/shared/application/persisted';
import { TONE_RGB, approveGlyph, captureGlyph, dotPng, encodePng, focusGlyph } from '../../src/main/platform/glyphs';
import type { Snapshot } from '../../src/shared/domain/snapshot';
import type { ProductionIncident } from '../../src/shared/domain/delivery/model';

/** O Maestro fora da tela (0.49.0): barra de tarefas e lupa. */

const now = new Date('2026-12-15T08:30:00');
const sample = (): Snapshot => buildSampleSnapshot(now);

const incident = (over: Partial<ProductionIncident> = {}): ProductionIncident => ({
  id: 'inc-1',
  alarm: 'prod-pagamento-api-timeout',
  since: new Date(now.getTime() - 40 * 60_000).toISOString(),
  detectedAt: new Date(now.getTime() - 38 * 60_000).toISOString(),
  logs: [{ group: '/aws/lambda/pagamento-api', count: 12, samples: ['TimeoutError: cobranca demorou mais de 5000 ms'] }],
  status: 'new',
  ...over,
});

describe('a barra de tarefas', () => {
  it('a bolinha tem a cor da frase do dia e a barra acompanha a pipeline rodando', () => {
    const state = taskbarState(sample(), now);
    expect(state.tone).toBe('warn'); // nada mal, mas coisas esperando a pessoa
    expect(state.waiting).toBeGreaterThan(0);
    expect(state.progress).toMatchObject({ name: 'portal-conciliacao', done: 2, total: 5 });
    expect(state.progress!.value).toBeCloseTo(0.4);
  });

  it('erro em produção deixa vermelho e entra primeiro na frase da miniatura', () => {
    const state = taskbarState({ ...sample(), incidents: [incident()] }, now);
    expect(state.production).toBe(1);
    expect(state.tone).toBe('bad');
    expect(foraDaTelaTexts.taskbar.summary(state)).toMatch(/^Maestro · 1 erro em produção, portal-conciliacao rodando, 2 de 5 etapas e \d+ coisas esperando você\.$/);
  });

  it('sem nada rodando, a barra some; um dia calmo diz "Tudo certo"', () => {
    const base = sample();
    const calm: Snapshot = { ...base, runs: [], incidents: [], alerts: [], reviewRequests: [], inbox: [], briefing: undefined, doneForYou: [], tasks: [] };
    const state = taskbarState(calm, now);
    expect(state.progress).toBeNull();
    if (state.tone === 'calm') expect(foraDaTelaTexts.taskbar.summary(state)).toBe('Maestro · Tudo certo.');
  });

  it('o progresso conta só as etapas até a última pedida, sem as puladas', () => {
    const run = { upToStageId: 'dev', stages: { build: 'done', test: 'done', dev: 'running', hml: 'skipped', prod: 'skipped' } as const };
    expect(runProgress(run, ['build', 'test', 'dev', 'hml', 'prod'])).toEqual({ done: 2, total: 3 });
  });

  it('duas leituras iguais não redesenham (o Windows pisca a cada troca)', () => {
    const a = taskbarState(sample(), now);
    expect(sameTaskbar(null, a)).toBe(false);
    expect(sameTaskbar(a, { ...a })).toBe(true);
    expect(sameTaskbar(a, { ...a, approvals: a.approvals + 1 })).toBe(false);
    expect(sameTaskbar(a, { ...a, progress: null })).toBe(false);
  });

  it('o botão Aprovar diz quantas coisas esperam, e nunca aprova sozinho', () => {
    expect(foraDaTelaTexts.taskbar.approveCount(0)).toBe('Aprovar: nada esperando');
    expect(foraDaTelaTexts.taskbar.approveCount(3)).toBe('Aprovar: 3 coisas esperando');
  });
});

describe('os desenhos da barra de tarefas', () => {
  const pixelsOf = (png: Buffer): { size: number; pixels: Buffer } => {
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const size = png.readUInt32BE(16);
    const idat = png.indexOf('IDAT');
    const length = png.readUInt32BE(idat - 4);
    return { size, pixels: inflateSync(png.subarray(idat + 4, idat + 4 + length)) };
  };

  it('a bolinha é um PNG da cor certa no meio e transparente no canto', () => {
    const { size, pixels } = pixelsOf(dotPng(TONE_RGB.bad));
    expect(size).toBe(32);
    const row = size * 4 + 1;
    const at = (x: number, y: number): number[] => [...pixels.subarray(y * row + 1 + x * 4, y * row + 1 + x * 4 + 4)];
    expect(at(16, 16)).toEqual([...TONE_RGB.bad, 255]);
    expect(at(0, 0)[3]).toBe(0);
  });

  it('os três ícones dos botões têm desenho (pixels brancos) e fundo transparente', () => {
    for (const glyph of [approveGlyph(), captureGlyph(), focusGlyph()]) {
      const { pixels } = pixelsOf(glyph);
      let solid = 0;
      for (let i = 0; i < pixels.length; i++) if (i % 129 !== 0 && (i % 129) % 4 === 0 && pixels[i] === 255) solid++;
      expect(solid).toBeGreaterThan(40);
      expect(pixels[4]).toBe(0);
    }
  });

  it('o PNG é válido para qualquer tamanho', () => {
    const png = encodePng(new Uint8Array(4 * 4 * 4).fill(255), 4);
    expect(pixelsOf(png).size).toBe(4);
  });
});

describe('a lupa', () => {
  it('um erro copiado acha o erro em produção pelo log', () => {
    const look = lookUp({ ...sample(), incidents: [incident()] }, 'TimeoutError: pagamento-api /v2/cobranca', now);
    expect(look.findings[0]).toMatchObject({ kind: 'incident', errors: 12, active: true });
    expect(look.request).toBe(false);
  });

  it('o número do card acha a tarefa direto', () => {
    const look = lookUp(sample(), 'Oi, como está o #4498?', now);
    expect(look.findings[0]).toMatchObject({ kind: 'task', by: 'number' });
    expect(look.findings[0]!.kind === 'task' && look.findings[0]!.task.cardId).toBe(4498);
  });

  it('as palavras do título acham a tarefa, e um pedido é reconhecido', () => {
    const look = lookUp(sample(), 'Pode ver o erro ao gerar segunda via de boleto? O cliente reclamou de novo', now);
    expect(look.findings.some((finding) => finding.kind === 'task' && finding.task.cardId === 4498)).toBe(true);
    expect(look.request).toBe(true);
  });

  it('o nome da pipeline acha a execução mais nova', () => {
    const look = lookUp(sample(), 'o approver-web quebrou de novo no teste', now);
    expect(look.findings.find((finding) => finding.kind === 'run')).toMatchObject({ pipelineName: 'approver-web', status: 'failed' });
  });

  it('sem nada a ver, não acha nada (e a IA não é chamada)', () => {
    const look = lookUp(sample(), 'receita de bolo de cenoura com cobertura', now);
    expect(look.findings).toEqual([]);
  });

  it('texto vazio não procura; texto enorme é cortado; segredos saem', () => {
    expect(lookUp(sample(), '   ', now)).toEqual({ text: '', findings: [], request: false });
    expect(lookUp(sample(), 'x'.repeat(MAGNIFIER_MAX_CHARS * 2), now).text.length).toBeLessThanOrEqual(MAGNIFIER_MAX_CHARS);
    expect(lookUp(sample(), 'token ghp_abcdefghijklmnopqrstuvwxyz0123456789', now).text).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
  });

  it('nunca mostra mais que cinco achados', () => {
    const look = lookUp(sample(), 'portal pix boleto extrato login aprovação lote arquivo retorno', now);
    expect(look.findings.length).toBeLessThanOrEqual(MAGNIFIER_FINDINGS);
  });
});

describe('os ajustes', () => {
  it('o atalho da lupa tem padrão e fica guardado só quando muda; o bom dia falado de antes some', () => {
    const base = sample().settings;
    expect(magnifierKeys(base)).toBe(MAGNIFIER_SHORTCUT);
    const kept = readSettings({ ...base, magnifierShortcut: 'Ctrl + Alt + L', morningVoice: false });
    expect(kept.magnifierShortcut).toBe('Ctrl + Alt + L');
    expect('morningVoice' in kept).toBe(false);
    const plain = readSettings({ ...base, magnifierShortcut: MAGNIFIER_SHORTCUT });
    expect(plain.magnifierShortcut).toBeUndefined();
  });
});

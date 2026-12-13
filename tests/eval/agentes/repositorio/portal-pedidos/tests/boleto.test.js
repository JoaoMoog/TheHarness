const { vencimento, valorAtualizado } = require('../src/boletos/boleto');

test('vencimento pula fim de semana e feriado', () => {
  expect(vencimento('2026-11-18', 2)).toBe('2026-11-23');
});

test('multa e juros depois do vencimento', () => {
  expect(valorAtualizado(100, '2026-01-10', '2026-01-10')).toBe(100);
  expect(valorAtualizado(100, '2026-01-10', '2026-02-09')).toBe(103);
});

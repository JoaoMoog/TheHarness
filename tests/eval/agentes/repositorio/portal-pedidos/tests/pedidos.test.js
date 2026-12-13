const { calcularTotal, descontoPorVolume } = require('../src/pedidos/pedidos.service');

test('desconto por volume', () => {
  expect(descontoPorVolume(9)).toBe(0);
  expect(descontoPorVolume(10)).toBe(0.05);
  expect(descontoPorVolume(50)).toBe(0.1);
});

test('frete grátis a partir de 1500', () => {
  expect(calcularTotal([{ preco: 1500, quantidade: 1 }]).frete).toBe(0);
  expect(calcularTotal([{ preco: 100, quantidade: 1 }]).frete).toBe(89.9);
});

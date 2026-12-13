CREATE TABLE boletos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  cliente_id INT NOT NULL,
  pedido_id INT NOT NULL,
  valor DECIMAL(12,2) NOT NULL,
  vencimento DATE NOT NULL,
  linha_digitavel VARCHAR(60) NOT NULL,
  pago_em DATE NULL
);

CREATE TABLE pedidos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  cliente_id INT NOT NULL,
  produtos DECIMAL(12,2) NOT NULL,
  frete DECIMAL(10,2) NOT NULL,
  total DECIMAL(12,2) NOT NULL,
  situacao VARCHAR(30) NOT NULL,
  aprovado_por INT NULL,
  criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE pedido_itens (
  pedido_id INT NOT NULL,
  produto_id INT NOT NULL,
  quantidade INT NOT NULL,
  preco DECIMAL(10,2) NOT NULL
);

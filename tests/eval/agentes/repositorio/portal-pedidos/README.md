# Portal de Pedidos

API do portal onde os clientes da distribuidora fazem pedidos e tiram a segunda via do boleto.

- `npm test` roda os testes (Jest).
- Banco: MySQL (Aurora). Migrações em `db/migrations`, aplicadas em ordem pelo pipeline.
- O desconto por volume e o frete ficam em `src/pedidos/pedidos.service.js`.
- O vencimento do boleto (dias úteis) fica em `src/boletos/boleto.js`.

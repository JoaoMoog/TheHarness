// Um PostgreSQL de mentira, para os testes: o PGlite (o PostgreSQL de verdade
// compilado para WebAssembly) servido por um socket neste computador. O app
// fala com ele pelo mesmo driver (pg) e pelas mesmas travas de só leitura que
// usa com um banco da empresa. Os dados são inventados.
//
// Importado pelos testes de unidade e pelos testes do app de verdade (`startFakeDatabase`).
import { createServer } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const SCHEMA = `
  CREATE TABLE clientes (id serial PRIMARY KEY, nome text NOT NULL, cidade text NOT NULL);
  CREATE TABLE boletos (id serial PRIMARY KEY, cliente_id int REFERENCES clientes(id), valor numeric(10,2) NOT NULL, status text NOT NULL, criado_em timestamptz NOT NULL DEFAULT now());
  INSERT INTO clientes (nome, cidade) VALUES ('Padaria Boa Massa', 'Salvador'), ('Oficina do Zé', 'Recife'), ('Mercado Sol', 'Fortaleza');
  INSERT INTO boletos (cliente_id, valor, status) VALUES (1, 120.50, 'pago'), (1, 89.90, 'erro'), (2, 300.00, 'aberto'), (3, 42.00, 'erro');
`;

/**
 * Liga o banco de mentira, com as tabelas clientes e boletos.
 *
 * O PGlite tem uma sessão só para todas as conexões: o usuário de quem entra é
 * o desta sessão. Por padrão é "maestro_leitura", que só pode ler, como a
 * empresa deve cadastrar. `writer: true` deixa o dono do banco, que pode
 * escrever (a conferência avisa em amarelo).
 */
export async function startFakeDatabase(options = {}) {
  const db = await PGlite.create();
  await db.exec(SCHEMA);
  if (!options.writer) {
    await db.exec(`
      CREATE ROLE maestro_leitura LOGIN;
      GRANT USAGE ON SCHEMA public TO maestro_leitura;
      GRANT SELECT ON ALL TABLES IN SCHEMA public TO maestro_leitura;
      SET ROLE maestro_leitura;
    `);
  }
  const port = await freePort();
  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 8 });
  await server.start();
  return {
    host: '127.0.0.1',
    port,
    user: options.writer ? 'postgres' : 'maestro_leitura',
    password: 'postgres',
    database: 'postgres',
    /** Lê direto no banco, sem passar pelo app: para conferir que nada foi escrito. */
    count: async (table) => Number((await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n),
    /** Escreve direto no banco, como outra pessoa faria: para ver o app ler o que mudou. */
    exec: (sql) => db.exec(sql),
    close: async () => {
      await server.stop();
      await db.close();
    },
  };
}

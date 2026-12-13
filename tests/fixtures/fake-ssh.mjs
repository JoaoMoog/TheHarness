// Um servidor SSH de mentira (o "bastion"), para os testes do túnel: o ssh2
// servindo neste computador, que aceita um usuário com senha ou com chave e
// leva cada canal pedido (`forwardOut`, como o `ssh -L`) até o endereço que o
// cliente pediu. Anota para onde levou, para o teste conferir.
//
// Importado pelos testes de unidade (`startFakeSsh`).
import { createHash } from 'node:crypto';
import { connect } from 'node:net';
import ssh2 from 'ssh2';

const { Server, utils } = ssh2;

const fingerprint = (publicKey) => `SHA256:${createHash('sha256').update(utils.parseKey(publicKey).getPublicSSH()).digest('base64').replace(/=+$/, '')}`;

/**
 * Liga o servidor. `user`/`password` entram por senha; a chave do cliente
 * (`clientKey.private`, em formato OpenSSH, com a frase `passphrase` se dada)
 * entra por chave pública.
 */
export async function startFakeSsh(options = {}) {
  const host = utils.generateKeyPairSync('ed25519');
  const clientKey = utils.generateKeyPairSync('ed25519', options.passphrase ? { passphrase: options.passphrase, cipher: 'aes256-ctr', rounds: 16 } : {});
  const allowed = utils.parseKey(clientKey.public);
  const user = options.user ?? 'bastion';
  const password = options.password ?? 's3nha-ssh';
  const forwarded = [];
  const server = new Server({ hostKeys: [host.private] }, (client) => {
    client.on('error', () => undefined);
    client.on('authentication', (ctx) => {
      if (ctx.username !== user) return ctx.reject();
      if (ctx.method === 'password' && ctx.password === password) return ctx.accept();
      if (ctx.method === 'publickey' && ctx.key.algo === allowed.type && Buffer.compare(ctx.key.data, allowed.getPublicSSH()) === 0) {
        if (!ctx.signature) return ctx.accept();
        if (allowed.verify(ctx.blob, ctx.signature, ctx.hashAlgo) === true) return ctx.accept();
      }
      return ctx.reject(['password', 'publickey']);
    });
    client.on('ready', () => {
      client.on('tcpip', (accept, reject, info) => {
        forwarded.push(`${info.destIP}:${info.destPort}`);
        const socket = connect(info.destPort, info.destIP);
        socket.once('error', () => reject());
        socket.once('connect', () => {
          const channel = accept();
          channel.on('error', () => socket.destroy());
          socket.on('error', () => channel.close());
          channel.pipe(socket).pipe(channel);
        });
      });
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    host: '127.0.0.1',
    port: server.address().port,
    user,
    password,
    clientKey: clientKey.private,
    hostKey: fingerprint(host.public),
    forwarded,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

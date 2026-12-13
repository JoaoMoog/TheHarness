import { createHash } from 'node:crypto';
import type { Duplex } from 'node:stream';
import { Client } from 'ssh2';
import type { ClientChannel } from 'ssh2';
import type { DatabaseConnection } from '@shared/domain/databases/model';
import { DatabaseError } from '@shared/domain/databases/model';

/**
 * O túnel SSH até o banco (o "bastion" do DBeaver). Abre uma conexão SSH, pede
 * ao servidor um canal até o banco (`forwardOut`, como o `ssh -L`) e entrega
 * esse canal ao driver no lugar de um soquete. Nenhuma porta deste computador
 * é aberta, e o túnel fecha junto com a consulta.
 *
 * O servidor SSH é conferido pela impressão digital da chave dele (SHA256,
 * como o OpenSSH mostra): na primeira vez o app guarda a que viu (no "Testar");
 * depois, uma chave diferente é recusada antes de qualquer senha ir para lá.
 */

export interface TunnelLogin {
  /** A senha do SSH ou a frase da chave privada. */
  secret?: string;
  /** O conteúdo da chave privada, lido na hora do arquivo que a pessoa indicou. */
  privateKey?: Buffer;
}

export interface Tunnel {
  /** O canal até o banco, pronto para o driver usar como soquete. */
  stream: ClientChannel;
  /** A impressão digital do servidor SSH, como foi vista agora. */
  hostKey: string;
  close(): void;
}

/** A impressão digital de uma chave pública, do jeito do OpenSSH ("SHA256:…", base64 sem "="). */
export function fingerprintOf(key: Buffer): string {
  return `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
}

/** Um erro do SSH como a tela entende, sem a senha. */
export function sshProblem(error: unknown, secret?: string): DatabaseError {
  if (error instanceof DatabaseError) return error;
  let message = String((error as Error)?.message ?? error).slice(0, 300);
  if (secret) message = message.split(secret).join('***');
  return new DatabaseError('ssh', message);
}

/** Abre o túnel até o banco. `connectMs` vale para o aperto de mão do SSH e para o canal. */
export function openTunnel(database: DatabaseConnection, login: TunnelLogin, connectMs: number, signal?: AbortSignal): Promise<Tunnel> {
  const ssh = database.ssh;
  if (!ssh) return Promise.reject(new DatabaseError('ssh', 'Sem túnel.'));
  if (ssh.auth === 'key' && !login.privateKey) return Promise.reject(new DatabaseError('ssh', 'A chave privada não foi achada no caminho indicado.'));
  if (ssh.auth === 'password' && !login.secret) return Promise.reject(new DatabaseError('ssh', 'Falta a senha do SSH: edite o banco e digite.'));
  return new Promise<Tunnel>((resolve, reject) => {
    const client = new Client();
    let seen = '';
    let wrongKey = false;
    let settled = false;
    const close = (): void => {
      client.end();
    };
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      close();
      reject(wrongKey ? new DatabaseError('ssh-host-key', seen) : sshProblem(error, login.secret));
    };
    signal?.addEventListener('abort', () => fail(new DatabaseError('timeout', 'Parado.')), { once: true });
    client.on('error', fail);
    client.on('ready', () => {
      client.forwardOut('127.0.0.1', 0, database.host, database.port, (error, stream) => {
        if (error) return fail(error);
        if (settled) {
          stream.close();
          return;
        }
        settled = true;
        stream.on('error', () => undefined);
        resolve({ stream, hostKey: seen, close });
      });
    });
    client.connect({
      host: ssh.host,
      port: ssh.port,
      username: ssh.user,
      readyTimeout: connectMs,
      keepaliveInterval: 10_000,
      ...(ssh.auth === 'key' ? { privateKey: login.privateKey, ...(login.secret ? { passphrase: login.secret } : {}) } : { password: login.secret }),
      // A chave do servidor é conferida antes de qualquer senha sair daqui.
      hostVerifier: (key: Buffer) => {
        seen = fingerprintOf(key);
        wrongKey = Boolean(ssh.hostKey) && ssh.hostKey !== seen;
        return !wrongKey;
      },
    });
  });
}

/**
 * O canal do SSH com cara de soquete para o `pg`, que chama `connect`,
 * `setNoDelay` e `setKeepAlive` no que recebe. O canal já está aberto: o
 * "conectar" só avisa que está pronto.
 */
export function asSocket(stream: Duplex): Duplex {
  const socket = stream as Duplex & { connect?: () => Duplex; setNoDelay?: () => Duplex; setKeepAlive?: () => Duplex };
  socket.connect = () => {
    process.nextTick(() => socket.emit('connect'));
    return socket;
  };
  socket.setNoDelay = () => socket;
  socket.setKeepAlive = () => socket;
  return socket;
}

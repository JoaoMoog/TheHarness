import { Sha256 } from '@aws-crypto/sha256-js';
import { SignatureV4 } from '@smithy/signature-v4';
import type { AwsCredentials } from '../aws/cloudwatch';

/**
 * O login pelo IAM no RDS e no Aurora: em vez de uma senha, um token assinado
 * com a entrada da AWS do app (a mesma do Polly e do CloudWatch), que vale 15 minutos. O
 * usuário do banco precisa ter sido criado para isso (AWSAuthenticationPlugin
 * no MySQL, o papel rds_iam no PostgreSQL) e a pessoa, a permissão
 * rds-db:connect. É o que o @aws-sdk/rds-signer faz, sem mais uma biblioteca.
 */

/** A região pelo endereço do RDS: meu-cluster.cluster-abc.sa-east-1.rds.amazonaws.com. */
export function regionOfHost(host: string): string | undefined {
  return /\.([a-z]{2}(?:-gov)?-[a-z]+-\d)\.rds\.amazonaws\.com$/i.exec(host)?.[1]?.toLowerCase();
}

export async function rdsAuthToken(input: { host: string; port: number; user: string; region: string; credentials: AwsCredentials; now?: Date }): Promise<string> {
  const signer = new SignatureV4({ credentials: input.credentials, region: input.region, service: 'rds-db', sha256: Sha256 });
  const signed = await signer.presign(
    {
      method: 'GET',
      protocol: 'https:',
      hostname: input.host,
      port: input.port,
      path: '/',
      query: { Action: 'connect', DBUser: input.user },
      headers: { host: `${input.host}:${input.port}` },
    } as never,
    { expiresIn: 900, ...(input.now ? { signingDate: input.now } : {}) },
  );
  const query = (signed as unknown as { query: Record<string, string | string[]> }).query;
  const pairs = Object.entries(query).flatMap(([key, value]) => (Array.isArray(value) ? value : [value]).map((each) => `${encodeURIComponent(key)}=${encodeURIComponent(each)}`));
  return `${input.host}:${input.port}/?${pairs.join('&')}`;
}

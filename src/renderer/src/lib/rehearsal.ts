import { t } from '@/textos';

/**
 * O modo ensaio segurou um pedido (`application/proof/watched-services`). No
 * app de computador o erro atravessa a ponte com um prefixo do Electron; aqui
 * sobra só a frase em português.
 */
export function rehearsalText(error: unknown): string | undefined {
  const said = String((error as Error)?.message ?? error);
  const at = said.indexOf(t.proof.rehearsal.mark);
  return at >= 0 ? said.slice(at) : undefined;
}

/** O erro que a tela recebe: com o nome certo e só a frase do ensaio. */
export function rehearsalError(text: string): Error {
  const error = new Error(text);
  error.name = 'RehearsalError';
  return error;
}

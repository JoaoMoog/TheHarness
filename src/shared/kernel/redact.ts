/**
 * Tira os segredos de um texto antes que ele seja escrito em algum lugar: um
 * log de erro, um diagnóstico, um problema mostrado numa conexão. O que parece
 * um token é trocado, e também qualquer valor que o app sabe que é segredo.
 *
 * Na dúvida, esconde: uma sequência longa de letras que só parece um token
 * também é escondida. Nada que importe para achar um problema se perde.
 */

const HIDDEN = '[segredo]';

/** Os formatos em que os tokens vêm. Cada um é longo o bastante para não pegar palavras comuns. */
const SHAPES: readonly RegExp[] = [
  // Um token assinado do Microsoft Entra (três partes, as duas primeiras começando com "eyJ").
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g,
  // GitHub: gho_, ghp_, ghu_, ghs_, ghr_ e o github_pat_ dos tokens fine-grained.
  /\bgh[opsur]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  // Azure DevOps: o token novo, de 84 caracteres, e o antigo, de 52.
  /\b[A-Za-z0-9]{76}AZDO[A-Za-z0-9]{4}\b/g,
  /\b[a-z2-7]{52}\b/g,
  // O que vier depois de uma palavra que diz "aqui vai uma credencial".
  /\b(Bearer|Basic|token)\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  /\b((?:access_?token|refresh_?token|id_?token|password|passwd|pwd|secret|client_secret|token)["']?\s*[:=]\s*["']?)[^\s"',;&}]{6,}/gi,
  // Uma senha dentro de um endereço: https://user:password@proxy.
  /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]+@/gi,
];

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * O texto com todo pedaço que parece token e todo segredo conhecido trocados.
 * `known` são valores que o app guarda como segredos; os muito curtos são
 * ignorados, porque esconder cada "a" deixaria o texto inútil, e eles não
 * protegem nada.
 */
export function redactSecrets(text: string, known: Iterable<string> = []): string {
  let out = text;
  for (const value of known) {
    if (value.length < 6) continue;
    out = out.replace(new RegExp(escape(value), 'g'), HIDDEN);
  }
  for (const shape of SHAPES) {
    out = out.replace(shape, (match: string, keep?: unknown) =>
      typeof keep === 'string' && keep && !/^(Bearer|Basic|token)$/i.test(keep) ? `${keep}${HIDDEN}${match.endsWith('@') ? '@' : ''}` : keepWord(match),
    );
  }
  return out;
}

/** "Bearer abc…" vira "Bearer [segredo]", para o texto ainda dizer que tipo de credencial havia ali. */
function keepWord(match: string): string {
  const word = /^(Bearer|Basic|token)\s+/i.exec(match);
  return word ? `${word[0]}${HIDDEN}` : HIDDEN;
}

/**
 * Um texto sem o que diz, para poder ser enviado na hora de investigar um
 * problema: letras viram "x" (ou "X"), dígitos viram "9"; espaços, pontuação e
 * quebras de linha ficam.
 */
export function redactText(text: string): string {
  return text.replace(/[\p{L}\p{N}]/gu, (character) => {
    if (/\p{N}/u.test(character)) return '9';
    return /\p{Lu}/u.test(character) ? 'X' : 'x';
  });
}

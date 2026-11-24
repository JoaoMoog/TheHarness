/**
 * Takes secrets out of a text before it is written anywhere: an error log, a
 * diagnostic, a problem shown on a connection. What looks like a token is
 * replaced, and so is any value the app knows to be secret.
 *
 * It errs on the side of hiding: a long run of letters that only looks like
 * a token is hidden too. Nothing that matters for finding a problem is lost.
 */

const HIDDEN = '[segredo]';

/** Shapes tokens come in. Each one is long enough not to catch ordinary words. */
const SHAPES: readonly RegExp[] = [
  // A signed token from Microsoft Entra (three parts, the first two starting with "eyJ").
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g,
  // GitHub: gho_, ghp_, ghu_, ghs_, ghr_ and the fine-grained github_pat_.
  /\bgh[opsur]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  // Azure DevOps: the new 84-character token, and the old 52-character one.
  /\b[A-Za-z0-9]{76}AZDO[A-Za-z0-9]{4}\b/g,
  /\b[a-z2-7]{52}\b/g,
  // Whatever follows a word that says "here is a credential".
  /\b(Bearer|Basic|token)\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  /\b((?:access_?token|refresh_?token|id_?token|password|passwd|pwd|secret|client_secret|token)["']?\s*[:=]\s*["']?)[^\s"',;&}]{6,}/gi,
  // A password inside an address: https://user:password@proxy.
  /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]+@/gi,
];

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The text with every token-looking piece and every known secret replaced.
 * `known` are values the app holds as secrets; very short ones are ignored,
 * since hiding every "a" would make the text useless and they protect nothing.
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

/** "Bearer abc…" stays "Bearer [segredo]", so the text still says what kind of credential was there. */
function keepWord(match: string): string {
  const word = /^(Bearer|Basic|token)\s+/i.exec(match);
  return word ? `${word[0]}${HIDDEN}` : HIDDEN;
}

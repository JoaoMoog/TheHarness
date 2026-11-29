import { Fragment, createElement } from 'react';
import type { ReactElement } from 'react';

/**
 * A página do protótipo carrega o React de um build da CDN que não tem o módulo
 * de runtime do JSX, então o JSX é compilado contra este pequeno substituto.
 */
type Props = Record<string, unknown> & { children?: unknown };

function jsx(type: Parameters<typeof createElement>[0], props: Props, key?: string): ReactElement {
  const { children, ...rest } = props;
  const withKey = key === undefined ? rest : { ...rest, key };
  // Passar os children como argumentos evita que o React peça keys em listas fixas.
  return Array.isArray(children)
    ? createElement(type, withKey, ...(children as unknown[] as never[]))
    : createElement(type, withKey, children as never);
}

export { Fragment, jsx, jsx as jsxs };

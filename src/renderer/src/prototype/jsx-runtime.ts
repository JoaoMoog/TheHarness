import { Fragment, createElement } from 'react';
import type { ReactElement } from 'react';

/**
 * The prototype page loads React from a CDN build that has no JSX runtime
 * module, so JSX is compiled against this small stand-in instead.
 */
type Props = Record<string, unknown> & { children?: unknown };

function jsx(type: Parameters<typeof createElement>[0], props: Props, key?: string): ReactElement {
  const { children, ...rest } = props;
  const withKey = key === undefined ? rest : { ...rest, key };
  // Passing children as arguments keeps React from asking for keys on static lists.
  return Array.isArray(children)
    ? createElement(type, withKey, ...(children as unknown[] as never[]))
    : createElement(type, withKey, children as never);
}

export { Fragment, jsx, jsx as jsxs };

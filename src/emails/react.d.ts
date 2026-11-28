declare module 'react' {
  export type ReactNode = unknown;
  export interface ReactElement {
    type: unknown;
    props: Record<string, unknown>;
    key: string | null;
  }
  export function createElement(
    type: unknown,
    props?: Record<string, unknown> | null,
    ...children: ReactNode[]
  ): ReactElement;
}

declare module 'react/jsx-runtime' {
  import type { ReactElement } from 'react';
  export namespace JSX {
    type Element = ReactElement;
    interface IntrinsicElements {
      [elemName: string]: Record<string, unknown>;
    }
  }
  export function jsx(type: unknown, props: Record<string, unknown>, key?: string): ReactElement;
  export function jsxs(type: unknown, props: Record<string, unknown>, key?: string): ReactElement;
  export const Fragment: unique symbol;
}

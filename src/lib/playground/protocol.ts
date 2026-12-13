/** The messages between the playground page and its worker. */

/** An error or warning from the compiler; `line` and `col` are 1-based, and 0 when it points at no place. */
export interface Diagnostic {
  severity: 'error' | 'warning';
  message: string;
  line: number;
  col: number;
  endLine: number;
  endCol: number;
  /** The diagnostic as `burn check` prints it. */
  text: string;
}

export type ToWorker =
  | { type: 'load'; url: string }
  | { type: 'run'; id: number; source: string; args: string[]; stdin: string };

export type FromWorker =
  | { type: 'ready'; ms: number }
  | { type: 'compiled'; id: number; ok: boolean; diags: Diagnostic[]; ms: number }
  | { type: 'output'; id: number; chunks: { fd: 1 | 2; text: string }[] }
  | { type: 'done'; id: number; code: number; stopped?: 'output'; error?: string; ms: number }
  | { type: 'error'; id: number; message: string };

// V3-41: one question modal for the office app, instead of the browser's own pop-up (confirm). `await ask({...})` → true / false.
/** tone: the icon and colour (question by default); items: a list under the message; cancel: false = only the one button. */
export interface AskOptions { title?: string; message?: string; items?: string[]; ok?: string; cancel?: string | false; danger?: boolean; tone?: 'question' | 'danger' | 'error' | 'success' }
export const asking = $state<{ open: boolean; opts: AskOptions; resolve: ((v: boolean) => void) | null }>({ open: false, opts: { message: '' }, resolve: null });
export function ask(opts: AskOptions | string): Promise<boolean> {
  asking.resolve?.(false); // a newer question replaces one still open
  return new Promise((resolve) => { asking.opts = typeof opts === 'string' ? { message: opts } : opts; asking.resolve = resolve; asking.open = true; });
}
/** A result to read, with one Close button: an error (problems to fix) or a success. Resolves when it is closed. */
export function tell(opts: AskOptions & { tone: 'error' | 'success' }): Promise<boolean> {
  return ask({ ok: 'Close', cancel: false, ...opts });
}
export function answer(v: boolean) { const r = asking.resolve; asking.open = false; asking.resolve = null; r?.(v); }

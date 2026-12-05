// V3-41: one question modal for the office app, instead of the browser's own pop-up (confirm). `await ask({...})` → true / false.
export interface AskOptions { title?: string; message: string; ok?: string; cancel?: string; danger?: boolean }
export const asking = $state<{ open: boolean; opts: AskOptions; resolve: ((v: boolean) => void) | null }>({ open: false, opts: { message: '' }, resolve: null });
export function ask(opts: AskOptions | string): Promise<boolean> {
  asking.resolve?.(false); // a newer question replaces one still open
  return new Promise((resolve) => { asking.opts = typeof opts === 'string' ? { message: opts } : opts; asking.resolve = resolve; asking.open = true; });
}
export function answer(v: boolean) { const r = asking.resolve; asking.open = false; asking.resolve = null; r?.(v); }

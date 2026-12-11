// V3-56 (GP-1): a dropdown list that nothing can cut off. The list goes into the top layer (popover="manual"), so a modal
// dialog, a scrolling table or a sticky header never clips it or covers it, and it is placed with fixed coordinates from
// its input's box: below the input, or above it when there is more room there; its own scroll past `maxHeight`. It
// follows the input on scroll and resize. Use: <ul use:floatList={{ anchor: inputEl, key: items.length }}>.

export interface FloatOptions {
  /** the input (or box) the list hangs from */
  anchor: HTMLElement | null | undefined;
  /** the list at least this wide (px); never wider than the screen */
  minWidth?: number;
  /** the tallest the list gets before it scrolls (px) */
  maxHeight?: number;
  /** anything that changes the list's height (the number of options): it is placed again */
  key?: unknown;
}

const GAP = 4, EDGE = 8;

/** Where the list goes, from the input's box, the viewport and the list's own height. Pure, for the tests. */
export function floatBox(r: { top: number; bottom: number; left: number; width: number }, view: { width: number; height: number }, want: number, o: { minWidth?: number; maxHeight?: number } = {}) {
  const maxH = o.maxHeight ?? 280;
  const need = Math.min(maxH, want);
  const below = view.height - r.bottom - GAP - EDGE, above = r.top - GAP - EDGE;
  const up = below < need && above > below;
  const height = Math.max(64, Math.min(maxH, up ? above : below));
  const width = Math.min(view.width - 2 * EDGE, Math.max(r.width, o.minWidth ?? 0));
  const left = Math.max(EDGE, Math.min(r.left, view.width - width - EDGE));
  return { up, left, width, maxHeight: height, top: up ? null : r.bottom + GAP, bottom: up ? view.height - r.top + GAP : null };
}

export function floatList(node: HTMLElement, opts: FloatOptions) {
  let o = opts;
  if (typeof node.showPopover === 'function') {
    node.setAttribute('popover', 'manual');
    try { node.showPopover(); } catch { /* not connected yet, or already shown */ }
  }
  const place = () => {
    const a = o.anchor;
    if (!a?.isConnected) return;
    const vv = window.visualViewport;
    const view = { width: document.documentElement.clientWidth || window.innerWidth, height: vv?.height ?? window.innerHeight };
    const b = floatBox(a.getBoundingClientRect(), view, node.scrollHeight + 2, o);
    Object.assign(node.style, {
      position: 'fixed', inset: 'auto', margin: '0', boxSizing: 'border-box', zIndex: '1200',
      left: `${b.left}px`, width: `${b.width}px`, maxHeight: `${b.maxHeight}px`, overflowY: 'auto',
      top: b.top === null ? 'auto' : `${b.top}px`, bottom: b.bottom === null ? 'auto' : `${b.bottom}px`,
    });
    node.dataset.side = b.up ? 'above' : 'below';
  };
  place();
  let raf = 0;
  const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };
  window.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);
  window.visualViewport?.addEventListener('resize', place);
  return {
    update(next: FloatOptions) { o = next; later(); },
    destroy() {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('resize', place);
      try { if (node.matches(':popover-open')) node.hidePopover(); } catch { /* gone */ }
    },
  };
}

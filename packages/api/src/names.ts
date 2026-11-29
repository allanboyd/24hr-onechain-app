// WA-3: a warehouse is called by its place ("Rwanda – Gisenyi"), never by the person who runs it. One rule for the web,
// the phone, the reports and the messages. Falls back to the recorded name when the place is not filled in.
type Placed = { name: string; country?: string | null; town?: string | null };
export const warehouseName = (w: Placed): string => (w.country && w.town ? `${w.country} – ${w.town}` : w.name);
const cache = new WeakMap<object, unknown>();
/** The same warehouse with its place as the name (the record itself is not changed). */
export function placedWarehouse<T extends Placed>(w: T | undefined): T | undefined {
  if (!w) return w;
  let x = cache.get(w) as T | undefined;
  if (!x || x.country !== w.country || x.town !== w.town) { x = { ...w, name: warehouseName(w) }; cache.set(w, x); }
  return x;
}

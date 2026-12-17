// V3-71: the phone's location while My trip is open (a browser cannot track in the background). Pure helpers, tested in
// apps/web/test/driver-location.test.ts. Same rules as the phone app had (native/index.ts): a ping at most every 5 minutes,
// a stop is reached inside its circle and left 15% outside it (GPS jitter), only the next few stops are watched.

export const PING_EVERY_MS = 5 * 60_000;
export const EXIT_HYSTERESIS = 1.15;
/** A fix less precise than this (Wi-Fi or cell towers) is still sent as a ping but never checks a stop in or out. */
export const MAX_FENCE_ACCURACY_M = 1000;
/** Stops watched ahead (the one the truck is at, plus the next ones). */
export const FENCE_AHEAD = 3;

export interface Spot { lat: number; lng: number }
export interface Fence extends Spot { id: string; radiusM: number }
export interface Fix extends Spot { accuracyM?: number; at?: number }
export type TrackEvent =
  | { type: 'ping'; lat: number; lng: number; at: string; accuracyM?: number }
  | { type: 'enter' | 'exit'; checkpointId: string; lat: number; lng: number; at: string };

/** Metres between two places (haversine). */
export function metres(a: Spot, b: Spot): number {
  const R = 6371000, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * A tracker for one trip and its next stops: feed it each fix, it returns what to do (ping, entered a stop, left a stop).
 * `inside` starts with the stop the truck is already at, so the first fix there does not check it in again.
 * `quiet(fix)` = true: no ping from here (e.g. inside a stop the driver said they are not at; the server would check it in).
 */
export function makeTracker(opts: { fences: Fence[]; inside?: string[]; quiet?: (f: Fix) => boolean; lastPingAt?: number; now?: () => number }) {
  const now = opts.now ?? Date.now;
  const fences = opts.fences.slice(0, FENCE_AHEAD);
  const inside = new Set(opts.inside ?? []);
  let lastPing = opts.lastPingAt ?? 0;
  return {
    feed(f: Fix): TrackEvent[] {
      const t = now(), at = new Date(f.at ?? t).toISOString();
      const out: TrackEvent[] = [];
      if (!(f.accuracyM !== undefined && f.accuracyM > MAX_FENCE_ACCURACY_M)) {
        for (const c of fences) {
          const d = metres(f, c), was = inside.has(c.id);
          if (!was && d <= c.radiusM) { inside.add(c.id); out.push({ type: 'enter', checkpointId: c.id, lat: f.lat, lng: f.lng, at }); }
          else if (was && d > c.radiusM * EXIT_HYSTERESIS) { inside.delete(c.id); out.push({ type: 'exit', checkpointId: c.id, lat: f.lat, lng: f.lng, at }); }
        }
      }
      if (t - lastPing >= PING_EVERY_MS && !opts.quiet?.(f)) {
        lastPing = t;
        out.push({ type: 'ping', lat: f.lat, lng: f.lng, at, ...(f.accuracyM !== undefined ? { accuracyM: Math.round(f.accuracyM) } : {}) });
      }
      return out;
    },
    get lastPingAt() { return lastPing; },
  };
}

/** Inside a stop's circle, with the same margin as leaving it. */
export const near = (f: Spot, c: Fence) => metres(f, c) <= c.radiusM * EXIT_HYSTERESIS;

/** What a check-in by location means for the trip: only the stop the driver would check in at next counts. */
export function fenceAction(e: TrackEvent, next: { checkpointId: string; arrivedAt?: string; departedAt?: string } | null, declined: ReadonlySet<string>): 'arrived' | 'departed' | null {
  if (e.type === 'ping' || !next || e.checkpointId !== next.checkpointId || declined.has(`${e.type}:${e.checkpointId}`)) return null;
  if (e.type === 'enter' && !next.arrivedAt) return 'arrived';
  if (e.type === 'exit' && next.arrivedAt && !next.departedAt) return 'departed';
  return null;
}

export type LocationState = 'off' | 'ask' | 'on' | 'denied' | 'none';

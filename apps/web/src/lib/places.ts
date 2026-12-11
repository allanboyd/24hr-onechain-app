// V3-52 (MD-1): the free place search (Photon by Komoot, OpenStreetMap data, no key) used when there is no Google Maps
// key: search by name and, for a pin set on the map, the nearest place in words. The origin is in the API's CSP
// connect-src (apps/api/src/common/http-headers.ts).

/** A place picked in the search (Google Places, or the free search). `city` and `country` can fill a form. */
export interface PlaceHit { name: string; label: string; city?: string; country?: string; countryCode?: string; lat: number; lng: number }

export const PHOTON_URL = 'https://photon.komoot.io';
const TOWNISH = new Set(['city', 'town', 'village', 'hamlet', 'locality', 'suburb', 'district', 'municipality']);

/* eslint-disable @typescript-eslint/no-explicit-any */
/** One Photon GeoJSON feature → a place (null without a point or a name). City: the place itself when it is a town,
 *  else its city, county or state. */
export function photonHit(f: any): PlaceHit | null {
  const p = f?.properties ?? {}, c = f?.geometry?.coordinates;
  if (!Array.isArray(c) || typeof c[0] !== 'number' || typeof c[1] !== 'number') return null;
  const name: string = p.name ?? p.street ?? p.city ?? p.county ?? p.state ?? p.country ?? '';
  if (!name) return null;
  const town = TOWNISH.has(p.type) || TOWNISH.has(p.osm_value);
  const city: string | undefined = town ? name : p.city ?? p.county ?? p.state ?? undefined;
  const parts = [name, town ? null : p.city, p.state, p.country].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
  return { name, label: parts.join(', '), city, country: p.country ?? undefined, countryCode: p.countrycode ? String(p.countrycode).toUpperCase() : undefined, lat: c[1], lng: c[0] };
}

/** The place nearest a pin, in words ("Busia, Kenya"); null when the lookup fails or finds nothing. */
export async function nearestPlace(lat: number, lng: number, signal?: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(`${PHOTON_URL}/reverse?${new URLSearchParams({ lat: String(lat), lon: String(lng), lang: 'en', limit: '1' })}`, { signal });
    if (!res.ok) return null;
    const h = photonHit((await res.json()).features?.[0]);
    return h ? placeWords(h) : null;
  } catch { return null; }
}

/** "Nairobi, Kenya" (a town) or "Malaba border, Busia, Kenya": the name, then the town and the country when different. */
export const placeWords = (h: Pick<PlaceHit, 'name' | 'city' | 'country'>) =>
  [h.name, h.city, h.country].filter((x, i, a): x is string => !!x && a.indexOf(x) === i).join(', ');

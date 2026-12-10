// V3-51 (LP-2): Google Maps JavaScript API, loaded only when a location picker opens (never in the entry chunk).
// The browser key comes from the build (VITE_GOOGLE_MAPS_KEY, restricted by HTTP referrer in Google Cloud). Without a
// key the picker uses the free map (Leaflet) and a pasted Google Maps link instead.
/* eslint-disable @typescript-eslint/no-explicit-any */
export const mapsKey = (): string => ((import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined) ?? '').trim();

let loading: Promise<any> | null = null;
/** The `google.maps` namespace, after the script has loaded (one script tag, async, for the whole page). */
export function loadGoogleMaps(): Promise<any> {
  const w = window as any;
  if (w.google?.maps?.importLibrary) return Promise.resolve(w.google.maps);
  if (loading) return loading;
  const key = mapsKey();
  if (!key) return Promise.reject(new Error('No Google Maps key'));
  loading = new Promise((resolve, reject) => {
    const cb = '__btwMapsReady';
    w[cb] = () => { delete w[cb]; resolve(w.google.maps); };
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key, v: 'weekly', loading: 'async', callback: cb, language: 'en' })}`;
    s.async = true;
    s.onerror = () => { loading = null; reject(new Error('Google Maps could not load. Check the connection or the key.')); };
    // a key refused by Google (wrong referrer, billing) calls this global
    w.gm_authFailure = () => { loading = null; reject(new Error('Google Maps refused the key for this address.')); };
    document.head.appendChild(s);
  });
  return loading;
}

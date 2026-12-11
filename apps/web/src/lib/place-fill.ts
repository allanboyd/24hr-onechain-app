// V3-52 (MD-1): a place picked in the search fills the form's city and country, but never over what the person typed.
// A field is filled when it is empty or still holds the value an earlier pick put there (`auto`).

export interface PlaceFields { city: string; country: string }

/** The new city and country, and what the pick filled (pass it back as `auto` next time). */
export function fillFromPlace(cur: PlaceFields, auto: PlaceFields, pick: { name?: string; city?: string; country?: string }): { fields: PlaceFields; auto: PlaceFields } {
  const fields = { ...cur }, next = { ...auto };
  const put = (k: keyof PlaceFields, v?: string) => {
    const val = v?.trim();
    if (!val) return;
    const now = cur[k].trim();
    if (now && now !== auto[k]) return; // typed by the person
    fields[k] = val; next[k] = val;
  };
  put('city', pick.city ?? pick.name);
  put('country', pick.country);
  return { fields, auto: next };
}

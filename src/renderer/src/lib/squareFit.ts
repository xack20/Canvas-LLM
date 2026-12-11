/**
 * The narrowest width in [min, max] at which `fits` holds, to within 8 px. `fits(w)` must only get
 * easier as w grows (a wider node wraps its text into fewer lines). Returns min when the content
 * already fits there, and max when it never fits.
 */
export function fitSquareWidth(fits: (width: number) => boolean, min: number, max: number): number {
  if (fits(min)) return min;
  if (!fits(max)) return max;
  let lo = min;
  let hi = max;
  while (hi - lo > 8) {
    const mid = Math.round((lo + hi) / 2);
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

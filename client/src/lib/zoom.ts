/**
 * The page is scaled to the screen — `html { zoom }`, smaller on smaller laptops (globals.css, "Screen scale"). A rect
 * from getBoundingClientRect, the window's size and a mouse position are in screen pixels; a length set in CSS (a
 * panel's top / left, a size) is in page pixels, which the zoom then scales again. So screen pixels are divided by
 * this before they're used as CSS lengths, or compared with them (clientHeight, offsetTop, scrollTop).
 */
export function pageZoom(el?: Element | null): number {
  if (typeof document === 'undefined') return 1;
  const z = ((el ?? document.body) as Element & { currentCSSZoom?: number }).currentCSSZoom;
  return z && z > 0 ? z : 1;
}

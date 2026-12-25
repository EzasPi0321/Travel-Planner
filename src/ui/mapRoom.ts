/** How far down the map the day chips reach, so pins and labels stay clear of them. The chips start lower in the
 *  iPhone's Home Screen app, so this is measured, not assumed. `usual` is for a map with no chips on it yet. */
export function chipsBottom(map: HTMLElement | null | undefined, usual = 48): number {
  const chips = map?.closest('.mapwrap')?.querySelector('.hud-pills');
  return map && chips ? Math.max(0, Math.round(chips.getBoundingClientRect().bottom - map.getBoundingClientRect().top)) : usual;
}

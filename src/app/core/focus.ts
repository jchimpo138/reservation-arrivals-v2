/** Whether keyboard focus went away along with the element that had it, or is on a locked one. */
export function isFocusLost(document: Document): boolean {
  const active = document.activeElement;
  return !active || active === document.body || active.matches(':disabled');
}

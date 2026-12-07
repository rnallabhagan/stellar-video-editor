/**
 * The focused element, looking inside shadow roots: the editor runs in
 * one, where `document.activeElement` is only its host element.
 */
export function deepActiveElement(
  root: Document | ShadowRoot = document,
): Element | null {
  let active = root.activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active;
}

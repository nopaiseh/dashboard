/**
 * When a .qj-overlay is open, mark other body children inert so assistive tech
 * and focus cannot reach the background. Shared by ConfirmSheet, AddDevicePanel,
 * IdleTimeoutDialog, and ArchivedAgentsSheet.
 *
 * Ref-counts per element so stacked overlays (e.g. idle dialog over another
 * sheet) only clear inert when the last overlay closes.
 *
 * Pass the overlay element so nested (disablePortal) mounts still leave their
 * ancestor body-child interactive while siblings become inert.
 */

const inertRefCount = new Map<HTMLElement, number>();

export function resetOverlayInertForTest(): void {
  for (const el of inertRefCount.keys()) {
    el.inert = false;
  }
  inertRefCount.clear();
}

export function applyOverlayBackgroundInert(
  open: boolean,
  overlayEl?: HTMLElement | null,
): () => void {
  if (!open || typeof document === "undefined") {
    return () => undefined;
  }

  const thisMarked: HTMLElement[] = [];
  for (const child of Array.from(document.body.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.classList.contains("qj-overlay")) continue;
    if (overlayEl && (child === overlayEl || child.contains(overlayEl))) {
      continue;
    }
    const prev = inertRefCount.get(child) ?? 0;
    if (prev === 0) {
      child.inert = true;
    }
    inertRefCount.set(child, prev + 1);
    thisMarked.push(child);
  }

  return () => {
    for (const el of thisMarked) {
      const next = (inertRefCount.get(el) ?? 1) - 1;
      if (next <= 0) {
        inertRefCount.delete(el);
        el.inert = false;
      } else {
        inertRefCount.set(el, next);
      }
    }
  };
}

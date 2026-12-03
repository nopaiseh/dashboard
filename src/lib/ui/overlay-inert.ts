/**
 * When a .qj-overlay is open, mark other body children inert so assistive tech
 * and focus cannot reach the background. Shared by ConfirmSheet, AddDevicePanel,
 * IdleTimeoutDialog, and ArchivedAgentsSheet.
 *
 * Pass the overlay element so nested (disablePortal) mounts still leave their
 * ancestor body-child interactive while siblings become inert.
 */
export function applyOverlayBackgroundInert(
  open: boolean,
  overlayEl?: HTMLElement | null,
): () => void {
  if (!open || typeof document === "undefined") {
    return () => undefined;
  }

  const marked: HTMLElement[] = [];
  for (const child of Array.from(document.body.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.classList.contains("qj-overlay")) continue;
    if (overlayEl && (child === overlayEl || child.contains(overlayEl))) {
      continue;
    }
    if (child.inert) continue;
    child.inert = true;
    marked.push(child);
  }

  return () => {
    for (const el of marked) {
      el.inert = false;
    }
  };
}

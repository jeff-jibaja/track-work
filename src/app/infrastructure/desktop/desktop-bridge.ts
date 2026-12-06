import type { TrackworkBridge } from '../../../../electron/bridge-model';

/**
 * Access to the Electron bridge exposed by the preload script. Absent in the
 * browser, present inside the desktop shell.
 */
declare global {
  interface Window {
    readonly trackwork?: TrackworkBridge;
  }
}

/** True when the app runs inside the Electron shell. */
export function isDesktop(): boolean {
  return typeof window !== 'undefined' && window.trackwork !== undefined;
}

/** The bridge, or null on the web so callers can fall back to storage. */
export function desktopBridge(): TrackworkBridge | null {
  return typeof window === 'undefined' ? null : (window.trackwork ?? null);
}

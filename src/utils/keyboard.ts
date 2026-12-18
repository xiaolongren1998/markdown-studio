export interface KeyboardCompositionState {
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * Browsers expose IME composition through isComposing. The legacy 229
 * keyCode fallback covers composition events in older Chromium/WebView paths.
 */
export function isImeComposition(event: KeyboardCompositionState): boolean {
  return event.isComposing === true || event.keyCode === 229;
}

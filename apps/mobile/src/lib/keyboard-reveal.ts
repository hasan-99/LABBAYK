/** Where a page stands when the keyboard is up. All numbers are in window coordinates (dp). */
export type RevealInput = {
  /** top and height of the scrolling page */
  scrollTop: number; scrollHeight: number;
  /** top edge of the keyboard */
  keyboardTop: number;
  /** top and height of the field being typed in */
  fieldTop: number; fieldHeight: number;
  /** extra room wanted under the field (a confirm button next to it) */
  extra?: number;
};

/** Empty room to add under the page: the part of it that sits behind the keyboard, plus a little air. */
export function keyboardPad({ scrollTop, scrollHeight, keyboardTop }: Pick<RevealInput, 'scrollTop' | 'scrollHeight' | 'keyboardTop'>) {
  return Math.max(0, Math.round(scrollTop + scrollHeight - keyboardTop)) + 24;
}

/**
 * How far the page must scroll up so the field is fully above the keyboard. 0 = leave it.
 * A tall field only needs its first lines in view, and the top of the field never leaves the page.
 */
export function revealMove({ scrollTop, scrollHeight, keyboardTop, fieldTop, fieldHeight, extra = 0 }: RevealInput) {
  // a field of another page (far above or far below this one)
  if (fieldTop < scrollTop - 4 || fieldTop > scrollTop + scrollHeight + 400) return 0;
  const limit = Math.min(keyboardTop, scrollTop + scrollHeight) - 32;
  const bottom = fieldTop + Math.min(fieldHeight, 150) + extra;
  const move = Math.min(bottom - limit, fieldTop - scrollTop - 12);
  return move > 4 ? Math.round(move) : 0;
}

/**
 * Shared by every keyboard-aware page: the room the focused field asked for under it, where the
 * keyboard's top edge is while it is up, and the pages to tell when a field takes focus.
 */
export const keyboardReveal = { extra: 0, top: null as number | null, pages: new Set<(keyboardTop: number) => void>() };

/**
 * Called by a field when it takes focus: `extra` is the room it wants under it (its button, a list
 * of results). Also asks for a fresh check when the keyboard is already up, which fires no keyboard event.
 */
export function revealFocusedField(extra = 0) {
  keyboardReveal.extra = extra;
  const top = keyboardReveal.top;
  if (top !== null) setTimeout(() => keyboardReveal.pages.forEach((reveal) => reveal(top)), 80);
}

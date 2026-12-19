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

import type { ComponentProps } from 'react';
import { Pressable as NativePressable } from 'react-native';

/**
 * Pressable that visibly reacts the moment it is touched. On a slow connection the work behind a tap
 * can take seconds; without an immediate change the tap feels ignored and people tap again.
 *
 * Only real controls (an accessibility role such as button, link or tab) dim. Backdrops and the
 * touch-swallowing sheet containers have no role and stay as they are, and a Pressable that already
 * styles its own pressed state (a style function) is left untouched.
 */
const interactiveRoles = new Set(['button', 'link', 'tab', 'checkbox', 'radio', 'switch', 'menuitem', 'togglebutton', 'imagebutton']);
const pressedStyle = { opacity: 0.6 };

export function Pressable({ style, ...props }: ComponentProps<typeof NativePressable>) {
  const reacts = typeof style !== 'function' && !props.disabled && !!props.accessibilityRole && interactiveRoles.has(props.accessibilityRole);
  if (!reacts) return <NativePressable style={style} {...props} />;
  return <NativePressable {...props} style={({ pressed }) => (pressed ? [style, pressedStyle] : style)} />;
}

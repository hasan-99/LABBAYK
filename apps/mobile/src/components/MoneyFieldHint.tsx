import { Text } from 'react-native';

import { minorFromField, oldPoundsText } from '@/lib/money';

/**
 * Under an amount field: the same amount in the pounds used before 2026. Amounts are typed in today's pounds, but most
 * cash is still counted the old way, so a person who types 115000 out of habit sees at once that it is a hundred
 * times what they meant.
 */
export function MoneyFieldHint({ text, color, align = 'right' }: { text: string; color: string; align?: 'right' | 'center' }) {
  const minor = minorFromField(text.trim());
  if (!minor) return null;
  return <Text accessibilityLiveRegion="polite" style={{ color, fontSize: 12.5, fontWeight: '700', lineHeight: 19, textAlign: align, writingDirection: 'rtl', paddingHorizontal: 4 }}>{`يعني ${oldPoundsText(minor)} ليرة قديمة`}</Text>;
}

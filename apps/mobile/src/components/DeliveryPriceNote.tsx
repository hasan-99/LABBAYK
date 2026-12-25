import { View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { clockLabel, type TimeOffer } from '@/lib/delivery-hours';
import { moneyText, poundsText } from '@/lib/money';

// The dark colour set has no 'raised' colour of its own, so the note falls back to a faint light wash there.
type Palette = { text: string; muted: string; raised?: string; border: string };

// What delivery inside the town usually costs, in hundredths of a pound. The administration still sets
// the fee of every order; these two numbers only tell the customer what to expect before sending.
const TOWN_FEE_FROM_MINOR = 10000;
const TOWN_FEE_TO_MINOR = 15000;

/**
 * Under the order box on the customer's home page: what the phone call used to answer straight away,
 * the price of delivery in town and how to pay. A free delivery the customer still holds, or the timed
 * delivery offer while it runs, takes the place of the usual range, so the page never says two prices.
 */
export function DeliveryPriceNote({ palette, strong, offer, free, dimmed }: { palette: Palette; /** the colour of an offer price */ strong: string; offer: TimeOffer | null; /** the customer's next delivery is a gift */ free?: boolean; dimmed?: boolean }) {
  const running = !free && offer?.active === true ? offer : null;
  const row = { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 } as const;
  const label = { flex: 1, minWidth: 0, color: palette.muted, fontSize: 12.5, fontWeight: '700', textAlign: 'right' } as const;
  const value = { color: palette.text, fontSize: 13.5, fontWeight: '900' } as const;
  return <View style={[{ direction: 'rtl', marginTop: 12, paddingHorizontal: 12, paddingVertical: 2, borderRadius: 14, backgroundColor: palette.raised ?? 'rgba(255,255,255,0.05)' }, dimmed && { opacity: 0.45 }]}>
    <View accessible style={row}>
      <Text style={{ fontSize: 15 }}>🛵</Text>
      <Text numberOfLines={1} style={label}>{free ? 'توصيل هالطلب' : running ? `عرض التوصيل لحد ${clockLabel(running.toMinute)}` : 'التوصيل ضمن البلد'}</Text>
      <Text style={[value, (free || running) && { color: strong }]}>{free ? 'ببلاش 🎁' : running ? moneyText(running.feeMinor) : `من ${poundsText(TOWN_FEE_FROM_MINOR)} لـ ${moneyText(TOWN_FEE_TO_MINOR)}`}</Text>
    </View>
    <View style={{ height: 1, backgroundColor: palette.border }} />
    <View accessible style={row}>
      <Text style={{ fontSize: 15 }}>💵</Text>
      <Text numberOfLines={1} style={label}>الدفع</Text>
      <Text style={value}>كاش عند الاستلام</Text>
    </View>
  </View>;
}

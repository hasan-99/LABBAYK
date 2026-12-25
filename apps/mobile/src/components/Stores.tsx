import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { AccessibilityInfo, Animated, Easing, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import { Pressable } from '@/components/PressableFeedback';
import { storeItemImageUrl, useItemSearch } from '@/lib/stores-data';
import { Image } from 'expo-image';
import { SymbolView, type AndroidSymbol, type SFSymbol } from 'expo-symbols';
import { AppText as Text } from '@/components/AppText';
import { useOnScrollEnd, useScrollPosition } from '@/lib/scroll-end';
import { useStickySlot } from '@/lib/sticky-slot';
import { useLivingLook } from '@/lib/app-look';
import { flyToBasket, onBasketLanding, PopIn, Rise, setBasketAnchor, Springy } from '@/components/Motion';
import {
  AMOUNT_PRESETS, MAX_AMOUNT, MAX_LINE_QTY, MAX_WEIGHT_GRAMS, PRICE_BY_SHOP, STORE_KINDS, WEIGHT_PRESETS, activeOffers, amountLabel, earnedOffers, isFixedMenuStore, linesCount, lineValueLabel, parseAmount, parseWhole, qtyByItem, requestedAmount, weightLabel, filterStores, groupItems, normalizeArabic, acceptsOrders, hoursLabel, isOpenNow, isPaused, isSoldOut, pauseEndLabel, itemOf, localItemImage, kindLabel, offerProgress, opensLabel, perkText, untilLabel,
  type Cart, type Store, type StoreIcon, type StoreKind, type StoreLine, type StoreMode, type StoreOffer, type StoreTone,
} from '@/lib/stores';
import { oldPoundsText, poundsText } from '@/lib/money';
import { clockLabel, type TimeOffer, type TopOrdered } from '@/lib/delivery-hours';

// Customer side of the partner stores: circles on the home page, the stores tab, one store page with
// its hanging «عروض» ribbon, the basket bar and the celebration when an offer becomes active.
// Containers set direction: 'rtl' so rows run right-to-left before Android's forced RTL has applied.

type Theme = 'dark' | 'light';
const palettes = {
  dark: { bg: '#0B1411', surface: '#1D2B24', raised: '#25382E', border: '#30443A', text: '#FFFFFF', muted: '#A9B9B0', field: '#121d16', divider: '#33473b', accent: '#52D5A0', tint: 'rgba(183,255,48,0.10)', tintLine: 'rgba(183,255,48,0.25)', scrim: 'rgba(5,12,8,0.7)', sheet: '#18241F' },
  light: { bg: '#F5F7F2', surface: '#FFFFFF', raised: '#EFF5E8', border: '#DCE4D8', text: '#20241F', muted: '#5D645B', field: '#F8FBF5', divider: '#E3EADF', accent: '#287A55', tint: '#EDF7D9', tintLine: '#C9DFA0', scrim: 'rgba(20,30,24,0.45)', sheet: '#FFFFFF' },
};
type Palette = typeof palettes.dark;
const LIME = '#B7FF30';
const INK = '#0B1411';

function StoreItemPhoto({ uri, source }: { uri?: string | null; source?: number | null }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const imageSource = source ?? (uri ? { uri } : null);
  return <>
    {imageSource && !loaded && !failed ? <View pointerEvents="none" style={{ ...StyleSheet.absoluteFill, backgroundColor: '#304238', padding: 8, justifyContent: 'space-between' }}>
      <View style={{ width: '62%', height: 7, borderRadius: 4, backgroundColor: '#40564A' }} />
      <View style={{ width: '80%', height: 7, borderRadius: 4, backgroundColor: '#40564A', alignSelf: 'flex-end' }} />
    </View> : null}
    {imageSource && !failed ? <Image source={imageSource} contentFit="cover" cachePolicy="memory-disk" transition={120} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} style={{ ...StyleSheet.absoluteFill, opacity: loaded ? 1 : 0 }} /> : null}
  </>;
}

const TONE: Record<StoreTone, { bg: string; ink: string; soft: string }> = {
  lime: { bg: '#B7FF30', ink: '#0B1411', soft: 'rgba(255,255,255,0.38)' },
  dark: { bg: '#1F4A2D', ink: '#F3F7F3', soft: 'rgba(183,255,48,0.16)' },
  mint: { bg: '#3EC48D', ink: '#062418', soft: 'rgba(255,255,255,0.32)' },
  sun: { bg: '#F5A623', ink: '#2B1A00', soft: 'rgba(255,255,255,0.32)' },
  rose: { bg: '#F28B82', ink: '#3C1010', soft: 'rgba(255,255,255,0.32)' },
  sky: { bg: '#72A7F7', ink: '#102746', soft: 'rgba(255,255,255,0.32)' },
};
const ART: Record<StoreKind, [string, string, string]> = {
  bazouriya: ['🥜', '🧈', '🌻'], roastery: ['🥜', '☕', '🍫'], restaurant: ['🌯', '🍟', '🥤'], asroniyeh: ['🥙', '🥪', '🧆'], accessories_gifts: ['🎁', '👜', '💍'], bookstore: ['📚', '✏️', '📒'], butcher: ['🥩', '🍖', '🥓'], sweets: ['🧁', '🍯', '🍰'], grocery: ['🛒', '🥛', '🍞'], bakery: ['🥖', '🥐', '🍞'], cleaning: ['🧴', '🧼', '🧽'], juice: ['🍹', '🍊', '🍓'], other: ['🛍️', '🏷️', '⭐'],
};
const IOS_ICON: Record<StoreIcon, SFSymbol> = { storefront: 'storefront.fill', restaurant: 'fork.knife', bakery_dining: 'birthday.cake.fill', shopping_cart: 'cart.fill', local_cafe: 'cup.and.saucer.fill', icecream: 'snowflake' };
const FILTER_KIND_ICON: Record<StoreKind | 'all', { ios: SFSymbol; android: AndroidSymbol }> = {
  all: { ios: 'storefront.fill', android: 'storefront' },
  bazouriya: { ios: 'leaf.fill', android: 'grain' },
  roastery: { ios: 'cup.and.saucer.fill', android: 'coffee' },
  restaurant: { ios: 'fork.knife', android: 'restaurant' },
  asroniyeh: { ios: 'takeoutbag.and.cup.and.straw.fill', android: 'takeout_dining' },
  accessories_gifts: { ios: 'gift.fill', android: 'featured_seasonal_and_gifts' },
  bookstore: { ios: 'book.closed.fill', android: 'menu_book' },
  butcher: { ios: 'fork.knife', android: 'set_meal' },
  sweets: { ios: 'birthday.cake.fill', android: 'cake' },
  grocery: { ios: 'cart.fill', android: 'grocery' },
  bakery: { ios: 'birthday.cake.fill', android: 'bakery_dining' },
  cleaning: { ios: 'sparkles', android: 'cleaning_services' },
  juice: { ios: 'takeoutbag.and.cup.and.straw.fill', android: 'local_drink' },
  other: { ios: 'square.grid.2x2.fill', android: 'category' },
};

/** The store's logo when it has one (circle-cropped by the parent), otherwise its icon. */
function Mark({ store, size, color }: { store: Store; size: number; color: string }) {
  if (store.logoUri) return <Image source={{ uri: store.logoUri }} cachePolicy="memory-disk" contentFit="cover" transition={120} style={{ width: '100%', height: '100%' }} accessibilityLabel={`شعار ${store.name}`} />;
  return <Glyph icon={store.icon} size={size} color={color} />;
}
function Glyph({ icon, size = 24, color }: { icon: StoreIcon; size?: number; color: string }) {
  return <SymbolView name={{ ios: IOS_ICON[icon], android: icon as AndroidSymbol, web: icon as AndroidSymbol }} tintColor={color} size={size} />;
}
function Sym({ ios, android, size = 18, color }: { ios: SFSymbol; android: AndroidSymbol; size?: number; color: string }) {
  return <SymbolView name={{ ios, android, web: android }} tintColor={color} size={size} />;
}
function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => { if (active) setReduce(value); }).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => { active = false; sub.remove(); };
  }, []);
  return reduce;
}
/** A clock that ticks once a minute, so «مفتوح الآن» stays right while the screen is open. */
function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(id); }, []);
  return now;
}
const offersNoun = (n: number) => (n === 1 ? 'عرض' : 'عروض');
const SALE = '#E5484D';

/** Where the customer last tapped a store (screen coordinates): the store page grows in from there in the new look. */
const lastStoreTap = { x: 200, y: 300 };
const rememberStoreTap = (event: GestureResponderEvent) => { lastStoreTap.x = event.nativeEvent.pageX; lastStoreTap.y = event.nativeEvent.pageY; };

// ---------------------------------------------------------------- circles on the home page
export function StoreCirclesRow({ stores, loading, theme, onOpenStore, onSeeAll, compact }: { stores: Store[] | null; loading: boolean; theme: Theme; onOpenStore: (id: string) => void; onSeeAll: () => void; /** the strip that opens the customer's home page: smaller circles and no heading, so the order box under it stays on the first screen */ compact?: boolean }) {
  const p = palettes[theme];
  const size = compact ? 54 : 72;
  // The small strip has no second line under a name, so a long name takes two lines there instead of being cut.
  const tile = compact ? size + 14 : size + 4;
  const now = useClock();
  const living = useLivingLook();
  if (!stores && !loading) return null; // never loaded and offline: say nothing rather than something wrong
  if (stores && stores.length === 0) return null; // no stores yet: the home page shows nothing about them
  return <View style={compact ? { direction: 'rtl', marginTop: 18, marginBottom: -11 } : { direction: 'rtl', marginBottom: 20 }}>
    {compact ? null : <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
      <Text style={{ color: p.text, fontSize: 19, fontWeight: '900' }}>اطلب من المحلات</Text>
      <Pressable onPress={onSeeAll} hitSlop={8} accessibilityRole="button" accessibilityLabel="كل المتاجر"><Text style={{ color: LIME, fontSize: 12.5, fontWeight: '800' }}>الكل ›</Text></Pressable>
    </View>}
    {!stores ? <View style={{ flexDirection: 'row', gap: compact ? 6 : 14, paddingVertical: compact ? 4 : 0 }}>{[0, 1, 2, 3].map((i) => <View key={i} style={{ width: size, height: size, borderRadius: size / 2, marginHorizontal: compact ? 7 : 0, backgroundColor: p.raised, opacity: 0.6 }} />)}</View>
      : <>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ direction: 'rtl', marginHorizontal: -22 }} contentContainerStyle={{ flexDirection: 'row', gap: compact ? 6 : 14, paddingHorizontal: 22, paddingVertical: 4 }}>
          {stores.map((store) => {
            const n = activeOffers(store, now).length; const paused = isPaused(store, now);
            return <Springy on={living} key={store.id} onPressIn={rememberStoreTap} onPress={() => onOpenStore(store.id)} accessibilityRole="button" accessibilityLabel={`${store.name}${paused ? '، معلّق مؤقتاً' : n ? `، ${n} ${offersNoun(n)}` : ''}`} style={{ width: tile, alignItems: 'center', gap: compact ? 5 : 6, opacity: paused ? 0.6 : 1 }}>
              <View style={{ width: size, height: size, borderRadius: size / 2, padding: 3, backgroundColor: n && !paused ? LIME : p.border }}>
                <View style={{ flex: 1, borderRadius: size / 2 - 3, borderWidth: 3, borderColor: p.bg, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}><Mark store={store} size={compact ? 23 : 28} color={theme === 'dark' ? LIME : p.accent} /></View>
                {paused ? <View style={{ position: 'absolute', top: -3, right: -3, width: 26, height: 26, borderRadius: 13, backgroundColor: p.raised, borderWidth: 3, borderColor: p.bg, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 11 }}>⏸️</Text></View> : n ? <View style={{ position: 'absolute', top: -3, right: -3, width: 26, height: 26, borderRadius: 13, backgroundColor: LIME, borderWidth: 3, borderColor: p.bg, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 11 }}>🎁</Text></View> : null}
              </View>
              <Text numberOfLines={compact ? 2 : 1} style={compact ? { color: p.text, fontSize: 11.5, lineHeight: 15, fontWeight: '800', maxWidth: tile, textAlign: 'center' } : { color: p.text, fontSize: 12, fontWeight: '800', maxWidth: tile }}>{store.name}</Text>
              {compact ? null : <Text style={{ color: n && !paused ? (theme === 'dark' ? LIME : p.accent) : p.muted, fontSize: 10.5, fontWeight: '800', marginTop: -4 }}>{paused ? 'معلّق' : n ? `${n} ${offersNoun(n)}` : kindLabel(store.kind)}</Text>}
            </Springy>;
          })}
          <Pressable onPress={onSeeAll} accessibilityRole="button" accessibilityLabel="كل المتاجر" style={{ width: tile, alignItems: 'center', gap: compact ? 5 : 6 }}>
            <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 1.5, borderStyle: 'dashed', borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Sym ios="arrow.left" android="arrow_back" size={compact ? 22 : 26} color={p.muted} /></View>
            <Text numberOfLines={1} style={compact ? { color: p.text, fontSize: 11.5, lineHeight: 15, fontWeight: '800' } : { color: p.text, fontSize: 12, fontWeight: '800' }}>كل المتاجر</Text>
          </Pressable>
        </ScrollView>
      </>}
  </View>;
}
/**
 * Home page: the items whose price went down, in ONE card that shows one item at a time and moves to the next by
 * itself. However many offers there are it takes the room of one row, and with no offer it is not there at all.
 * Only stores that take orders right now, and only items that are not sold out.
 */
const SALE_CARD_MAX = 8;
type HomeOffer = { key: string; store: Store; itemId: string; name: string; emoji: string; imageUri: string | null } & ({ kind: 'sale'; wasMinor: number; nowMinor: number } | { kind: 'gift'; need: number; reward: string; rewardEmoji: string });
/** The app's own offer on the card: delivery for one price until an hour of the day. It belongs to no store. */
type HomeDelivery = { kind: 'delivery'; key: string; feeMinor: number; toMinute: number };
export function HomeSaleCard({ stores, theme, onOpen, deliveryOffer }: { stores: Store[] | null; theme: Theme; onOpen: (storeId: string, itemId: string) => void; /** the timed delivery offer; shown first while it is running */ deliveryOffer?: TimeOffer | null }) {
  const p = palettes[theme];
  const now = useClock();
  const reduce = useReduceMotion();
  const deliveryActive = deliveryOffer?.active === true;
  const deliveryFee = deliveryOffer?.feeMinor ?? 0;
  const deliveryTo = deliveryOffer?.toMinute ?? 0;
  const list = useMemo(() => {
    const open = (stores ?? []).filter((store) => acceptsOrders(store, now)).map((store): HomeOffer[] => [
      // a store's gift offers («اطلب 2 وخد …») first, then its price cuts
      ...activeOffers(store, now).flatMap((offer): HomeOffer[] => offer.item && !isSoldOut(offer.item, now) ? [{ kind: 'gift', key: `gift:${offer.id}`, store, itemId: offer.itemId, name: offer.item.name, emoji: offer.item.emoji, imageUri: offer.item.imageUri, need: offer.need, reward: offer.reward, rewardEmoji: offer.emoji }] : []),
      ...(store.saleItems ?? []).filter((item) => !isSoldOut(item, now)).map((item): HomeOffer => ({ kind: 'sale', key: `sale:${item.id}`, store, itemId: item.id, name: item.name, emoji: item.emoji, imageUri: item.imageUri, wasMinor: item.wasMinor, nowMinor: item.nowMinor })),
    ]);
    // one offer of each store first, then their second ones, so one store with many offers does not fill the card
    const out: (HomeOffer | HomeDelivery)[] = deliveryActive ? [{ kind: 'delivery', key: 'delivery', feeMinor: deliveryFee, toMinute: deliveryTo }] : [];
    for (let round = 0; out.length < SALE_CARD_MAX && open.some((entries) => entries.length > round); round += 1) {
      for (const entries of open) { if (entries[round] && out.length < SALE_CARD_MAX) out.push(entries[round]); }
    }
    return out;
  }, [stores, now, deliveryActive, deliveryFee, deliveryTo]);
  const count = list.length;
  const [turn, setTurn] = useState(0);
  const [fade] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (count < 2) return;
    const id = setInterval(() => {
      if (reduce) { setTurn((n) => n + 1); return; }
      Animated.timing(fade, { toValue: 0, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => {
        setTurn((n) => n + 1);
        Animated.timing(fade, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      });
    }, 4000);
    return () => { clearInterval(id); fade.setValue(1); };
  }, [count, fade, reduce]);
  if (!count) return null;
  const at = turn % count;
  const entry = list[at];
  const dots = count > 1 ? <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', justifyContent: 'center', gap: 5 }}>{list.map((item, index) => <View key={item.key} style={{ width: index === at ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: index !== at ? p.border : item.kind === 'sale' ? SALE : p.accent }} />)}</View> : null;
  if (entry.kind === 'delivery') {
    const until = `لحد ${clockLabel(entry.toMinute)}`;
    return <View style={{ direction: 'rtl', marginBottom: 18, gap: 8 }}>
      <View accessible accessibilityLabel={`عرض: التوصيل هلق بـ ${amountLabel(entry.feeMinor)} لكل الطلبات، ${until}`} style={{ borderRadius: 18, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, overflow: 'hidden' }}>
        <Animated.View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, opacity: fade }}>
          <View style={{ width: 52, height: 52, borderRadius: 14, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 27 }}>🛵</Text></View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: p.text, fontSize: 15, fontWeight: '900' }}>التوصيل هلق</Text>
            <Text numberOfLines={1} style={{ color: p.muted, fontSize: 12, fontWeight: '700' }}>لكل الطلبات</Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 3, maxWidth: '50%' }}>
            <View style={{ paddingHorizontal: 8, paddingVertical: 1, borderRadius: 8, backgroundColor: p.tint }}><Text numberOfLines={1} style={{ color: p.accent, fontSize: 11, fontWeight: '900' }}>{until}</Text></View>
            <Text numberOfLines={1} style={{ color: p.accent, fontSize: 17, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{amountLabel(entry.feeMinor)}</Text>
          </View>
        </Animated.View>
      </View>
      {dots}
    </View>;
  }
  const { store } = entry;
  const localPhoto = entry.imageUri ? null : localItemImage(entry.name, store.name);
  const title = entry.kind === 'gift' && entry.need > 1 ? `${entry.need} × ${entry.name}` : entry.name;
  const label = entry.kind === 'gift' ? `عرض: اطلب ${title} من ${store.name} وخد ${entry.reward}. افتح المحل` : `خصم: ${entry.name} من ${store.name}، ${amountLabel(entry.nowMinor)} بدل ${amountLabel(entry.wasMinor)}. افتح المحل`;
  return <View style={{ direction: 'rtl', marginBottom: 18, gap: 8 }}>
    <Pressable onPress={() => onOpen(store.id, entry.itemId)} accessibilityRole="button" accessibilityLabel={label} android_ripple={{ color: 'rgba(183,255,48,0.12)' }} style={{ borderRadius: 18, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, overflow: 'hidden' }}>
      <Animated.View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, opacity: fade }}>
        <View style={{ width: 52, height: 52, borderRadius: 14, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          <Text style={{ fontSize: 27 }}>{entry.emoji}</Text>
          {localPhoto || entry.imageUri ? <StoreItemPhoto key={entry.imageUri ?? entry.name} uri={entry.imageUri} source={localPhoto} /> : null}
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={{ color: p.text, fontSize: 15, fontWeight: '900' }}>{title}</Text>
          {/* the store's own logo before its name; a store without one keeps the plain line */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            {store.logoUri ? <Image key={store.logoUri} source={{ uri: store.logoUri }} cachePolicy="memory-disk" contentFit="cover" accessible={false} style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: p.raised }} /> : null}
            <Text numberOfLines={1} style={{ flexShrink: 1, minWidth: 0, color: p.muted, fontSize: 12, fontWeight: '700' }}>من {store.name}</Text>
          </View>
        </View>
        {entry.kind === 'gift' ? <View style={{ alignItems: 'flex-end', gap: 3, maxWidth: '44%' }}>
          <View style={{ paddingHorizontal: 8, paddingVertical: 1, borderRadius: 8, backgroundColor: p.tint }}><Text style={{ color: p.accent, fontSize: 11, fontWeight: '900' }}>هدية</Text></View>
          <Text numberOfLines={1} style={{ color: p.accent, fontSize: 15, fontWeight: '900' }}>{entry.rewardEmoji} {entry.reward}</Text>
        </View> : <View style={{ alignItems: 'flex-end', gap: 1 }}>
          <Text style={{ color: p.muted, fontSize: 12, fontWeight: '700', textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] }}>{amountLabel(entry.wasMinor).replace(' ل.س', '')}</Text>
          <Text style={{ color: SALE, fontSize: 17, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{amountLabel(entry.nowMinor)}</Text>
        </View>}
      </Animated.View>
    </Pressable>
    {dots}
  </View>;
}

// ---------------------------------------------------------------- «عروض اليوم» on the home page
const DEAL_WIDTH = 128;
const DEAL_GAP = 9;
const DEALS_IN_ROW = 12;
/** The row moves on by one card this often, and waits this long after the customer touched it. */
const DEALS_MOVE_EVERY = 3000;
const DEALS_REST_AFTER_TOUCH = 6000;
/** The little bar under the row that shows how far along it is. */
const DEALS_TRACK = 52;
const DEALS_THUMB = 22;
/** How much a price was cut, as a whole per cent: 45,000 → 38,000 is 16. */
export const cutPercent = (wasMinor: number, nowMinor: number) => Math.max(1, Math.round(100 * (wasMinor - nowMinor) / wasMinor));
/**
 * Every offer of the stores that take orders right now: one of each store first, then their second
 * ones, so one store with many offers does not fill the row. A store's price cuts come before its gifts.
 */
function storeDeals(stores: Store[] | null, now: Date): HomeOffer[] {
  const open = (stores ?? []).filter((store) => acceptsOrders(store, now)).map((store): HomeOffer[] => [
    ...(store.saleItems ?? []).filter((item) => !isSoldOut(item, now)).map((item): HomeOffer => ({ kind: 'sale', key: `sale:${item.id}`, store, itemId: item.id, name: item.name, emoji: item.emoji, imageUri: item.imageUri, wasMinor: item.wasMinor, nowMinor: item.nowMinor })),
    ...activeOffers(store, now).flatMap((offer): HomeOffer[] => offer.item && !isSoldOut(offer.item, now) ? [{ kind: 'gift', key: `gift:${offer.id}`, store, itemId: offer.itemId, name: offer.item.name, emoji: offer.item.emoji, imageUri: offer.item.imageUri, need: offer.need, reward: offer.reward, rewardEmoji: offer.emoji }] : []),
  ]);
  const out: HomeOffer[] = [];
  for (let round = 0; open.some((entries) => entries.length > round); round += 1) {
    for (const entries of open) { if (entries[round]) out.push(entries[round]); }
  }
  return out;
}
/**
 * A right-to-left row counts its scroll differently on each system: the iPhone from the first card,
 * Android from the left edge of the whole row, the browser backwards from zero. This turns "how far
 * from the first card" into the number the system wants, and the system's number back.
 */
const dealsRowX = (value: number, max: number) => Platform.OS === 'ios' ? value : Platform.OS === 'web' ? -value : max - value;

/** One offer as a small card: photo with the cut on it, the item, its store, the price now and before. */
const DealCard = memo(function DealCard({ deal, theme, grid, onPress }: { deal: HomeOffer; theme: Theme; /** in «عرض الكل»: as wide as its column */ grid?: boolean; onPress: (deal: HomeOffer) => void }) {
  const p = palettes[theme];
  const strong = theme === 'dark' ? LIME : p.accent;
  const { store } = deal;
  const localPhoto = deal.imageUri ? null : localItemImage(deal.name, store.name);
  const title = deal.kind === 'gift' && deal.need > 1 ? `${deal.need} × ${deal.name}` : deal.name;
  const label = deal.kind === 'gift' ? `عرض: اطلب ${title} من ${store.name} وخد ${deal.reward}. افتح المحل` : `خصم ${cutPercent(deal.wasMinor, deal.nowMinor)} بالمية: ${deal.name} من ${store.name}، ${amountLabel(deal.nowMinor)} بدل ${amountLabel(deal.wasMinor)}. افتح المحل`;
  return <Pressable onPress={() => onPress(deal)} accessibilityRole="button" accessibilityLabel={label} android_ripple={{ color: 'rgba(183,255,48,0.12)' }} style={[{ minWidth: 0, borderRadius: 16, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, overflow: 'hidden' }, grid ? { flex: 1 } : { width: DEAL_WIDTH }]}>
    <View style={{ height: grid ? 92 : 76, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <Text style={{ fontSize: 32 }}>{deal.emoji}</Text>
      {localPhoto || deal.imageUri ? <StoreItemPhoto key={deal.imageUri ?? deal.name} uri={deal.imageUri} source={localPhoto} /> : null}
      <View style={[{ position: 'absolute', top: 6, paddingHorizontal: 7, paddingVertical: 1, borderRadius: 8, backgroundColor: deal.kind === 'gift' ? LIME : SALE }, Platform.OS === 'web' ? { right: 6 } : { start: 6 }]}>
        {/* the minus stays in front of the number in a right-to-left line */}
        <Text style={{ color: deal.kind === 'gift' ? INK : '#FFFFFF', fontSize: 11.5, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{deal.kind === 'gift' ? 'هدية' : `\u202A-${cutPercent(deal.wasMinor, deal.nowMinor)}%\u202C`}</Text>
      </View>
    </View>
    <View style={{ paddingHorizontal: 9, paddingTop: 7, paddingBottom: 9, gap: 2 }}>
      <Text numberOfLines={1} style={{ color: p.text, fontSize: 13.5, fontWeight: '900' }}>{title}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        {store.logoUri ? <Image key={store.logoUri} source={{ uri: store.logoUri }} cachePolicy="memory-disk" contentFit="cover" accessible={false} style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: p.raised }} /> : null}
        <Text numberOfLines={1} style={{ flexShrink: 1, minWidth: 0, color: p.muted, fontSize: 11, fontWeight: '700' }}>{store.name}</Text>
      </View>
      {deal.kind === 'gift' ? <Text numberOfLines={2} style={{ color: strong, fontSize: 12.5, fontWeight: '900', lineHeight: 19, marginTop: 2 }}>وخد {deal.reward} {deal.rewardEmoji}</Text> : <>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3, marginTop: 2 }}>
          <Text style={{ color: strong, fontSize: 15.5, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{amountLabel(deal.nowMinor).replace(' ل.س', '')}</Text>
          <Text style={{ color: strong, fontSize: 10, fontWeight: '800' }}>ل.س</Text>
        </View>
        <Text numberOfLines={1} style={{ color: p.muted, fontSize: 11, fontWeight: '600', textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] }}>{amountLabel(deal.wasMinor)}</Text>
      </>}
    </View>
  </Pressable>;
});

/**
 * Home page, while the owner has «عروض اليوم» switched on: the stores' offers as a row of small cards
 * that moves on by itself, «عرض الكل» for the whole list, and the timed delivery offer as a strip under
 * them. With no offer and no delivery offer there is nothing here.
 */
export function HomeDeals({ stores, theme, onOpen, deliveryOffer }: { stores: Store[] | null; theme: Theme; onOpen: (storeId: string, itemId: string) => void; deliveryOffer?: TimeOffer | null }) {
  const p = palettes[theme];
  const now = useClock();
  const reduce = useReduceMotion();
  const all = useMemo(() => storeDeals(stores, now), [stores, now]);
  const [showAll, setShowAll] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));
  const listRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const row = useRef({ view: 0, content: 0, fromStart: 0, touchedAt: 0 });
  const count = Math.min(all.length, DEALS_IN_ROW);
  useEffect(() => {
    if (reduce || count < 2) return;
    const id = setInterval(() => {
      const { view, content, fromStart, touchedAt } = row.current;
      const max = content - view;
      if (!view || max <= 4 || Date.now() - touchedAt < DEALS_REST_AFTER_TOUCH) return;
      const step = DEAL_WIDTH + DEAL_GAP;
      // on by one card; from the last one back to the first
      const next = fromStart >= max - 4 ? 0 : Math.min(max, (Math.floor(fromStart / step + 0.5) + 1) * step);
      listRef.current?.scrollTo({ x: dealsRowX(next, max), animated: true });
    }, DEALS_MOVE_EVERY);
    return () => clearInterval(id);
  }, [reduce, count]);
  const delivery = deliveryOffer?.active === true ? deliveryOffer : null;
  if (!all.length && !delivery) return null;
  const strong = theme === 'dark' ? LIME : p.accent;
  const open = (deal: HomeOffer) => onOpen(deal.store.id, deal.itemId);
  const openFromAll = (deal: HomeOffer) => { setShowAll(false); onOpen(deal.store.id, deal.itemId); };
  const touched = () => { row.current.touchedAt = Date.now(); };
  return <View style={{ direction: 'rtl', marginBottom: 18, gap: 10 }}>
    {all.length ? <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        <Text style={{ color: p.text, fontSize: 17, fontWeight: '900' }}>🔥 عروض اليوم</Text>
        <View style={{ paddingHorizontal: 7, paddingVertical: 1, borderRadius: 8, backgroundColor: p.tint }}><Text style={{ color: strong, fontSize: 11.5, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{all.length}</Text></View>
        <View style={{ flex: 1 }} />
        {all.length > 2 ? <Pressable onPress={() => setShowAll(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`عرض كل العروض، ${all.length}`}><Text style={{ color: strong, fontSize: 12.5, fontWeight: '800' }}>عرض الكل ›</Text></Pressable> : null}
      </View>
      <ScrollView ref={listRef} horizontal showsHorizontalScrollIndicator={false} scrollEventThrottle={32} style={{ direction: 'rtl', marginHorizontal: -22 }} contentContainerStyle={{ flexDirection: 'row', gap: DEAL_GAP, paddingHorizontal: 22 }}
        onLayout={(event) => { row.current.view = event.nativeEvent.layout.width; }}
        onContentSizeChange={(width) => { row.current.content = width; }}
        onTouchStart={touched} onScrollBeginDrag={touched}
        onScroll={(event) => {
          const max = row.current.content - row.current.view;
          if (max <= 0) return;
          const fromStart = Math.min(max, Math.max(0, dealsRowX(event.nativeEvent.contentOffset.x, max)));
          row.current.fromStart = fromStart;
          progress.setValue(fromStart / max);
        }}>
        {all.slice(0, DEALS_IN_ROW).map((deal) => <DealCard key={deal.key} deal={deal} theme={theme} onPress={open} />)}
      </ScrollView>
      {count > 2 ? <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ alignSelf: 'center', width: DEALS_TRACK, height: 4, borderRadius: 2, backgroundColor: p.border, flexDirection: 'row', overflow: 'hidden' }}>
        <Animated.View style={{ width: DEALS_THUMB, height: 4, borderRadius: 2, backgroundColor: strong, transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, DEALS_THUMB - DEALS_TRACK] }) }] }} />
      </View> : null}
    </> : null}
    {delivery ? <View accessible accessibilityLabel={`عرض: التوصيل هلق بـ ${amountLabel(delivery.feeMinor)} على كل الطلبات، لحد ${clockLabel(delivery.toMinute)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, borderWidth: 1, borderColor: p.tintLine, backgroundColor: p.tint, paddingHorizontal: 12, paddingVertical: 10 }}>
      <Text style={{ fontSize: 24 }}>🛵</Text>
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text numberOfLines={1} style={{ color: p.text, fontSize: 14, fontWeight: '900' }}>التوصيل هلق بـ {amountLabel(delivery.feeMinor)}</Text>
        <Text numberOfLines={1} style={{ color: p.muted, fontSize: 11.5, fontWeight: '700' }}>على كل الطلبات لحد {clockLabel(delivery.toMinute)}</Text>
      </View>
      <View style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10, backgroundColor: p.surface }}><Text style={{ color: strong, fontSize: 12, fontWeight: '900' }}>عرض ⚡</Text></View>
    </View> : null}
    <Modal visible={showAll} transparent animationType="slide" statusBarTranslucent onRequestClose={() => setShowAll(false)}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: p.scrim }}>
        <Pressable style={{ flex: 1 }} onPress={() => setShowAll(false)} accessibilityLabel="إغلاق" />
        <View style={{ direction: 'rtl', maxHeight: '86%', width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: p.sheet, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: p.border, paddingTop: 10, paddingBottom: 22 }}>
          <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: p.border, marginBottom: 10 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 18, paddingBottom: 10 }}>
            <Text style={{ color: p.text, fontSize: 18, fontWeight: '900' }}>🔥 عروض اليوم</Text>
            <View style={{ paddingHorizontal: 7, paddingVertical: 1, borderRadius: 8, backgroundColor: p.tint }}><Text style={{ color: strong, fontSize: 11.5, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{all.length}</Text></View>
            <View style={{ flex: 1 }} />
            <Pressable onPress={() => setShowAll(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="إغلاق"><Text style={{ color: p.muted, fontSize: 13, fontWeight: '800' }}>إغلاق</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 14, gap: 10, paddingBottom: 6 }}>
            {showAll ? Array.from({ length: Math.ceil(all.length / 2) }, (_, index) => <View key={all[index * 2].key} style={{ flexDirection: 'row', gap: 10 }}>
              <DealCard deal={all[index * 2]} theme={theme} grid onPress={openFromAll} />
              {all[index * 2 + 1] ? <DealCard deal={all[index * 2 + 1]} theme={theme} grid onPress={openFromAll} /> : <View style={{ flex: 1 }} />}
            </View>) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </View>;
}

/**
 * Home page: «الأكتر طلباً» — the two or three items customers ordered most, side by side in one row, in
 * their order. The numbers of orders are not shown to customers (only the owner sees them).
 * Shown only while the owner has it switched on and the database found enough orders; an item whose
 * store this customer cannot see is left out, and with fewer than two left the row is not there.
 */
export function HomeTopOrdered({ top, stores, theme, onOpen }: { top: TopOrdered | null; stores: Store[] | null; theme: Theme; onOpen: (storeId: string, itemId: string) => void }) {
  const p = palettes[theme];
  if (!top?.enabled || !top.period || !stores) return null;
  const entries = top.items.flatMap((item) => { const store = stores.find((row) => row.id === item.storeId); return store ? [{ item, store }] : []; }).slice(0, 3);
  if (entries.length < 2) return null;
  const area = entries[0].store.area.trim();
  const town = area && entries.every((entry) => entry.store.area.trim() === area) ? ` ب${area}` : '';
  return <View style={{ direction: 'rtl', marginBottom: 20, gap: 10 }}>
    <Text style={{ color: p.text, fontSize: 17, fontWeight: '900' }}>🔥 الأكتر طلباً {top.period === 'today' ? 'اليوم' : 'هالأسبوع'}{town}</Text>
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {entries.map(({ item, store }, index) => {
        const uri = item.imagePath ? storeItemImageUrl(item.imagePath) || null : null;
        const localPhoto = uri ? null : localItemImage(item.name, store.name);
        return <Pressable key={item.itemId} onPress={() => onOpen(store.id, item.itemId)} accessibilityRole="button" accessibilityLabel={`رقم ${index + 1}: ${item.name} من ${store.name}. افتح المحل`} android_ripple={{ color: 'rgba(183,255,48,0.12)' }} style={{ flex: 1, minWidth: 0, borderRadius: 16, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, overflow: 'hidden' }}>
          <View style={{ height: 64, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            <Text style={{ fontSize: 30 }}>{item.emoji}</Text>
            {localPhoto || uri ? <StoreItemPhoto key={uri ?? item.name} uri={uri} source={localPhoto} /> : null}
            <View style={{ position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: INK, fontSize: 12.5, fontWeight: '900' }}>{index + 1}</Text></View>
          </View>
          <View style={{ paddingHorizontal: 8, paddingVertical: 7, gap: 1 }}>
            <Text numberOfLines={1} style={{ color: p.text, fontSize: 13, fontWeight: '900' }}>{item.name}</Text>
            <Text numberOfLines={1} style={{ color: p.muted, fontSize: 11, fontWeight: '700' }}>{store.name}</Text>
          </View>
        </Pressable>;
      })}
    </View>
  </View>;
}

// ---------------------------------------------------------------- the stores tab and a store page
type FlowProps = {
  stores: Store[] | null; loading: boolean; failed: boolean; online: boolean; theme: Theme;
  openStoreId: string | null; onOpenStore: (id: string | null) => void;
  lines: StoreLine[]; onAddLine: (store: Store, itemId: string, mode: StoreMode, value: number, qty: number) => void;
  onAddCustomLine: (store: Store, name: string, note: string, mode: Exclude<StoreMode, 'fixed'>, value: number, qty: number) => void;
  onRefresh: () => void; onAnywhere: () => void;
  /** Loads the opened store's menu (menus are not part of the store list). */
  onLoadItems?: (storeId: string, force?: boolean) => void;
  scrollRef?: RefObject<ComponentRef<typeof ScrollView> | null>;
  focusItemId?: string | null;
};

export function StoresFlow(props: FlowProps) {
  const { stores, openStoreId } = props;
  const store = stores?.find((s) => s.id === openStoreId) ?? null;
  return store ? <StorePage {...props} store={store} /> : <StoresList {...props} />;
}

function StoresList({ stores, loading, failed, online, theme, onOpenStore, onRefresh, onAnywhere }: FlowProps) {
  const p = palettes[theme];
  const now = useClock();
  const [kind, setKind] = useState<StoreKind | 'all'>('all');
  const [draftKind, setDraftKind] = useState<StoreKind | 'all'>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [query, setQuery] = useState('');
  const kinds = STORE_KINDS.filter((k) => (stores ?? []).some((s) => s.kind === k.key));
  // menus are loaded per store: the server tells which stores have an item with this name
  const itemMatches = useItemSearch(query);
  const list = filterStores(stores ?? [], kind, query, itemMatches);
  const filterOptions = [
    { key: 'all' as const, label: 'كل أنواع المتاجر', count: stores?.length ?? 0 },
    ...kinds.map((k) => ({ key: k.key, label: k.plural, count: (stores ?? []).filter((store) => store.kind === k.key).length })),
  ];
  const openFilter = () => { Keyboard.dismiss(); setDraftKind(kind); setFilterOpen(true); };
  return <View style={{ direction: 'rtl', gap: 4 }}>
    <Text style={{ color: p.text, fontSize: 26, fontWeight: '900', marginTop: 4 }}>المتاجر</Text>
    <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20 }}>محلات شريكة بعروضها وأصنافها. وإذا ما لقيت محلك، اطلب من أي مكان من الرئيسية.</Text>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, marginTop: 12, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface }}>
      <Sym ios="magnifyingglass" android="search" size={21} color={p.muted} />
      <TextInput value={query} onChangeText={setQuery} placeholder="دوّر على محل أو صنف" placeholderTextColor={p.muted} accessibilityLabel="بحث عن محل أو صنف" style={{ flex: 1, minWidth: 0, color: p.text, fontSize: 14, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl', paddingVertical: 0 }} />
      {query ? <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="مسح البحث"><Sym ios="xmark.circle.fill" android="close" size={20} color={p.muted} /></Pressable> : null}
    </View>
    {kinds.length > 1 ? <>
      <Pressable onPress={openFilter} accessibilityRole="button" accessibilityLabel={`فلترة المتاجر، ${kind === 'all' ? 'كل أنواع المتاجر' : STORE_KINDS.find((k) => k.key === kind)?.plural}`} accessibilityState={{ expanded: filterOpen }} style={{ minHeight: 48, marginTop: 8, paddingHorizontal: 12, borderRadius: 15, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
          <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Sym ios="slider.horizontal.3" android="tune" size={17} color={theme === 'dark' ? LIME : p.accent} /></View>
          <Text style={{ color: p.text, fontSize: 14, fontWeight: '800' }}>{kind === 'all' ? 'كل أنواع المتاجر' : STORE_KINDS.find((k) => k.key === kind)?.plural}</Text>
        </View>
        <Sym ios="chevron.down" android="expand_more" size={19} color={theme === 'dark' ? LIME : p.accent} />
      </Pressable>
    </> : <View style={{ height: 8 }} />}
    {!stores ? (loading ? <View style={{ gap: 12 }}>{[0, 1].map((i) => <View key={i} style={{ height: 190, borderRadius: 22, backgroundColor: p.raised, opacity: 0.6 }} />)}</View>
      : <View style={{ padding: 20, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: p.border, alignItems: 'center', gap: 10 }}>
          <Text style={{ color: p.muted, fontSize: 13.5, lineHeight: 22, textAlign: 'center' }}>{online ? 'ما قدرنا نحمّل المتاجر. جرّب مرة ثانية.' : 'تحتاج اتصال لتحميل المتاجر أول مرة.'}</Text>
          <Pressable onPress={onRefresh} accessibilityRole="button" style={{ height: 42, paddingHorizontal: 18, borderRadius: 13, backgroundColor: LIME, justifyContent: 'center' }}><Text style={{ color: INK, fontSize: 14, fontWeight: '900' }}>إعادة المحاولة</Text></Pressable></View>)
      : <>
        {failed ? <Text style={{ color: p.muted, fontSize: 11.5, marginBottom: 4 }}>ما قدرنا نحدّث المتاجر هلأ. عم نعرض آخر نسخة.</Text> : null}
        <Text style={{ color: p.muted, fontSize: 12, fontWeight: '700', marginTop: 10 }}>{list.length} {list.length === 1 ? 'محل' : 'محلات'}</Text>
        {list.length === 0 ? <View style={{ padding: 20, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: p.border }}><Text style={{ color: p.muted, fontSize: 13.5, lineHeight: 22, textAlign: 'center' }}>{stores.length ? 'ما لقينا محل بهالاسم. جرّب كلمة تانية، أو اطلب من أي مكان من الرئيسية.' : 'المتاجر قريباً. ترقبوا محلات شريكة بعروضها.'}</Text></View>
          : list.map((store) => <StoreCard key={store.id} store={store} p={p} theme={theme} now={now} onPress={() => onOpenStore(store.id)} />)}
        <Pressable onPress={onAnywhere} accessibilityRole="button" style={{ marginTop: 14, padding: 14, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: p.border, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 21 }}>🛵</Text></View>
          <View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 14, fontWeight: '900' }}>مو لاقي محلك؟ اطلب من أي مكان</Text><Text style={{ color: p.muted, fontSize: 11.5, lineHeight: 18 }}>اكتب طلبك وسمّي المحل، والسائق بيشتريه لعندك.</Text></View>
        </Pressable>
      </>}
    <Modal visible={filterOpen} transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => setFilterOpen(false)}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: p.scrim }}>
        <Pressable onPress={() => setFilterOpen(false)} accessibilityRole="button" accessibilityLabel="إغلاق الفلترة" style={{ ...StyleSheet.absoluteFill }} />
        <View accessibilityViewIsModal style={{ backgroundColor: p.sheet, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: p.border, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 26, maxHeight: '78%' }}>
          <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: p.border, alignSelf: 'center', marginBottom: 12 }} />
          <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
            <Text accessibilityRole="header" style={{ color: p.text, fontSize: 20, fontWeight: '900', textAlign: 'right' }}>فلترة المتاجر</Text>
            <Pressable onPress={() => setFilterOpen(false)} accessibilityRole="button" accessibilityLabel="إغلاق" style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Sym ios="xmark" android="close" size={18} color={p.muted} /></Pressable>
          </View>
          <Text style={{ color: p.muted, fontSize: 12.5, textAlign: 'right', marginBottom: 14 }}>اختار نوع المحل اللي بدك تتسوق منه</Text>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 8 }}>
            {filterOptions.map((option) => {
              const selected = draftKind === option.key;
              const icon = FILTER_KIND_ICON[option.key];
              return <Pressable key={option.key} onPress={() => setDraftKind(option.key)} accessibilityRole="radio" accessibilityState={{ selected }} style={{ width: '48%', minHeight: 50, paddingHorizontal: 9, borderRadius: 14, borderWidth: 1, borderColor: selected ? LIME : p.border, backgroundColor: selected ? LIME : p.field, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <View style={{ width: 27, height: 27, borderRadius: 9, backgroundColor: selected ? 'rgba(11,20,17,0.10)' : p.raised, alignItems: 'center', justifyContent: 'center' }}><SymbolView name={{ ...icon, web: icon.android }} tintColor={selected ? INK : theme === 'dark' ? LIME : p.accent} size={16} /></View>
                <Text numberOfLines={1} style={{ flex: 1, color: selected ? INK : p.text, fontSize: 12.5, fontWeight: selected ? '900' : '800', textAlign: 'right' }}>{option.label}</Text>
                <Text style={{ color: selected ? '#25381A' : p.muted, fontSize: 11, fontWeight: '800' }}>{option.count}</Text>
              </Pressable>;
            })}
          </ScrollView>
          <Pressable onPress={() => { setKind(draftKind); setFilterOpen(false); }} accessibilityRole="button" style={{ minHeight: 50, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: LIME, marginTop: 8 }}><Text style={{ color: INK, fontSize: 15, fontWeight: '900' }}>عرض المتاجر</Text></Pressable>
          <Pressable onPress={() => { setDraftKind('all'); setKind('all'); setFilterOpen(false); }} accessibilityRole="button" style={{ minHeight: 40, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.muted, fontSize: 12.5, fontWeight: '800' }}>مسح الفلتر</Text></Pressable>
        </View>
      </View>
    </Modal>
  </View>;
}

function Cover({ store, height, now, children }: { store: Store; height: number; now: Date; children?: React.ReactNode }) {
  const tone = TONE[store.tone]; const art = ART[store.kind]; const open = acceptsOrders(store, now);
  return <View style={{ height, overflow: 'hidden', backgroundColor: tone.bg, filter: open ? undefined : [{ saturate: 0.45 }, { brightness: 0.85 }] }}>
    {store.coverUri ? <>
      <Image source={{ uri: store.coverUri }} cachePolicy="memory-disk" contentFit="cover" transition={150} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} accessibilityLabel={`صورة ${store.name}`} />
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 56, backgroundColor: 'rgba(0,0,0,0.18)' }} />
    </> : <>
    <View style={{ position: 'absolute', left: -40, bottom: -70, width: 230, height: 230, borderRadius: 115, backgroundColor: tone.soft }} />
    <Text style={{ position: 'absolute', left: 22, bottom: -4, fontSize: height > 130 ? 100 : 74, transform: [{ rotate: '-10deg' }] }}>{art[0]}</Text>
    <Text style={{ position: 'absolute', left: height > 130 ? 140 : 104, top: height > 130 ? 38 : 14, fontSize: height > 130 ? 50 : 38, opacity: 0.85, transform: [{ rotate: '12deg' }] }}>{art[1]}</Text>
    <Text style={{ position: 'absolute', left: height > 130 ? 210 : 150, bottom: height > 130 ? 26 : 10, fontSize: height > 130 ? 36 : 28, opacity: 0.6, transform: [{ rotate: '-6deg' }] }}>{art[2]}</Text>
    </>}
    {children}
  </View>;
}
/** The store's name with a back button, shown at the top of the screen once its cover has scrolled away (new look). */
const NAME_BAR = 46;
function StickyStoreName({ store, p, theme, onBack }: { store: Store; p: Palette; theme: Theme; onBack: () => void }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.timing(t, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [t]);
  return <Animated.View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10, height: 38, paddingHorizontal: 22, opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }] }}>
    <Pressable onPress={onBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="رجوع إلى المتاجر" style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Sym ios="arrow.right" android="arrow_forward" size={19} color={p.text} /></Pressable>
    <Logo store={store} size={32} p={p} theme={theme} border={0} />
    <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: p.text, fontSize: 15.5, fontWeight: '900', textAlign: 'right' }}>{store.name}</Text>
  </Animated.View>;
}
function StatusPill({ store, now, left = 10, top = 10 }: { store: Store; now: Date; left?: number; top?: number }) {
  const open = isOpenNow(store, now); const paused = isPaused(store, now);
  return <View style={{ position: 'absolute', left, top, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: 'rgba(11,20,17,0.78)' }}>
    <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: paused ? '#F5C268' : open ? '#52D5A0' : '#FF8A8A' }} />
    <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>{paused ? '⏸️ معلّق مؤقتاً' : open ? 'مفتوح الآن' : `مغلق · ${opensLabel(store)}`}</Text>
  </View>;
}
function Logo({ store, size, p, theme, border }: { store: Store; size: number; p: Palette; theme: Theme; border: number }) {
  return <View style={{ width: size, height: size, borderRadius: size * 0.3, borderWidth: border, borderColor: p.bg, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
    <Mark store={store} size={size * 0.5} color={theme === 'dark' ? LIME : p.accent} /></View>;
}

/** The store's logo (or its icon when it has no logo) in a small rounded tile, for the order banner on the home page. */
export function StoreLogoBadge({ store, theme, size = 40 }: { store: Store; theme: Theme; size?: number }) {
  const p = palettes[theme];
  return <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: p.surface, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
    <Mark store={store} size={size * 0.55} color={theme === 'dark' ? LIME : p.accent} /></View>;
}

function StoreCard({ store, p, theme, now, onPress }: { store: Store; p: Palette; theme: Theme; now: Date; onPress: () => void }) {
  const n = activeOffers(store, now).length;
  const living = useLivingLook();
  return <Springy on={living} onPressIn={rememberStoreTap} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${store.name}، ${kindLabel(store.kind)}`} style={{ marginTop: 12, borderRadius: 22, overflow: 'hidden', backgroundColor: p.surface, borderWidth: 1, borderColor: p.border }}>
    <Cover store={store} height={118} now={now}>
      {n || store.sale ? <View style={{ position: 'absolute', right: 10, top: 10, flexDirection: 'row', gap: 6 }}>
        {n ? <View style={{ paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: INK, justifyContent: 'center' }}><Text style={{ color: LIME, fontSize: 11.5, fontWeight: '900' }}>🎁 {n} {offersNoun(n)}</Text></View> : null}
        {store.sale ? <View style={{ paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: SALE, justifyContent: 'center' }}><Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '900' }}>تخفيضات</Text></View> : null}
      </View> : null}
      <StatusPill store={store} now={now} />
    </Cover>
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 11, paddingHorizontal: 14, marginTop: -22 }}>
      <Logo store={store} size={52} p={p} theme={theme} border={3} />
      <View style={{ flex: 1, minWidth: 0, paddingTop: 26 }}>
        <Text numberOfLines={1} style={{ color: p.text, fontSize: 16.5, fontWeight: '900' }}>{store.name}</Text>
        <Text numberOfLines={1} style={{ color: p.muted, fontSize: 11.5 }}>{kindLabel(store.kind)} · {store.area}</Text>
      </View>
    </View>
    {store.tags.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 14 }}>{store.tags.slice(0, 4).map((tag) => <View key={tag} style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 11, backgroundColor: p.raised }}><Text style={{ color: p.muted, fontSize: 11, fontWeight: '700' }}>{tag}</Text></View>)}</View> : <View style={{ height: 14 }} />}
  </Springy>;
}

// ---------------------------------------------------------------- one store
function Ribbon({ store, count, onPress }: { store: Store; count: number; onPress: () => void }) {
  const reduce = useReduceMotion();
  const [swing] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) { swing.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(swing, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(swing, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [reduce, swing]);
  // dark ribbon with lime text on light covers; lime ribbon on the dark cover so it always stands out
  const bg = store.tone === 'dark' ? LIME : INK; const fg = store.tone === 'dark' ? INK : LIME;
  const rotate = swing.interpolate({ inputRange: [0, 1], outputRange: ['-3deg', '3deg'] });
  return <Animated.View style={{ position: 'absolute', left: 16, top: 0, zIndex: 4, transformOrigin: 'top', transform: [{ rotate }] }}>
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${count} ${offersNoun(count)} عند المحل، اضغط لتشوفها`}>
      <View style={{ width: 64, height: 78, backgroundColor: bg, alignItems: 'center', paddingTop: 10 }}>
        <Text style={{ fontSize: 22 }}>🎁</Text>
        <Text style={{ color: fg, fontSize: 24, lineHeight: 28, fontWeight: '900' }}>{count}</Text>
        <Text style={{ color: fg, fontSize: 11.5, lineHeight: 14, fontWeight: '900' }}>{offersNoun(count)}</Text>
      </View>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: 0, height: 0, borderTopWidth: 14, borderRightWidth: 32, borderTopColor: bg, borderRightColor: 'transparent' }} />
        <View style={{ width: 0, height: 0, borderTopWidth: 14, borderLeftWidth: 32, borderTopColor: bg, borderLeftColor: 'transparent' }} />
      </View>
    </Pressable>
  </Animated.View>;
}

type StoreItem = Store['items'][number];
/** One menu row. Memoized so tapping «+» on a row redraws only that row instead of the whole menu. */
const StoreItemRow = memo(function StoreItemRow({ item, store, open, now, offers, cart, lines, picked, flashing, flash, registerRow, setPickId, onAddLine, p, theme, living = false }: { living?: boolean; item: StoreItem; store: Store; open: boolean; now: Date; offers: StoreOffer[]; cart: Cart; lines: StoreLine[]; picked: boolean; flashing: boolean; flash: Animated.Value; registerRow: (id: string, node: View | null) => void; setPickId: (id: string | null) => void; onAddLine: FlowProps['onAddLine']; p: Palette; theme: Theme }) {
  const out = isSoldOut(item, now); const can = open && !out;
  const q = cart[item.id] ?? 0; const perks = offers.filter((offer) => offer.itemId === item.id);
  const sale = !out && item.fixedPriceMinor != null && item.oldPriceMinor != null;
  const picking = picked && can;
  const mine = lines.filter((line) => line.itemId === item.id);
  const tile = useRef<ComponentRef<typeof View> | null>(null);
  const fly = () => { if (living) flyToBasket(tile.current, item.emoji, item.imageUri ?? null); };
  return <Animated.View key={item.id} ref={(node) => registerRow(item.id, node as unknown as View | null)} collapsable={false} style={{ borderBottomWidth: 1, borderBottomColor: p.divider, paddingVertical: 12, opacity: out ? 0.5 : 1, backgroundColor: flashing ? flash.interpolate({ inputRange: [0, 1], outputRange: ['rgba(183,255,48,0)', 'rgba(183,255,48,0.18)'] }) : 'transparent' }}>
    <Pressable disabled={!can} onPress={() => setPickId(picking ? null : item.id)} accessible={false} android_ripple={{ color: 'rgba(183,255,48,0.12)' }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View ref={tile} collapsable={false} style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <Text style={{ fontSize: 33 }}>{item.emoji}</Text>
        {item.imageSource || item.imageUri ? <StoreItemPhoto key={item.imageUri ?? item.name} uri={item.imageUri} source={item.imageSource} /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><Text style={{ color: p.text, fontSize: 14.5, fontWeight: '800', flexShrink: 1 }}>{item.name}</Text>{sale ? <View style={{ paddingHorizontal: 8, height: 20, borderRadius: 10, backgroundColor: SALE, justifyContent: 'center' }}><Text style={{ color: '#FFFFFF', fontSize: 10.5, fontWeight: '900' }}>عرض</Text></View> : null}</View><Text accessibilityLabel={sale ? `${amountLabel(item.fixedPriceMinor!)} بدل ${amountLabel(item.oldPriceMinor!)}، ${item.unit}` : undefined} style={{ color: out ? '#FF8A8A' : p.muted, fontSize: 11.5, lineHeight: 18, fontWeight: out ? '800' : '400' }}>{out ? 'غير متوفر حالياً' : sale ? <><Text style={{ color: theme === 'dark' ? LIME : p.accent, fontWeight: '900', fontSize: 12.5 }}>{amountLabel(item.fixedPriceMinor!)}</Text>{'  '}<Text style={{ textDecorationLine: 'line-through' }}>{amountLabel(item.oldPriceMinor!)}</Text>{` · ${item.unit}${item.description ? ` · ${item.description}` : ''}`}</> : item.fixedPriceMinor != null ? `${amountLabel(item.fixedPriceMinor)} · ${item.unit}${item.description ? ` · ${item.description}` : ''}` : `بالوزن أو بالمبلغ${item.description ? ` · ${item.description}` : ''}`}</Text></View>
      <Pressable disabled={!can} onPress={() => setPickId(picking ? null : item.id)} android_ripple={{ color: 'rgba(11,20,17,0.35)', radius: 26 }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityState={{ expanded: picking }} accessibilityLabel={picking ? `إغلاق خيارات ${item.name}` : `إضافة ${item.name}`} style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center', opacity: can ? 1 : 0.35 }}><Text style={{ color: INK, fontSize: 20, fontWeight: '900', lineHeight: 22, transform: [{ rotate: picking ? '45deg' : '0deg' }] }}>+</Text></Pressable>
    </Pressable>
    {mine.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>{mine.map((line) => <View key={line.id} style={{ alignSelf: 'flex-start', paddingHorizontal: 11, paddingVertical: 4, borderRadius: 11, backgroundColor: p.tint }}><Text style={{ color: theme === 'dark' ? LIME : '#405D1B', fontSize: 11.5, fontWeight: '800' }}>{line.mode === 'request' ? 'طلب خاص' : line.mode === 'fixed' ? `${line.qty} ×` : line.mode === 'amount' ? 'بمبلغ' : 'بالوزن'} {line.mode === 'request' ? '' : lineValueLabel(line)}</Text></View>)}</View> : null}
    {picking ? item.fixedPriceMinor ? <FixedPricePicker item={item} price={item.fixedPriceMinor} p={p} theme={theme} onAdd={(qty) => { onAddLine(store, item.id, 'fixed', item.fixedPriceMinor!, qty); fly(); setPickId(null); }} /> : <ItemPicker item={item} p={p} theme={theme} onAdd={(mode, value, qty) => { onAddLine(store, item.id, mode, value, qty); fly(); setPickId(null); }} /> : null}
    {perks.map((offer) => { const line = perkText(item, offer, cart); return <PerkLine key={offer.id} offer={offer} text={line.text} earned={line.earned} have={Math.min(q, offer.need)} p={p} theme={theme} />; })}
  </Animated.View>;
}, (prev, next) => {
  // A row only shows its own item's quantity and lines: adding something else in the store no longer
  // re-renders every row of a long menu.
  for (const key of Object.keys(next) as (keyof typeof next)[]) {
    if (key === 'cart' || key === 'lines') continue;
    if (prev[key] !== next[key]) return false;
  }
  const id = next.item.id;
  if ((prev.cart[id] ?? 0) !== (next.cart[id] ?? 0)) return false;
  const before = prev.lines.filter((line) => line.itemId === id);
  const after = next.lines.filter((line) => line.itemId === id);
  return before.length === after.length && before.every((line, index) => line === after[index]);
});

function StorePage({ store, theme, online, lines, onAddLine, onAddCustomLine, onOpenStore, onLoadItems, scrollRef, focusItemId }: FlowProps & { store: Store }) {
  const p = palettes[theme];
  // the menu arrives with the store page (saved copy first, then the server when it is older than a few minutes)
  useEffect(() => { onLoadItems?.(store.id); }, [onLoadItems, store.id]);
  const menuPending = store.itemsReady === false;
  const cart = useMemo(() => qtyByItem(lines), [lines]);
  const isFixedMenu = isFixedMenuStore(store.kind);
  const [pickId, setPickId] = useState<string | null>(null);
  const now = useClock();
  const [tab, setTab] = useState<'menu' | 'info'>('menu');
  const [sheet, setSheet] = useState(false);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [customOpen, setCustomOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  // Mount only the first rows so the store opens instantly; the rest follow right after the transition.
  // Items drawn so far: 8 for the first paint, 40 right after, then 40 more each time the customer
  // scrolls near the end (a shop with hundreds of items used to draw all of them at once).
  const [renderLimit, setRenderLimit] = useState(8);
  const [flash] = useState(() => new Animated.Value(0));
  const rowRefs = useRef<Record<string, View | null>>({});
  const registerRow = useCallback((id: string, node: View | null) => { rowRefs.current[id] = node; }, []);
  // The basket's add function changes on every render of the parent; rows get one stable function
  // that always calls the latest one, so the memoized rows can skip re-rendering.
  const addLineRef = useRef(onAddLine);
  useEffect(() => { addLineRef.current = onAddLine; }, [onAddLine]);
  const addLine = useCallback<FlowProps['onAddLine']>((...args) => addLineRef.current(...args), []);
  const searchRowRef = useRef<ComponentRef<typeof View> | null>(null);
  const hoursOpen = isOpenNow(store, now); const paused = isPaused(store, now); const open = hoursOpen && !paused;
  const offers = useMemo(() => activeOffers(store, now), [store, now]);
  const swipeDisabled = keyboardOpen || customOpen || sheet || pickId !== null;
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const finishTabSwipe = (x: number, y: number) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || swipeDisabled) return;
    const dx = x - start.x;
    const dy = y - start.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
    if (dx < 0) {
      if (tab === 'menu') setTab('info');
      return;
    }
    if (tab === 'info') setTab('menu');
    else onOpenStore(null);
  };
  const captureHorizontalSwipe = (x: number, y: number) => {
    const start = touchStart.current;
    if (!start || swipeDisabled) return false;
    const dx = x - start.x;
    const dy = y - start.y;
    return Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy) * 1.25;
  };
  const normalizedQuery = normalizeArabic(query);
  const groups = useMemo(() => groupItems(store.items.filter((item) => !isSoldOut(item, now))).map((group) => ({ ...group, items: group.items.filter((item) => (!isFixedMenu || item.fixedPriceMinor != null) && (!normalizedQuery || normalizeArabic(item.name).includes(normalizedQuery))) })).filter((group) => group.items.length > 0), [isFixedMenu, normalizedQuery, now, store.items]);
  const fullRender = !!normalizedQuery || !!focusItemId;
  const totalShownItems = useMemo(() => groups.reduce((sum, group) => sum + group.items.length, 0), [groups]);
  const shownGroups = useMemo(() => {
    if (fullRender) return groups;
    let left = renderLimit;
    return groups.map((group) => { const items = group.items.slice(0, Math.max(0, left)); left -= items.length; return { ...group, items }; }).filter((group) => group.items.length > 0);
  }, [fullRender, groups, renderLimit]);
  const itemsHidden = fullRender ? 0 : Math.max(0, totalShownItems - renderLimit);
  const showMoreItems = useCallback(() => setRenderLimit((count) => Math.max(count, 40) + 40), []);
  useOnScrollEnd(showMoreItems, itemsHidden > 0 && tab !== 'info');
  const reduce = useReduceMotion();

  // The new look («الشكل الحيّ»): the page grows in from where the store was tapped, the store's name
  // stays at the top, and the first rows arrive one after the other. Nothing here works per scroll frame.
  const living = useLivingLook();
  const [enter] = useState(() => new Animated.Value(living ? 0 : 1));
  const [origin] = useState(() => `${Math.round(Math.max(20, lastStoreTap.x - 22))}px ${Math.round(Math.min(420, Math.max(40, lastStoreTap.y - 110)))}px`);
  useEffect(() => {
    if (!living) { enter.setValue(1); return; }
    const animation = Animated.timing(enter, { toValue: 1, duration: reduce ? 1 : 220, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [enter, living, reduce]);
  const [pastCover, setPastCover] = useState(false);
  const nameBar = living ? NAME_BAR : 0;
  const backRef = useRef(onOpenStore);
  useEffect(() => { backRef.current = onOpenStore; }, [onOpenStore]);
  const backToStores = useCallback(() => backRef.current(null), []);
  const [riseIds, setRiseIds] = useState<string[] | null>(null);
  if (living && riseIds === null && !menuPending && groups.length > 0) setRiseIds(groups.flatMap((group) => group.items).slice(0, 8).map((item) => item.id));

  // The category bar: a row of the menu's sections under the search. Once the customer scrolls past it,
  // the same row stays at the top of the screen and marks the section on screen; a tap scrolls to a section.
  // Positions are kept in page coordinates: the menu's top in the page's ScrollView plus each part's y in the menu.
  const showSections = tab === 'menu' && !menuPending && groups.length >= 2;
  const stickySlot = useStickySlot();
  const menuRef = useRef<ComponentRef<typeof View> | null>(null);
  const menuTop = useRef<number | null>(null);
  const chipsRow = useRef({ y: 0, height: 0 });
  const sectionTops = useRef<Record<string, number>>({});
  const viewport = useRef({ y: 0, height: 0, content: 0 });
  const pickedUntil = useRef(0);
  const [spy, setSpy] = useState<{ stuck: boolean; active: string | null }>({ stuck: false, active: null });
  const measureMenu = useCallback(() => {
    const node = menuRef.current;
    const inner = (scrollRef?.current as unknown as { getInnerViewRef?: () => View | null } | null)?.getInnerViewRef?.();
    if (!node || !inner) return;
    (node as unknown as { measureLayout: (to: unknown, ok: (x: number, y: number) => void, fail: () => void) => void }).measureLayout(inner, (_x, y) => { menuTop.current = y; }, () => undefined);
  }, [scrollRef]);
  const updateSpy = useCallback(() => {
    const top = menuTop.current;
    if (top == null || !showSections) { setSpy((current) => current.stuck || current.active ? { stuck: false, active: null } : current); return; }
    const { y, height, content } = viewport.current;
    const stuck = y > top + chipsRow.current.y - nameBar;
    setSpy((current) => {
      let active = current.active;
      if (Date.now() >= pickedUntil.current) {
        const line = y + chipsRow.current.height + 17 + 8 + nameBar;
        const drawn = shownGroups.filter((group) => sectionTops.current[group.category] != null);
        active = drawn[0]?.category ?? null;
        for (const group of drawn) if (top + sectionTops.current[group.category] <= line) active = group.category;
        if (content > 0 && y + height >= content - 4 && itemsHidden === 0 && drawn.length) active = drawn[drawn.length - 1].category;
      }
      return current.stuck === stuck && current.active === active ? current : { stuck, active };
    });
  }, [itemsHidden, nameBar, showSections, shownGroups]);
  useScrollPosition((event) => {
    viewport.current = { y: event.contentOffset.y, height: event.layoutMeasurement.height, content: event.contentSize.height };
    if (living) {
      const past = event.contentOffset.y > 150;
      setPastCover((current) => current === past ? current : past);
    }
    updateSpy();
  }, showSections || living);
  const onSectionLayout = useCallback((category: string, event: LayoutChangeEvent) => { sectionTops.current[category] = event.nativeEvent.layout.y; }, []);
  const goToSection = (category: string) => {
    const start = groups.findIndex((group) => group.category === category);
    if (start < 0) return;
    const before = groups.slice(0, start).reduce((sum, group) => sum + group.items.length, 0);
    setRenderLimit((count) => Math.max(count, before + groups[start].items.length + 20));
    pickedUntil.current = Date.now() + 900;
    setSpy((current) => ({ ...current, active: category }));
    measureMenu();
    setTimeout(() => {
      const top = menuTop.current; const sectionTop = sectionTops.current[category];
      if (top == null || sectionTop == null) return;
      pickedUntil.current = Date.now() + 700;
      scrollRef?.current?.scrollTo({ y: Math.max(0, top + sectionTop - (chipsRow.current.height + 17 + nameBar) + 1), animated: !reduce });
    }, 120);
  };
  const goToSectionRef = useRef(goToSection);
  useEffect(() => { goToSectionRef.current = goToSection; });
  const pickSection = useCallback((category: string) => goToSectionRef.current(category), []);
  const sectionChips = useMemo(() => groups.map((group) => ({ category: group.category, count: group.items.length })), [groups]);
  useEffect(() => {
    if (!stickySlot) return;
    const chipsOn = showSections && spy.stuck;
    const nameOn = living && pastCover;
    if (!chipsOn && !nameOn) { stickySlot.set(null); return; }
    stickySlot.set(<View style={{ backgroundColor: p.bg, borderBottomWidth: 1, borderBottomColor: p.border, paddingVertical: 8, gap: 8, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6 }}>
      {nameOn ? <View style={{ width: '100%', maxWidth: 520, alignSelf: 'center' }}><StickyStoreName store={store} p={p} theme={theme} onBack={backToStores} /></View> : null}
      {chipsOn ? <View style={{ width: '100%', maxWidth: 520, alignSelf: 'center' }}><SectionChips chips={sectionChips} active={spy.active} onPick={pickSection} p={p} /></View> : null}
    </View>);
  }, [backToStores, living, p, pastCover, pickSection, sectionChips, showSections, spy.active, spy.stuck, stickySlot, store, theme]);
  useEffect(() => () => stickySlot?.set(null), [stickySlot]);

  useEffect(() => {
    const timer = setTimeout(() => setRenderLimit((count) => Math.max(count, 40)), 250);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const goToItem = (itemId: string) => {
    setSheet(false); setTab('menu'); setFlashId(itemId);
    // draw the menu down to that item (and a few after it) so the scroll can reach it
    const index = groups.flatMap((group) => group.items).findIndex((item) => item.id === itemId);
    setRenderLimit((count) => index < 0 ? Number.MAX_SAFE_INTEGER : Math.max(count, index + 20));
    flash.setValue(1); Animated.timing(flash, { toValue: 0, duration: reduce ? 400 : 1500, useNativeDriver: false }).start(() => setFlashId(null));
    setTimeout(() => {
      const node = rowRefs.current[itemId]; const inner = (scrollRef?.current as unknown as { getInnerViewRef?: () => View | null } | null)?.getInnerViewRef?.();
      if (!node || !inner) return;
      (node as unknown as { measureLayout: (to: unknown, ok: (x: number, y: number) => void, fail: () => void) => void }).measureLayout(inner, (_x, y) => scrollRef?.current?.scrollTo({ y: Math.max(0, y - 140), animated: true }), () => undefined);
    }, 260);
  };
  const revealSearchAboveKeyboard = () => {
    if (Platform.OS === 'web') return;
    setTimeout(() => {
      const node = searchRowRef.current;
      const inner = (scrollRef?.current as unknown as { getInnerViewRef?: () => View | null } | null)?.getInnerViewRef?.();
      if (!node || !inner) return;
      (node as unknown as { measureLayout: (to: unknown, ok: (x: number, y: number) => void, fail: () => void) => void }).measureLayout(inner, (_x, y) => scrollRef?.current?.scrollTo({ y: Math.max(0, y - 24), animated: true }), () => undefined);
    }, 300);
  };
  // Opened on an item from outside (the home page's «خصم» card): wait until the menu holds it, then go to it once.
  const focusReady = !!focusItemId && store.items.some((item) => item.id === focusItemId);
  useEffect(() => { if (focusItemId && focusReady) goToItem(focusItemId); }, [focusItemId, focusReady]); // eslint-disable-line react-hooks/exhaustive-deps

  return <Animated.View
    style={living ? { direction: 'rtl', transformOrigin: origin, opacity: enter.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.35, 1, 1] }), transform: [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] } : { direction: 'rtl' }}
    onTouchStart={(event) => {
      const touch = event.nativeEvent.touches[0];
      touchStart.current = touch ? { x: touch.pageX, y: touch.pageY } : null;
    }}
    onMoveShouldSetResponderCapture={(event) => captureHorizontalSwipe(event.nativeEvent.pageX, event.nativeEvent.pageY)}
    onResponderRelease={(event) => {
      finishTabSwipe(event.nativeEvent.pageX, event.nativeEvent.pageY);
    }}
    onResponderTerminate={() => { touchStart.current = null; }}
  >
    <View style={{ marginHorizontal: -22, marginTop: -12 }}>
      <Cover store={store} height={176} now={now}>
        <Pressable onPress={() => onOpenStore(null)} accessibilityRole="button" accessibilityLabel="رجوع إلى المتاجر" style={{ position: 'absolute', right: 16, top: 12, zIndex: 5, width: 40, height: 40, borderRadius: 13, backgroundColor: 'rgba(11,20,17,0.78)', alignItems: 'center', justifyContent: 'center' }}><Sym ios="arrow.right" android="arrow_forward" size={21} color="#FFFFFF" /></Pressable>
        <StatusPill store={store} now={now} left={offers.length ? 96 : 10} top={12} />
      </Cover>
      {offers.length ? <Ribbon store={store} count={offers.length} onPress={() => setSheet(true)} /> : null}
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: -37 }}>
      <Logo store={store} size={74} p={p} theme={theme} border={4} />
      <View style={{ flex: 1, minWidth: 0, paddingTop: 44 }}><Text style={{ color: p.text, fontSize: 22, fontWeight: '900' }}>{store.name}</Text><Text style={{ color: p.muted, fontSize: 12.5 }}>{kindLabel(store.kind)}</Text></View>
    </View>
    <View style={{ flexDirection: 'row', gap: 6, marginTop: 12 }}>
      {[
        { key: 'location', label: `📍 ${store.area}`, flex: 1.9 },
        { key: 'hours', label: `🕐 ${hoursLabel(store)}`, flex: 1.3 },
        { key: 'payment', label: '💵 كاش', flex: 0.8 },
      ].map((chip) => <View key={chip.key} style={{ flex: chip.flex, minWidth: 0, paddingHorizontal: 6, paddingVertical: 6, borderRadius: 12, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center' }}><Text numberOfLines={1} ellipsizeMode="tail" style={{ color: p.text, fontSize: 10.5, fontWeight: '700', textAlign: 'center' }}>{chip.label}</Text></View>)}
    </View>
    {paused ? <View accessibilityRole="alert" style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(245,194,104,0.45)', backgroundColor: 'rgba(245,194,104,0.12)' }}><Text style={{ fontSize: 22 }}>⏸️</Text><Text style={{ flex: 1, color: theme === 'dark' ? '#F5D9A0' : '#6B4600', fontSize: 12.5, lineHeight: 20 }}>المحل موقّف استقبال الطلبات مؤقتاً {pauseEndLabel(store.pausedUntil, now)}. فيك تشوف الأصناف، بس الطلب برجع لما يرجع يستقبل.</Text></View>
      : !hoursOpen ? <View style={{ marginTop: 12, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,138,138,0.35)', backgroundColor: 'rgba(255,138,138,0.1)' }}><Text style={{ color: theme === 'dark' ? '#FFC4C4' : '#8A2B1F', fontSize: 12.5, lineHeight: 20 }}>المحل مغلق هلأ و{opensLabel(store)}. فيك تشوف الأصناف، بس الطلب بيفتح وقت الدوام.</Text></View> : null}
    {!online ? <Text style={{ color: p.muted, fontSize: 11.5, marginTop: 10 }}>ما في اتصال: عم نعرض آخر نسخة من المحل.</Text> : null}
    <View style={{ flexDirection: 'row', gap: 6, marginTop: 14, padding: 4, borderRadius: 15, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface }}>
      {([['menu', 'الأصناف'], ['info', 'معلومات']] as const).map(([key, label]) => <Pressable key={key} onPress={() => setTab(key)} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} style={{ flex: 1, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === key ? LIME : 'transparent' }}>
        <Text style={{ color: tab === key ? INK : p.muted, fontSize: 13.5, fontWeight: '800' }}>{label}</Text></Pressable>)}
    </View>
    <View ref={menuRef} onLayout={() => { measureMenu(); setTimeout(updateSpy, 0); }} style={tab === 'menu' ? undefined : { display: 'none' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }}>
        <View ref={searchRowRef} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9, height: 46, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface }}>
          <Sym ios="magnifyingglass" android="search" size={19} color={p.muted} />
          <TextInput value={query} onFocus={revealSearchAboveKeyboard} onChangeText={(value) => { setQuery(value); if (customOpen && normalizeArabic(value) !== normalizedQuery) setCustomOpen(false); }} placeholder="دوّر على صنف بالمحل" placeholderTextColor={p.muted} accessibilityLabel="بحث عن صنف في المحل" style={{ flex: 1, minWidth: 0, color: p.text, fontSize: 14, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl', paddingVertical: 0 }} />
          {query ? <Pressable onPress={() => { setQuery(''); setCustomOpen(false); }} hitSlop={8} accessibilityRole="button" accessibilityLabel="مسح البحث"><Sym ios="xmark.circle.fill" android="close" size={19} color={p.muted} /></Pressable> : null}
        </View>
        <Pressable disabled={!open} onPress={() => { Keyboard.dismiss(); setCustomOpen((current) => !current); }} accessibilityRole="button" accessibilityLabel={isFixedMenu ? 'إرسال طلب خاص للمحل' : 'اطلب صنفاً كتابة'} style={{ minWidth: 112, minHeight: 46, paddingHorizontal: 10, borderRadius: 14, backgroundColor: open ? LIME : p.raised, alignItems: 'center', justifyContent: 'center', opacity: open ? 1 : 0.55 }}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={{ color: open ? INK : p.muted, fontSize: 12.5, fontWeight: '900' }}>{isFixedMenu ? '＋ طلب خاص' : '✍ اطلب كتابة'}</Text>
        </Pressable>
      </View>
      {showSections ? <View onLayout={(event) => { chipsRow.current = { y: event.nativeEvent.layout.y, height: event.nativeEvent.layout.height }; }} style={{ marginTop: 10, opacity: spy.stuck ? 0 : 1 }}>
        <SectionChips chips={sectionChips} active={spy.active ?? sectionChips[0]?.category ?? null} onPick={pickSection} p={p} />
      </View> : null}
      {customOpen ? <CustomItemForm p={p} theme={theme} restaurant={isFixedMenu} initialName={query.trim()} onCancel={() => setCustomOpen(false)} onAdd={(name, note, mode, value, qty) => { onAddCustomLine(store, name, note, mode, value, qty); setCustomOpen(false); setQuery(''); }} /> : null}
      {menuPending ? (store.itemsFailed
        ? <View style={{ marginTop: 14, padding: 16, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: p.border, gap: 10, alignItems: 'center' }}><Text style={{ color: p.muted, fontSize: 13.5, lineHeight: 22, textAlign: 'center' }}>{online ? 'ما قدرنا نحمّل أصناف المحل.' : 'تحتاج اتصال لتحميل أصناف هالمحل أول مرة.'}</Text><Pressable onPress={() => onLoadItems?.(store.id, true)} accessibilityRole="button" style={{ height: 42, paddingHorizontal: 18, borderRadius: 13, backgroundColor: LIME, justifyContent: 'center' }}><Text style={{ color: INK, fontSize: 14, fontWeight: '900' }}>إعادة المحاولة</Text></Pressable></View>
        : <View accessibilityLabel="عم نحمّل أصناف المحل" style={{ marginTop: 16, gap: 10 }}>{[0, 1, 2, 3].map((i) => <View key={i} style={{ height: 64, borderRadius: 16, backgroundColor: p.raised, opacity: 0.6 }} />)}</View>)
      : groups.length === 0 && !normalizedQuery ? <View style={{ marginTop: 14, padding: 16, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: p.border, gap: 10 }}><Text style={{ color: p.muted, fontSize: 13.5, lineHeight: 22, textAlign: 'center' }}>{isFixedMenu ? 'المنيو قيد التجهيز. فيك تبعت طلبك الخاص من الزر فوق.' : 'ما أضفنا أصنافاً لهالمحل لسا؛ فيك تكتب الصنف اللي بدك ياه من الزر فوق.'}</Text></View>
        : shownGroups.map((group) => <View key={group.category} onLayout={(event) => onSectionLayout(group.category, event)}>
          <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '900', marginTop: 18, marginBottom: 2 }}>{group.category}</Text>
          {group.items.map((item) => {
            const row = <StoreItemRow key={item.id} item={item} store={store} open={open} now={now} offers={offers} cart={cart} lines={lines} picked={pickId === item.id} flashing={flashId === item.id} flash={flash} registerRow={registerRow} setPickId={setPickId} onAddLine={addLine} p={p} theme={theme} living={living} />;
            const order = living && riseIds ? riseIds.indexOf(item.id) : -1;
            return order >= 0 ? <Rise key={item.id} index={order}>{row}</Rise> : row;
          })}
        </View>)}
      {!menuPending && itemsHidden > 0 ? <Pressable onPress={showMoreItems} accessibilityRole="button" style={{ marginTop: 12, minHeight: 46, borderRadius: 15, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontSize: 13.5, fontWeight: '800' }}>عرض باقي الأصناف ({itemsHidden})</Text></Pressable> : null}
      {normalizedQuery && groups.length === 0 ? <View style={{ marginTop: 14, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, gap: 9 }}>
        <Text style={{ color: p.text, fontSize: 13.5, lineHeight: 21, textAlign: 'right' }}>ما لقينا «{query.trim()}» ضمن أصناف {store.name}.</Text>
      </View> : null}
    </View>
    <View style={tab === 'info' ? { marginTop: 6 } : { display: 'none' }}>
      {[['📍', 'الموقع', store.area], ['🕐', 'ساعات العمل', `${hoursLabel(store)}${paused ? ' · معلّق مؤقتاً' : open ? ' · مفتوح الآن' : ' · مغلق الآن'}`], ['💵', 'الدفع', 'كاش عند الاستلام'],
        ['🛵', 'كيف بيوصل طلبك', 'سائق من فريق لَبّيك بيشتري من المحل وبيوصلك. أجرة التوصيل بتحددها الإدارة وبتظهرلك بالتطبيق.'],
        ['🤝', 'العروض', 'باتفاق مع المحل. العرض بينحسب لحاله لما تكمّل الكمية المطلوبة، وبينتهي بتاريخه.']].map(([icon, title, text]) => <View key={title} style={{ flexDirection: 'row', gap: 12, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: p.divider }}>
        <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 19 }}>{icon}</Text></View>
        <View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 13.5, fontWeight: '800' }}>{title}</Text><Text style={{ color: p.muted, fontSize: 12, lineHeight: 20 }}>{text}</Text></View>
      </View>)}
    </View>
    <View style={{ height: 16 }} />
    <OffersSheet visible={sheet} store={store} cart={cart} offers={offers} p={p} now={now} onClose={() => setSheet(false)} onPick={goToItem} />
  </Animated.View>;
}

/** The menu's sections as a row of chips: section name and its item count; the active one is lime and kept in view. */
const SectionChips = memo(function SectionChips({ chips, active, onPick, p }: { chips: { category: string; count: number }[]; active: string | null; onPick: (category: string) => void; p: Palette }) {
  const listRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const chipX = useRef<Record<string, { x: number; width: number }>>({});
  const size = useRef({ view: 0, content: 0 });
  const keepActiveInView = useCallback((animated: boolean) => {
    const chip = active ? chipX.current[active] : undefined;
    const { view, content } = size.current;
    if (!chip || !view || !content || content <= view) return;
    // x from the left edge of the row; the browser counts an RTL row's scroll from its right edge
    const fromLeft = Math.min(content - view, Math.max(0, chip.x + chip.width / 2 - view / 2));
    listRef.current?.scrollTo({ x: Platform.OS === 'web' ? fromLeft - (content - view) : fromLeft, animated });
  }, [active]);
  useEffect(() => { keepActiveInView(true); }, [keepActiveInView]);
  return <ScrollView ref={listRef} horizontal showsHorizontalScrollIndicator={false} style={{ direction: 'rtl', marginHorizontal: -22 }} contentContainerStyle={{ paddingHorizontal: 22, gap: 7 }}
    onLayout={(event) => { size.current.view = event.nativeEvent.layout.width; keepActiveInView(false); }}
    onContentSizeChange={(width) => { size.current.content = width; keepActiveInView(false); }}
    accessibilityRole="tablist" accessibilityLabel="أقسام المحل">
    {chips.map((chip) => {
      const on = chip.category === active;
      return <Pressable key={chip.category} onPress={() => onPick(chip.category)} onLayout={(event) => { chipX.current[chip.category] = { x: event.nativeEvent.layout.x, width: event.nativeEvent.layout.width }; }}
        accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={`${chip.category}، ${chip.count} أصناف`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38, paddingHorizontal: 14, borderRadius: 99, borderWidth: 1, borderColor: on ? LIME : p.border, backgroundColor: on ? LIME : p.surface }}>
        <Text numberOfLines={1} style={{ color: on ? INK : p.text, fontSize: 13, fontWeight: '800' }}>{chip.category}</Text>
        <Text style={{ color: on ? INK : p.muted, opacity: on ? 0.65 : 1, fontSize: 11.5, fontWeight: '700' }}>{chip.count}</Text>
      </Pressable>;
    })}
  </ScrollView>;
});

function CustomItemForm({ p, theme, restaurant, initialName, onCancel, onAdd }: { p: Palette; theme: Theme; restaurant: boolean; initialName: string; onCancel: () => void; onAdd: (name: string, note: string, mode: Exclude<StoreMode, 'fixed'>, value: number, qty: number) => void }) {
  const [name, setName] = useState(initialName);
  const [note, setNote] = useState('');
  const ink = theme === 'dark' ? LIME : '#405D1B';
  return <View style={{ marginTop: 12, padding: 12, borderRadius: 16, backgroundColor: p.surface, borderWidth: 1, borderColor: p.tintLine, gap: 9 }}>
    <Pressable onPress={onCancel} hitSlop={8} accessibilityRole="button" accessibilityLabel="إغلاق" android_ripple={{ color: 'rgba(255,255,255,0.2)', radius: 18 }} style={{ position: 'absolute', top: 8, left: 8, width: 32, height: 32, borderRadius: 11, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}><Text style={{ color: p.text, fontSize: 14, fontWeight: '900' }}>✕</Text></Pressable>
    <Text style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right', paddingLeft: 40 }}>طلب صنف مو موجود</Text>
    <Text style={{ color: p.muted, fontSize: 12, lineHeight: 18, textAlign: 'right' }}>{restaurant ? 'اكتب شو حابب تطلب. السائق بيطلبه من المحل، وسعره بيتحدد عند الشراء.' : 'اكتب اسمه. السائق بيسأل عنه بالمحل، وسعره بيتحدد عند الشراء.'}</Text>
    <TextInput value={name} onChangeText={setName} placeholder="اسم الصنف" placeholderTextColor={p.muted} accessibilityLabel="اسم الصنف المطلوب" maxLength={80} style={{ minHeight: 46, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1, borderColor: p.border, backgroundColor: p.field, color: p.text, fontSize: 14, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl' }} />
    <TextInput value={note} onChangeText={setNote} placeholder="ملاحظة للمحل (اختياري)" placeholderTextColor={p.muted} accessibilityLabel="ملاحظة اختيارية للصنف" maxLength={160} multiline style={{ minHeight: 44, maxHeight: 84, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 13, borderWidth: 1, borderColor: p.border, backgroundColor: p.field, color: p.text, fontSize: 13, fontFamily: 'Tajawal_500Medium', textAlign: 'right', textAlignVertical: 'top', writingDirection: 'rtl' }} />
    {restaurant ? <Pressable disabled={!name.trim()} onPress={() => onAdd(name, note, 'request', 1, 1)} accessibilityRole="button" style={{ minHeight: 46, borderRadius: 14, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center', opacity: name.trim() ? 1 : 0.4 }}><Text style={{ color: INK, fontSize: 14, fontWeight: '900' }}>أضف الطلب الخاص للسلة</Text></Pressable> : <ItemPicker item={{ name: name.trim() || 'الصنف' }} p={p} theme={theme} disabled={!name.trim()} onAdd={(mode, value, qty) => onAdd(name, note, mode, value, qty)} />}
  </View>;
}

function FixedPricePicker({ item, price, p, theme, onAdd }: { item: { name: string; unit: string }; price: number; p: Palette; theme: Theme; onAdd: (qty: number) => void }) {
  const [qty, setQty] = useState(1);
  const total = price * qty;
  const ink = theme === 'dark' ? LIME : '#405D1B';
  return <View style={{ marginTop: 12, padding: 12, borderRadius: 16, backgroundColor: p.surface, borderWidth: 1, borderColor: p.border, gap: 10 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable disabled={qty <= 1} onPress={() => setQty((n) => Math.max(1, n - 1))} accessibilityRole="button" accessibilityLabel={`تقليل عدد ${item.name}`} style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', opacity: qty <= 1 ? 0.4 : 1 }}><Text style={{ color: p.text, fontSize: 21, fontWeight: '900' }}>−</Text></Pressable>
        <Text accessibilityLiveRegion="polite" style={{ minWidth: 22, textAlign: 'center', color: p.text, fontSize: 16, fontWeight: '900' }}>{qty}</Text>
        <Pressable disabled={qty >= MAX_LINE_QTY} onPress={() => setQty((n) => Math.min(MAX_LINE_QTY, n + 1))} accessibilityRole="button" accessibilityLabel={`زيادة عدد ${item.name}`} style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', opacity: qty >= MAX_LINE_QTY ? 0.4 : 1 }}><Text style={{ color: p.text, fontSize: 21, fontWeight: '900' }}>+</Text></Pressable>
      </View>
      <View style={{ alignItems: 'flex-end' }}><Text style={{ color: p.muted, fontSize: 11 }}>سعر {item.unit}</Text><Text style={{ color: ink, fontSize: 14, fontWeight: '900' }}>{amountLabel(price)}</Text></View>
    </View>
    <Pressable onPress={() => onAdd(qty)} accessibilityRole="button" accessibilityLabel={`أضف ${qty} من ${item.name} للسلة، المجموع ${amountLabel(total)}`} style={{ minHeight: 46, borderRadius: 14, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 }}>
      <Text style={{ color: INK, fontSize: 14, fontWeight: '900' }}>أضف للسلة · المجموع {amountLabel(total)}</Text>
    </Pressable>
  </View>;
}

/** The panel that opens under an item: how to order it (weight or amount), the size, and how many. The shop sets prices. */
function ItemPicker({ item, p, theme, disabled = false, onAdd }: { item: { name: string }; p: Palette; theme: Theme; disabled?: boolean; onAdd: (mode: 'amount' | 'weight', value: number, qty: number) => void }) {
  const [mode, setMode] = useState<'amount' | 'weight'>('weight');
  const [value, setValue] = useState<number | null>(500);
  const [custom, setCustom] = useState('');
  // The number field is a real native input, which is slow to mount on cheap phones: it appears only when tapped.
  const [customOpen, setCustomOpen] = useState(false);
  const [qty, setQty] = useState(1);
  const [enter] = useState(() => new Animated.Value(0));
  useEffect(() => { Animated.timing(enter, { toValue: 1, duration: 140, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [enter]);
  const cap = mode === 'amount' ? MAX_AMOUNT : MAX_WEIGHT_GRAMS;
  const ink = theme === 'dark' ? LIME : '#405D1B';
  const switchMode = (next: 'amount' | 'weight') => { setMode(next); setValue(next === 'weight' ? 500 : 50000); setCustom(''); };
  const onCustom = (text: string) => {
    const digits = text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '').slice(0, mode === 'amount' ? 6 : 8);
    // an amount is typed in pounds and kept in hundredths; a weight is grams as typed
    setCustom(digits); setValue(mode === 'amount' ? parseAmount(digits, cap) : parseWhole(digits, cap));
  };
  const bad = custom !== '' && value === null;
  const options: { key: string; value: number; title: string; sub: string }[] = mode === 'weight'
    ? WEIGHT_PRESETS.map((o) => ({ key: String(o.grams), value: o.grams, title: o.label, sub: weightLabel(o.grams) }))
    : AMOUNT_PRESETS.map((a) => ({ key: String(a), value: a, title: poundsText(a), sub: 'ل.س' }));
  return <Animated.View style={{ marginTop: 12, padding: 12, borderRadius: 16, backgroundColor: p.surface, borderWidth: 1, borderColor: p.border, gap: 10, opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }] }}>
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 4, padding: 3, borderRadius: 12, backgroundColor: p.field, borderWidth: 1, borderColor: p.border }}>
      {([['weight', 'بالوزن'], ['amount', 'بالمبلغ']] as const).map(([key, label]) => <Pressable key={key} onPress={() => switchMode(key)} accessibilityRole="radio" accessibilityState={{ selected: mode === key }} style={{ flex: 1, height: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === key ? LIME : 'transparent' }}><Text style={{ color: mode === key ? INK : p.muted, fontSize: 13, fontWeight: '800' }}>{label}</Text></Pressable>)}
    </View>
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {options.map((o) => { const on = value === o.value && !custom; return <Pressable key={o.key} onPress={() => { setValue(o.value); setCustom(''); }} accessibilityRole="radio" accessibilityState={{ selected: on }} style={{ flex: 1, height: 48, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: on ? LIME : p.border, backgroundColor: on ? p.tint : p.bg }}>
        <Text style={{ color: on ? ink : p.text, fontSize: 13, fontWeight: '800' }}>{o.title}</Text><Text style={{ color: on ? ink : p.muted, fontSize: 10.5, fontWeight: '700' }}>{o.sub}</Text></Pressable>; })}
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1, borderColor: bad ? '#FF8A8A' : p.border, backgroundColor: p.field }}>
      {customOpen || custom ? <TextInput autoFocus={customOpen && !custom} value={custom} onChangeText={onCustom} keyboardType="number-pad" maxLength={8} placeholder={mode === 'amount' ? 'اكتب مبلغ تاني' : 'اكتب وزن تاني'} placeholderTextColor={p.muted} accessibilityLabel={mode === 'amount' ? 'مبلغ آخر بالليرة' : 'وزن آخر بالغرام'} style={{ flex: 1, minWidth: 0, color: p.text, fontSize: 14, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl', paddingVertical: 0 }} />
        : <Pressable onPress={() => setCustomOpen(true)} accessibilityRole="button" accessibilityLabel={mode === 'amount' ? 'مبلغ آخر بالليرة' : 'وزن آخر بالغرام'} style={{ flex: 1, minWidth: 0, height: '100%', justifyContent: 'center' }}><Text style={{ color: p.muted, fontSize: 14, textAlign: 'right' }}>{mode === 'amount' ? 'اكتب مبلغ تاني' : 'اكتب وزن تاني'}</Text></Pressable>}
      <Text style={{ color: p.muted, fontSize: 12, fontWeight: '700' }}>{mode === 'amount' ? 'ل.س' : 'غرام'}</Text>
    </View>
    <Text style={{ color: bad ? '#FF8A8A' : p.muted, fontSize: 11.5, lineHeight: 19 }}>{bad ? (mode === 'amount' ? 'اكتب مبلغ صحيح.' : 'اكتب وزن صحيح بالغرام.') : mode === 'amount' ? (custom && value ? `المبلغ اللي بدك تشتريه من هالصنف · يعني ${oldPoundsText(value)} ليرة قديمة.` : 'المبلغ اللي بدك تشتريه من هالصنف.') : PRICE_BY_SHOP + '.'}</Text>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable disabled={qty <= 1} onPress={() => setQty((v) => Math.max(1, v - 1))} accessibilityRole="button" accessibilityLabel="تقليل الكمية" style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', opacity: qty <= 1 ? 0.35 : 1 }}><Text style={{ color: p.text, fontSize: 20, fontWeight: '900', lineHeight: 22 }}>−</Text></Pressable>
        <Text accessibilityLiveRegion="polite" style={{ minWidth: 20, textAlign: 'center', color: p.text, fontSize: 15, fontWeight: '900' }}>{qty}</Text>
        <Pressable disabled={qty >= MAX_LINE_QTY} onPress={() => setQty((v) => Math.min(MAX_LINE_QTY, v + 1))} accessibilityRole="button" accessibilityLabel="زيادة الكمية" style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', opacity: qty >= MAX_LINE_QTY ? 0.35 : 1 }}><Text style={{ color: p.text, fontSize: 20, fontWeight: '900', lineHeight: 22 }}>+</Text></Pressable>
      </View>
      <Pressable disabled={value === null || disabled} onPress={() => { if (value !== null && !disabled) onAdd(mode, value, qty); }} accessibilityRole="button" accessibilityLabel={`أضف ${item.name} للسلة`} style={{ flex: 1, height: 46, borderRadius: 14, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center', opacity: value === null || disabled ? 0.35 : 1 }}>
        <Text style={{ color: INK, fontSize: 14, fontWeight: '900' }}>أضف للسلة{value !== null ? ` · ${lineValueLabel({ mode, value })}` : ''}</Text></Pressable>
    </View>
  </Animated.View>;
}

function PerkLine({ offer, text, earned, have, p, theme }: { offer: StoreOffer; text: string; earned: boolean; have: number; p: Palette; theme: Theme }) {
  const fg = earned ? INK : theme === 'dark' ? LIME : '#405D1B';
  return <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 8, paddingHorizontal: 11, paddingVertical: 5, borderRadius: 11, backgroundColor: earned ? LIME : p.tint }}>
    {offer.need > 1 ? <View style={{ flexDirection: 'row', gap: 3 }}>{Array.from({ length: offer.need }, (_, i) => <View key={i} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: i < have ? (earned ? INK : LIME) : earned ? 'rgba(11,20,17,0.3)' : 'rgba(183,255,48,0.3)' }} />)}</View> : null}
    <Text style={{ color: fg, fontSize: 11.5, fontWeight: '800' }}>{text}</Text>
  </View>;
}

function OffersSheet({ visible, store, cart, offers, p, now, onClose, onPick }: { visible: boolean; store: Store; cart: Cart; offers: StoreOffer[]; p: Palette; now: Date; onClose: () => void; onPick: (itemId: string) => void }) {
  return <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: p.scrim }}>
      <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={{ direction: 'rtl', maxHeight: '80%', width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: p.sheet, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: p.border, paddingTop: 10, paddingBottom: 22 }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: p.border, marginBottom: 10 }} />
        <Text style={{ color: p.text, fontSize: 18, fontWeight: '900', paddingHorizontal: 18 }}>🎁 عروض {store.name}</Text>
        <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, paddingHorizontal: 18, paddingTop: 2, paddingBottom: 8 }}>اطلب الكمية وبتوصلك الهدية لحالها. اضغط على عرض لنوصّلك للصنف.</Text>
        <ScrollView>
          {offers.map((offer, index) => { const item = itemOf(store, offer.itemId); if (!item) return null; const prog = offerProgress(offer, cart);
            return <Pressable key={offer.id} onPress={() => onPick(offer.itemId)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: index ? 1 : 0, borderTopColor: p.divider }}>
              <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: prog.earned ? 'rgba(183,255,48,0.18)' : p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 23 }}>{offer.emoji}</Text></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: p.text, fontSize: 14, fontWeight: '900', lineHeight: 21 }}>اشتري {offer.need > 1 ? `${offer.need} × ` : ''}{item.name}</Text>
                <Text style={{ color: p.muted, fontSize: 11.5, lineHeight: 18 }}>وخد {offer.reward} · {untilLabel(offer.endsAt, now)}</Text>
              </View>
              <View style={{ minWidth: 46, height: 30, paddingHorizontal: 10, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: prog.earned ? LIME : 'rgba(183,255,48,0.12)' }}><Text style={{ color: prog.earned ? INK : LIME, fontSize: 12.5, fontWeight: '900' }}>{prog.earned ? '✓' : `${Math.min(prog.have, prog.need)}/${prog.need}`}</Text></View>
            </Pressable>; })}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

// ---------------------------------------------------------------- basket bar and celebration
export function StoreBasket({ store, lines, theme, onContinue, onCancel, onChangeLine, onRemoveLine, onSetLineNote }: { store: Store; lines: StoreLine[]; theme: Theme; onContinue: () => void; onCancel: () => void; onChangeLine: (lineId: string, delta: 1 | -1) => void; onRemoveLine: (lineId: string) => void; onSetLineNote: (lineId: string, note: string) => void }) {
  const p = palettes[theme];
  const n = linesCount(lines); const gifts = earnedOffers(store, qtyByItem(lines));
  const [sheet, setSheet] = useState(false);
  const [bump] = useState(() => new Animated.Value(0));
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!gifts.length) return;
    bump.setValue(0);
    Animated.sequence([Animated.timing(bump, { toValue: 1, duration: 180, useNativeDriver: true }), Animated.spring(bump, { toValue: 0, useNativeDriver: true, friction: 4 })]).start();
  }, [gifts.length, bump]);
  useEffect(() => { if (n === 0) setSheet(false); }, [n]);
  // new look: the bar pops in with the first item, and its counter bumps when a flying item lands
  const living = useLivingLook();
  const [land] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!living) return;
    return onBasketLanding(() => { land.setValue(0); Animated.sequence([Animated.timing(land, { toValue: 1, duration: 110, useNativeDriver: true }), Animated.spring(land, { toValue: 0, friction: 4, tension: 160, useNativeDriver: true })]).start(); });
  }, [land, living]);
  if (n === 0) return null;
  return <>
    <PopIn on={living}><Animated.View style={{ direction: 'rtl', marginHorizontal: 12, marginBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, transform: [{ scale: bump.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] }) }] }}>
      <Pressable onPress={() => setSheet(true)} accessibilityRole="button" accessibilityLabel={`عرض السلة، ${n} ${n === 1 ? 'صنف' : 'أصناف'}${gifts.length ? ' مع هدية' : ''}`} style={{ height: 50, paddingHorizontal: 20, borderRadius: 25, backgroundColor: LIME, flexDirection: 'row', alignItems: 'center', gap: 10, shadowColor: LIME, shadowOpacity: theme === 'dark' ? 0.3 : 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6 }}>
        <Animated.View ref={(node) => { setBasketAnchor(node); return () => setBasketAnchor(null); }} collapsable={false} style={{ minWidth: 26, height: 26, paddingHorizontal: 6, borderRadius: 13, backgroundColor: INK, alignItems: 'center', justifyContent: 'center', transform: [{ scale: land.interpolate({ inputRange: [0, 1], outputRange: [1, 1.4] }) }] }}><Text style={{ color: LIME, fontSize: 13, fontWeight: '900' }}>{n}</Text></Animated.View>
        <Text style={{ color: INK, fontSize: 15, fontWeight: '900' }}>عرض السلة{gifts.length ? ' 🎁' : ' 🧺'}</Text>
      </Pressable>
      <Pressable onPress={onCancel} accessibilityRole="button" accessibilityLabel="إلغاء كل الأصناف في السلة" style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: p.surface, borderWidth: 1.5, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontSize: 16, fontWeight: '900' }}>✕</Text></Pressable>
    </Animated.View></PopIn>
    <BasketSheet visible={sheet} store={store} lines={lines} gifts={gifts} p={p} theme={theme} onClose={() => setSheet(false)} onContinue={() => { setSheet(false); onContinue(); }} onChangeLine={onChangeLine} onRemoveLine={onRemoveLine} onSetLineNote={onSetLineNote} />
  </>;
}

function BasketSheet({ visible, store, lines, gifts, p, theme, onClose, onContinue, onChangeLine, onRemoveLine, onSetLineNote }: { visible: boolean; store: Store; lines: StoreLine[]; gifts: StoreOffer[]; p: Palette; theme: Theme; onClose: () => void; onContinue: () => void; onChangeLine: (lineId: string, delta: 1 | -1) => void; onRemoveLine: (lineId: string) => void; onSetLineNote: (lineId: string, note: string) => void }) {
  const ink = theme === 'dark' ? LIME : '#405D1B';
  const amountTotal = requestedAmount(lines); const hasAmount = lines.some((l) => l.mode === 'amount'); const hasFixed = lines.some((l) => l.mode === 'fixed'); const hasWeight = lines.some((l) => l.mode === 'weight');
  // The sheet rises above the keyboard, and the note being typed is scrolled to the top of what is left of the list.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const listRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const lineTops = useRef<Record<string, number>>({});
  const noteTops = useRef<Record<string, number>>({});
  const focusedLine = useRef<string | null>(null);
  const revealNote = useCallback((lineId: string, delay: number) => {
    setTimeout(() => listRef.current?.scrollTo({ y: Math.max(0, (lineTops.current[lineId] ?? 0) + (noteTops.current[lineId] ?? 0) - 8), animated: true }), delay);
  }, []);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => { setKeyboardOpen(true); if (focusedLine.current) revealNote(focusedLine.current, Platform.OS === 'ios' ? 300 : 120); });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, [revealNote]);
  return <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: p.scrim }}>
      <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={{ direction: 'rtl', maxHeight: keyboardOpen ? '94%' : '86%', width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: p.sheet, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: p.border, paddingTop: 10, paddingBottom: 18 }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: p.border, marginBottom: 10 }} />
        <Text style={{ color: p.text, fontSize: 18, fontWeight: '900', paddingHorizontal: 18 }}>🧺 سلة {store.name}</Text>
        <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, paddingHorizontal: 18, paddingTop: 2, paddingBottom: 8 }}>{isFixedMenuStore(store.kind) ? 'راجع أصنافك. سعر كل صنف ثابت، والطلب الخاص بيتحدد سعره من المحل.' : 'راجع أصنافك. الكمية بتنضرب بالمبلغ أو بالوزن اللي اخترته.'}</Text>
        <ScrollView ref={listRef} style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
          {lines.map((line, index) => { const item = itemOf(store, line.itemId); const name = line.customName ?? item?.name; if (!name) return null;
            return <View key={line.id} onLayout={(event) => { lineTops.current[line.id] = event.nativeEvent.layout.y; }} style={{ paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: index ? 1 : 0, borderTopColor: p.divider }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 23 }}>{line.customName ? '✍️' : item?.emoji}</Text></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: p.text, fontSize: 14, fontWeight: '900' }}>{name}</Text>
                  <View style={{ alignSelf: 'flex-start', marginTop: 2, paddingHorizontal: 8, paddingVertical: 1, borderRadius: 9, backgroundColor: p.tint }}><Text style={{ color: ink, fontSize: 11, fontWeight: '800' }}>{line.customName ? 'طلب خاص' : line.mode === 'fixed' ? `سعر ${item?.unit ?? 'الوحدة'} ثابت` : line.mode === 'amount' ? 'بالمبلغ' : 'بالوزن'}</Text></View>
                </View>
              <Text style={{ color: p.text, fontSize: 13, fontWeight: '900' }}>{line.mode === 'request' ? 'طلب خاص' : line.mode === 'fixed' ? `${line.qty} × ${lineValueLabel(line)}` : lineValueLabel(line)}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }}>
                {line.mode === 'request' ? <Text style={{ color: p.muted, fontSize: 11.5 }}>سعره عند الشراء</Text> : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Pressable onPress={() => onChangeLine(line.id, -1)} accessibilityRole="button" accessibilityLabel={`تقليل ${name}`} style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontSize: 20, fontWeight: '900', lineHeight: 22 }}>−</Text></Pressable>
                  <Text accessibilityLiveRegion="polite" style={{ minWidth: 20, textAlign: 'center', color: p.text, fontSize: 15, fontWeight: '900' }}>{line.qty}</Text>
                  <Pressable disabled={line.qty >= MAX_LINE_QTY} onPress={() => onChangeLine(line.id, 1)} accessibilityRole="button" accessibilityLabel={`زيادة ${name}`} style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', opacity: line.qty >= MAX_LINE_QTY ? 0.35 : 1 }}><Text style={{ color: p.text, fontSize: 20, fontWeight: '900', lineHeight: 22 }}>+</Text></Pressable>
                </View>}
                <Text style={{ flex: 1, minWidth: 0, color: p.muted, fontSize: 11.5, lineHeight: 18 }}>{isFixedMenuStore(store.kind) && line.mode === 'fixed' ? `الإجمالي: ${amountLabel(line.value * line.qty)}` : line.customNote ? `ملاحظة: ${line.customNote}` : line.mode === 'request' ? 'الطلب الخاص غير داخل بالمجموع' : line.mode === 'amount' || line.mode === 'fixed' ? `الإجمالي: ${amountLabel(line.value * line.qty)}` : PRICE_BY_SHOP}</Text>
                <Pressable onPress={() => onRemoveLine(line.id)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`حذف ${name} ${lineValueLabel(line)}`} style={{ height: 34, paddingHorizontal: 10, justifyContent: 'center' }}><Text style={{ color: '#FF8A8A', fontSize: 12.5, fontWeight: '800' }}>حذف</Text></Pressable>
              </View>
              {isFixedMenuStore(store.kind) && line.mode === 'fixed' && !line.customName ? <View onLayout={(event) => { noteTops.current[line.id] = event.nativeEvent.layout.y; }} style={{ marginTop: 10, gap: 6 }}>
                <Text style={{ color: p.muted, fontSize: 11.5, fontWeight: '800', textAlign: 'right' }}>ملاحظة للمحل · اختياري</Text>
                <TextInput value={line.customNote ?? ''} onChangeText={(value) => onSetLineNote(line.id, value)} onFocus={() => { focusedLine.current = line.id; if (keyboardOpen) revealNote(line.id, 60); }} onBlur={() => { if (focusedLine.current === line.id) focusedLine.current = null; }} placeholder="مثلاً: بدون توم، زيادة توم، أو دبس رمان" placeholderTextColor={p.muted} accessibilityLabel={`ملاحظة للمحل على ${name}`} maxLength={160} multiline style={{ minHeight: 44, maxHeight: 84, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, borderWidth: 1, borderColor: p.border, backgroundColor: p.field, color: p.text, fontSize: 12.5, lineHeight: 18, fontFamily: 'Tajawal_500Medium', textAlign: 'right', textAlignVertical: 'top', writingDirection: 'rtl' }} />
              </View> : null}
            </View>; })}
        </ScrollView>
        <View style={{ marginHorizontal: 14, marginTop: 6, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: p.tintLine, backgroundColor: p.tint, gap: 4 }}>
          {hasAmount || hasFixed ? <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ color: p.text, fontSize: 14, fontWeight: '900' }}>{isFixedMenuStore(store.kind) ? (lines.some((line) => line.mode === 'request') ? 'المجموع المعروف (بدون الطلب الخاص)' : 'المجموع') : 'مجموع الأسعار الثابتة والمبالغ'}</Text><Text style={{ color: p.text, fontSize: 14, fontWeight: '900' }}>{amountLabel(amountTotal)}</Text></View> : null}
          {lines.some((line) => line.mode === 'request') ? <Text style={{ color: p.muted, fontSize: 12, lineHeight: 19 }}>سعر الطلب الخاص بيتحدد عند الشراء من المحل.</Text> : null}
          {hasWeight ? <Text style={{ color: p.muted, fontSize: 12, lineHeight: 19 }}>{hasAmount || hasFixed ? 'أصناف الوزن مو داخلة بالمجموع، وسعرها بيتحدد عند الشراء من المحل.' : PRICE_BY_SHOP + '.'}</Text> : null}
          {gifts.length ? <Text style={{ color: ink, fontSize: 12, fontWeight: '800' }}>🎁 {gifts.map((g) => g.reward).join('، ')}</Text> : null}
        </View>
        <View style={{ paddingHorizontal: 14, paddingTop: 12, gap: 8 }}>
          <Pressable onPress={onContinue} accessibilityRole="button" style={{ height: 50, borderRadius: 15, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: INK, fontSize: 15, fontWeight: '900' }}>متابعة الطلب</Text></Pressable>
          <Pressable onPress={onClose} accessibilityRole="button" style={{ height: 46, borderRadius: 15, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontSize: 14, fontWeight: '800' }}>أضف أصناف</Text></Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

export type Celebration = { id: number; reward: string };
const CONFETTI = ['🎉', '✨', '⭐', '🎁'];
/** Banner + a short burst of emoji when an offer becomes active. Ignores touches; a still banner when motion is reduced. */
export function StoreCelebration({ event }: { event: Celebration | null }) {
  const reduce = useReduceMotion();
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!event) return;
    t.setValue(0);
    Animated.timing(t, { toValue: 1, duration: reduce ? 1200 : 1700, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [event, reduce, t]);
  if (!event) return null;
  const rnd = (n: number) => { const x = Math.sin(event.id * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
  const bannerOpacity = t.interpolate({ inputRange: [0, 0.12, 0.75, 1], outputRange: [0, 1, 1, 0] });
  const bannerScale = t.interpolate({ inputRange: [0, 0.12, 0.25, 1], outputRange: [0.7, 1.06, 1, 1] });
  return <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 50, alignItems: 'center', justifyContent: 'center' }}>
    {!reduce ? Array.from({ length: 18 }, (_, i) => {
      const angle = (Math.PI * 2 * i) / 18 + rnd(i) * 0.6; const dist = 80 + rnd(i + 40) * 120;
      const dx = Math.cos(angle) * dist; const dy = Math.sin(angle) * dist - 30;
      return <Animated.Text key={i} style={{ position: 'absolute', fontSize: 16 + rnd(i + 90) * 12, opacity: t.interpolate({ inputRange: [0, 0.1, 0.65, 1], outputRange: [0, 1, 1, 0] }), transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, dx * 1.15] }) }, { translateY: t.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, dy, dy + 70] }) }, { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${(rnd(i + 7) - 0.5) * 540}deg`] }) }] }}>{CONFETTI[i % CONFETTI.length]}</Animated.Text>;
    }) : null}
    <Animated.View style={{ opacity: bannerOpacity, transform: [{ scale: bannerScale }], paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999, backgroundColor: INK, borderWidth: 2, borderColor: LIME, shadowColor: LIME, shadowOpacity: 0.35, shadowRadius: 24, elevation: 10 }}>
      <Text style={{ color: LIME, fontSize: 17, fontWeight: '900' }}>🎁 حصلت على {event.reward}!</Text>
    </Animated.View>
  </View>;
}

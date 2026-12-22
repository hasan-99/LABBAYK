import { Fragment, useEffect, useState } from 'react';
import { Animated, Easing, Modal, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { lastSeen, rememberSeen } from '@/lib/last-seen';
import { supabase } from '@/lib/supabase';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; accent: string };

const FEATURE = 'sham_trip';
const GOODS = ['💊 دوا', '🔧 قطع غيار', '📚 كتب', '👗 ألبسة', '🎁 هدايا', '📱 إكسسوارات', '🧸 ألعاب'];
const STEPS = [
  { icon: '📝', text: 'بتكتب شو بدك' },
  { icon: '🚐', text: 'منجيبو من الشام' },
  { icon: '🏠', text: 'بيوصلك عالبيت' },
];
// react-native-web runs a "native" loop only once, so the web build drives its loops from JS.
const NATIVE = Platform.OS !== 'web';

export type FeatureVotes = { liked: number; disliked: number };

/** The app owner's view: how many customers liked the coming service and how many did not. Null until known, on an older database, and for everyone else. */
export function useShamTripVotes(round: number, owner: boolean): FeatureVotes | null {
  const [votes, setVotes] = useState<FeatureVotes | null>(() => lastSeen<FeatureVotes>('sham-trip-votes'));
  useEffect(() => {
    if (!supabase || !owner) return;
    let live = true;
    void supabase.rpc('owner_feature_votes', { p_feature: FEATURE }).then(({ data, error }) => {
      if (error || !data || typeof data !== 'object' || Array.isArray(data)) return;
      const liked = Number(data.liked), disliked = Number(data.disliked);
      if (!Number.isFinite(liked) || !Number.isFinite(disliked)) return;
      rememberSeen('sham-trip-votes', { liked, disliked });
      if (live) setVotes({ liked, disliked });
    }, () => undefined);
    return () => { live = false; };
  }, [round, owner]);
  return owner ? votes : null;
}

/** The strip of things that can come from الشام. It never stops: one set slides out as its copy slides in. */
function GoodsBelt({ palette: c }: { palette: Palette }) {
  const [width, setWidth] = useState(0);
  const [slide] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!width) return;
    slide.setValue(0);
    const run = Animated.loop(Animated.timing(slide, { toValue: 1, duration: width * 26, easing: Easing.linear, useNativeDriver: NATIVE, isInteraction: false }));
    run.start();
    return () => run.stop();
  }, [width, slide]);
  const set = (key: string, measure: boolean) => (
    <View key={key} onLayout={measure ? (event) => setWidth(Math.round(event.nativeEvent.layout.width)) : undefined} style={styles.beltSet}>
      {GOODS.map((good) => <View key={good} style={[styles.good, { backgroundColor: c.raised, borderColor: c.border }]}><Text style={[styles.goodText, { color: c.text }]}>{good}</Text></View>)}
    </View>
  );
  return (
    <View style={styles.belt} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[styles.beltRow, { transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] }]}>
        {set('a', true)}{set('b', false)}{set('c', false)}
      </Animated.View>
    </View>
  );
}

/**
 * «الشام صارت عندك · قريباً» on the customer's home screen: a loud card with a strip that keeps moving,
 * and a bottom sheet that explains the coming service and asks «عجبتني الفكرة» / «ما عجبتني».
 * One vote per account; voting again replaces it.
 */
export function ShamTripTeaser({ palette: c, light }: { palette: Palette; light: boolean }) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [vote, setVote] = useState<boolean | null>(null);
  const [asked, setAsked] = useState(false);
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  const [rise] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!open) { rise.setValue(0); return; }
    Animated.timing(rise, { toValue: 1, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [open, rise]);
  useEffect(() => {
    const run = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: true, isInteraction: false }),
      Animated.timing(pulse, { toValue: 0, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: true, isInteraction: false }),
    ]));
    run.start();
    return () => run.stop();
  }, [pulse]);

  const loud = light ? { bg: c.accent, text: '#FFFFFF' } : { bg: c.primary, text: '#0B1411' };
  // «قريباً» is a red rubber stamp at the left end of the title.
  const stamp = light ? '#C62828' : '#FF5247';
  // Android's three-button bar can cover the sheet's foot without the app knowing its height.
  const bottom = Math.max(insets.bottom, Platform.OS === 'android' ? 48 : 12) + 16;

  const openSheet = () => {
    setOpen(true);
    setNote(null);
    if (asked || !supabase) return;
    setAsked(true);
    void supabase.rpc('my_feature_vote', { p_feature: FEATURE }).then(({ data, error }) => {
      if (!error && typeof data === 'boolean') setVote((current) => current ?? data);
    }, () => undefined);
  };
  const cast = async (liked: boolean) => {
    if (vote === liked) return;
    const before = vote;
    setVote(liked);
    setNote(null);
    let failed = !supabase;
    try {
      if (supabase) failed = !!(await supabase.rpc('vote_on_feature', { p_feature: FEATURE, p_liked: liked })).error;
    } catch { failed = true; }
    if (failed) { setVote(before); setNote({ good: false, text: 'ما وصل رأيك. تأكد من النت وجرّب مرة ثانية.' }); return; }
    setNote({ good: true, text: 'وصل رأيك · فيك تغيّرو أي وقت' });
  };

  const soon = (size: number) => (
    <Animated.View style={[styles.soon, { borderColor: stamp, backgroundColor: light ? 'rgba(198,40,40,0.08)' : 'rgba(255,82,71,0.14)', transform: [{ rotate: '-9deg' }, { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.1] }) }] }]}>
      <Text style={{ color: stamp, fontSize: size, fontWeight: '900' }}>قريباً</Text>
    </Animated.View>
  );
  const voteButton = (liked: boolean, label: string) => {
    const on = vote === liked;
    return (
      <Pressable onPress={() => void cast(liked)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label}
        style={[styles.vote, on ? (liked ? { backgroundColor: loud.bg, borderColor: loud.bg } : { backgroundColor: c.raised, borderColor: c.text }) : { borderColor: c.border, opacity: vote === null ? 1 : 0.55 }]}>
        <Text numberOfLines={1} style={[styles.voteText, { color: on && liked ? loud.text : c.text }]}>{liked ? '👍' : '👎'} {label}</Text>
      </Pressable>
    );
  };

  return (
    <>
      <Pressable onPress={openSheet} accessibilityRole="button" accessibilityLabel="جبلي من الشام، قريباً. اكبس لتعرف أكتر" style={[styles.card, { backgroundColor: c.surface, borderColor: loud.bg }]}>
        <View style={styles.head}>
          <View style={styles.title}>
            <View style={[styles.sham, { backgroundColor: loud.bg }]}><Text style={[styles.big, styles.shamText, { color: loud.text }]}>الشام</Text></View>
            <Text style={[styles.big, { color: c.text }]}>صارت عندك</Text>
          </View>
          {soon(16)}
        </View>
        <Text numberOfLines={2} style={[styles.say, { color: c.muted }]}>جبلي من الشام: رحلة يومية بتجبلك يلي بدك ياه</Text>
        <GoodsBelt palette={c} />
      </Pressable>
      {open ? (
        <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={() => setOpen(false)}>
          <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="إغلاق">
            <Animated.View style={{ transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) }] }}>
              <Pressable onPress={() => {}} style={[styles.sheet, { backgroundColor: c.surface, borderColor: c.border, paddingBottom: bottom }]}>
                <View style={[styles.grip, { backgroundColor: c.border }]} />
                <View style={styles.sheetHead}>
                  <Text accessibilityRole="header" style={[styles.sheetTitle, { color: c.text }]}>جبلي من الشام 🚐</Text>
                  {soon(14)}
                </View>
                <View style={styles.steps}>
                  {STEPS.map((step, index) => (
                    <Fragment key={step.icon}>
                      {index ? <Text style={[styles.arrow, { color: c.muted }]}>←</Text> : null}
                      <View style={styles.step}>
                        <View style={[styles.stepIcon, { backgroundColor: c.raised, borderColor: c.border }]}><Text style={{ fontSize: 24 }}>{step.icon}</Text></View>
                        <Text style={[styles.stepText, { color: c.text }]}>{step.text}</Text>
                      </View>
                    </Fragment>
                  ))}
                </View>
                <Text style={[styles.ask, { color: c.text }]}>عجبتك الفكرة؟</Text>
                <View style={styles.votes}>
                  {voteButton(true, 'إي عجبتني')}
                  {voteButton(false, 'لا')}
                </View>
                <Text accessibilityLiveRegion="polite" style={[styles.note, { color: note ? (note.good ? c.accent : (light ? '#B3261E' : '#FF8A80')) : c.muted }]}>{note ? note.text : vote === null ? '' : 'رأيك مسجّل · فيك تغيّرو أي وقت'}</Text>
                <Pressable onPress={() => setOpen(false)} accessibilityRole="button" style={styles.close}><Text style={[styles.closeText, { color: c.muted }]}>سكّر</Text></Pressable>
              </Pressable>
            </Animated.View>
          </Pressable>
        </Modal>
      ) : null}
    </>
  );
}

const rtl = { textAlign: 'right', writingDirection: 'rtl' } as const;
const styles = StyleSheet.create({
  card: { borderWidth: 1.5, borderRadius: 22, paddingTop: 14, paddingBottom: 13, gap: 9, marginBottom: 14, overflow: 'hidden' },
  head: { direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 15 },
  title: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  sham: { borderRadius: 12, paddingHorizontal: 11, paddingTop: 3, paddingBottom: 2 },
  // The word has tall letters and nothing below the line, so it is nudged down to sit in the middle of its box.
  shamText: { transform: [{ translateY: 4 }] },
  big: { fontSize: 25, fontWeight: '900', lineHeight: 38 },
  soon: { borderWidth: 2.5, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 1 },
  say: { fontSize: 13.5, fontWeight: '700', lineHeight: 21, paddingHorizontal: 15, ...rtl },
  belt: { direction: 'ltr', overflow: 'hidden' },
  beltRow: { flexDirection: 'row', alignSelf: 'flex-start' },
  beltSet: { flexDirection: 'row', gap: 8, paddingRight: 8 },
  good: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  goodText: { fontSize: 13.5, fontWeight: '800' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { direction: 'rtl', width: '100%', maxWidth: 520, alignSelf: 'center', borderTopLeftRadius: 26, borderTopRightRadius: 26, borderWidth: 1, borderBottomWidth: 0, paddingHorizontal: 16, paddingTop: 10, gap: 12 },
  grip: { alignSelf: 'center', width: 42, height: 5, borderRadius: 3 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sheetTitle: { flex: 1, minWidth: 0, fontSize: 20, fontWeight: '900', ...rtl },
  steps: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, paddingTop: 4 },
  step: { flex: 1, minWidth: 0, alignItems: 'center', gap: 6 },
  stepIcon: { width: 54, height: 54, borderRadius: 27, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 13, fontWeight: '800', lineHeight: 19, textAlign: 'center' },
  arrow: { fontSize: 17, fontWeight: '900', lineHeight: 54 },
  ask: { fontSize: 20, fontWeight: '900', textAlign: 'center', marginTop: 4 },
  votes: { flexDirection: 'row', gap: 10 },
  vote: { flex: 1, minWidth: 0, minHeight: 54, borderRadius: 16, borderWidth: 2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  voteText: { fontSize: 15, fontWeight: '900' },
  note: { minHeight: 20, fontSize: 13, fontWeight: '800', textAlign: 'center' },
  close: { minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  closeText: { fontSize: 14, fontWeight: '800' },
});

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import { SymbolView, type AndroidSymbol, type SFSymbol } from 'expo-symbols';
import { AppText as Text } from '@/components/AppText';
import { supabase } from '@/lib/supabase';
import { isNetworkError, isSchemaError } from '@/lib/postgrest-errors';
import { requestRoleRefresh } from '@/lib/role-refresh';
import { useSupportContact, whatsappUrl } from '@/lib/support-contact';
import { asciiDigits, cleanName, syrianMobile, validateDriverApplication, type DriverApplicationDraft, type DriverVehicle } from '@/lib/driver-application';

// «صير سائق توصيل» in the customer's «حسابي»: a small card that opens a short form (name, surname,
// age, phone, delivery vehicle). The application goes to the admin, who approves or rejects it with
// the same review used for invite applications. While waiting, the card shows the status.

type Palette = { surface: string; raised: string; border: string; text: string; muted: string; accent: string; field: string; danger: string; dangerBg: string; overlay: string; sheet: string; glow: string; wait: string; waitText: string };
const palettes: Record<'dark' | 'light', Palette> = {
  dark: { surface: '#142119', raised: '#17251C', border: '#2C4034', text: '#F3F7F3', muted: '#A9B9B0', accent: '#B7FF30', field: '#0F1A13', danger: '#FF8A8A', dangerBg: '#2A1C1D', overlay: 'rgba(5,12,8,0.72)', sheet: '#18241F', glow: '#1F3320', wait: '#352D1D', waitText: '#F5D98F' },
  light: { surface: '#FFFFFF', raised: '#EFF5E8', border: '#DCE4D8', text: '#20241F', muted: '#5D645B', accent: '#287A55', field: '#F8FBF5', danger: '#B42318', dangerBg: '#FBE9E7', overlay: 'rgba(20,30,24,0.45)', sheet: '#FFFFFF', glow: '#EAF6DA', wait: '#FFF4D6', waitText: '#7A5A00' },
};
const channelKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const LIME = '#B7FF30';
const INK = '#0B1411';

const VEHICLES: { key: Exclude<DriverVehicle, 'none'>; label: string; ios: string; android: AndroidSymbol }[] = [
  { key: 'bicycle', label: 'بسكليت', ios: 'bicycle', android: 'pedal_bike' },
  { key: 'motorcycle', label: 'موتور', ios: 'scooter', android: 'two_wheeler' },
  { key: 'car', label: 'سيارة', ios: 'car.fill', android: 'directions_car' },
];

function Sym({ ios, android, size = 19, color }: { ios: string; android: AndroidSymbol; size?: number; color: string }) {
  return <SymbolView name={{ ios: ios as SFSymbol, android, web: android }} tintColor={color} size={size} />;
}

function applicationErrorText(error: { code?: string | null; message?: string | null }, online: boolean): string {
  if (!online || isNetworkError(error)) return 'ما قدرنا نوصل للخدمة. تأكد من الإنترنت وجرّب مرة ثانية.';
  if (isSchemaError(error)) return 'التقديم من التطبيق مش متاح حالياً. تواصل مع الدعم وبنساعدك.';
  const message = error.message ?? '';
  if (message.includes('already reviewed')) return 'في طلب سابق إلك تمت مراجعته. تواصل مع الدعم إذا بدك تعرف أكتر.';
  if (message.includes('Phone')) return 'رقم الموبايل غير صحيح. اكتب رقم سوري يبدأ بـ 09.';
  if (message.includes('Age')) return 'العمر لازم يكون بين 18 و 80 سنة.';
  if (message.includes('name')) return 'تأكد من الاسم والكنية.';
  return 'ما زبط إرسال الطلب. جرّب مرة ثانية بعد شوي.';
}

export function DriverJoinCard({ theme, userId, status, online, defaultName, onApplied }: {
  theme: 'dark' | 'light';
  userId: string;
  /** driver_profiles.review_status for this account, or null when the customer has not applied. */
  status: string | null;
  online: boolean;
  defaultName?: string;
  onApplied: () => void;
}) {
  const p = palettes[theme];
  const support = useSupportContact();
  const [open, setOpen] = useState(false);
  const pending = status === 'pending';

  // While waiting, listen for the admin's answer (the result alert) and re-check when the app comes back,
  // so an approved applicant moves to the driver screens without restarting the app.
  useEffect(() => {
    if (!pending || !supabase || !online) return;
    const client = supabase;
    const channel = client.channel(`driver-application-${userId}-${channelKey()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` }, (change) => {
        if ((change.new as { event_type?: string } | null)?.event_type === 'driver_application_result') requestRoleRefresh();
      })
      .subscribe();
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') requestRoleRefresh(); });
    return () => { void client.removeChannel(channel); subscription.remove(); };
  }, [pending, online, userId]);

  const card = { direction: 'rtl' as const, padding: 16, borderRadius: 20, backgroundColor: p.surface, borderWidth: 1, borderColor: p.border, overflow: 'hidden' as const };
  const contactSupport = support.whatsapp ? <Pressable onPress={() => void Linking.openURL(whatsappUrl(support.whatsapp as string)).catch(() => undefined)} accessibilityRole="link" style={({ pressed }) => ({ marginTop: 12, minHeight: 44, borderRadius: 13, borderWidth: 1, borderColor: p.border, backgroundColor: pressed ? p.raised : 'transparent', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 })}>
    <Sym ios="message.fill" android="chat" size={16} color={p.accent} /><Text style={{ color: p.text, fontSize: 13, fontWeight: '800' }}>تواصل مع الدعم</Text>
  </Pressable> : null;

  let body: React.ReactNode;
  if (pending) {
    body = <View style={card} accessibilityLiveRegion="polite">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: p.wait, alignItems: 'center', justifyContent: 'center' }}><Sym ios="hourglass" android="hourglass_top" size={22} color={p.waitText} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '900' }}>وصل طلبك لتصير سائق توصيل</Text>
          <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, marginTop: 3 }}>الإدارة عم تراجع معلوماتك. رح يوصلك الرد هون وبالتنبيهات.</Text>
        </View>
      </View>
      <View style={{ alignSelf: 'flex-start', marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 20, backgroundColor: p.wait }}>
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: p.waitText }} />
        <Text style={{ color: p.waitText, fontSize: 11.5, fontWeight: '800' }}>بانتظار الرد</Text>
      </View>
    </View>;
  } else if (status === 'rejected' || status === 'suspended') {
    body = <View style={card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Sym ios="person.crop.circle.badge.xmark" android="person_off" size={22} color={p.muted} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '900' }}>{status === 'rejected' ? 'بخصوص طلبك كسائق توصيل' : 'حساب السائق موقوف'}</Text>
          <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, marginTop: 3 }}>{status === 'rejected' ? 'نعتذر، ما تمت الموافقة على طلبك حالياً. بتقدر تكمل تطلب من لَبّيك عادي.' : 'حساب السائق موقوف حالياً. تواصل مع فريق لَبّيك لتعرف التفاصيل.'}</Text>
        </View>
      </View>
      {contactSupport}
    </View>;
  } else {
    body = <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="صير سائق توصيل مع لَبّيك. قدّم طلبك" style={({ pressed }) => [card, { borderColor: theme === 'dark' ? '#3A5A2A' : '#CFE3B8', opacity: pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] }]}>
      <View pointerEvents="none" style={{ position: 'absolute', left: -38, top: -44, width: 150, height: 150, borderRadius: 75, backgroundColor: p.glow }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 50, height: 50, borderRadius: 16, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' }}><Sym ios="scooter" android="two_wheeler" size={26} color={INK} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: p.text, fontSize: 16, fontWeight: '900' }}>صير سائق توصيل مع لَبّيك</Text>
          <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, marginTop: 3 }}>قدّم طلبك بدقيقة، والإدارة بتراجعه وبترد عليك.</Text>
        </View>
      </View>
      <View style={{ marginTop: 13, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14, minHeight: 38, borderRadius: 12, backgroundColor: LIME }}>
        <Text style={{ color: INK, fontSize: 13, fontWeight: '900' }}>قدّم الآن</Text>
        <Sym ios="chevron.left" android="chevron_left" size={14} color={INK} />
      </View>
    </Pressable>;
  }

  return <>
    {body}
    {open ? <DriverApplySheet theme={theme} online={online} defaultName={defaultName} onClose={() => setOpen(false)} onApplied={onApplied} /> : null}
  </>;
}

function DriverApplySheet({ theme, online, defaultName, onClose, onApplied }: { theme: 'dark' | 'light'; online: boolean; defaultName?: string; onClose: () => void; onApplied: () => void }) {
  const p = palettes[theme];
  const [draft, setDraft] = useState<DriverApplicationDraft>(() => {
    const parts = cleanName(defaultName ?? '').split(' ').filter(Boolean);
    return { firstName: parts[0] ?? '', lastName: parts.slice(1).join(' '), age: '', phone: '', hasVehicle: null, vehicle: 'none' };
  });
  const [touched, setTouched] = useState(false);
  const [state, setState] = useState<{ kind: 'editing' } | { kind: 'sending' } | { kind: 'sent' } | { kind: 'error'; text: string }>({ kind: 'editing' });
  const sending = state.kind === 'sending';
  const errors = validateDriverApplication(draft);
  const shown = touched ? errors : {};
  const sentOnce = useRef(false);
  const set = (patch: Partial<DriverApplicationDraft>) => { setDraft((current) => ({ ...current, ...patch })); if (state.kind === 'error') setState({ kind: 'editing' }); };
  const close = () => { if (!sending) onClose(); };

  const submit = async () => {
    setTouched(true);
    if (sending || Object.keys(errors).length || !supabase) return;
    if (!online) { setState({ kind: 'error', text: applicationErrorText({}, false) }); return; }
    setState({ kind: 'sending' });
    const { error } = await supabase.rpc('submit_driver_application', {
      p_first_name: cleanName(draft.firstName),
      p_last_name: cleanName(draft.lastName),
      p_age: Number(asciiDigits(draft.age).replace(/\D/g, '')),
      p_phone: `+963${syrianMobile(draft.phone)}`,
      p_vehicle_type: draft.hasVehicle ? draft.vehicle : 'none',
    });
    if (error) { setState({ kind: 'error', text: applicationErrorText(error, online) }); return; }
    setState({ kind: 'sent' });
    if (!sentOnce.current) { sentOnce.current = true; onApplied(); }
  };

  const field = (hasError: boolean) => ({ minHeight: 52, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1.5, borderColor: hasError ? p.danger : p.border, backgroundColor: p.field, color: p.text, fontSize: 15, fontFamily: 'Tajawal_500Medium', textAlign: 'right' as const, writingDirection: 'rtl' as const });
  const label = (text: string) => <Text style={{ color: p.text, fontSize: 13, fontWeight: '800', marginBottom: 6 }}>{text}</Text>;
  const hint = (text?: string) => text ? <Text style={{ color: p.danger, fontSize: 11.5, lineHeight: 17, marginTop: 5 }}>{text}</Text> : null;
  const choice = (selected: boolean, onPress: () => void, text: string, icon?: { ios: string; android: AndroidSymbol }, key?: string) => <Pressable key={key ?? text} onPress={onPress} disabled={sending} accessibilityRole="radio" accessibilityState={{ selected }} style={({ pressed }) => ({ flex: 1, minHeight: icon ? 70 : 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 5, flexDirection: icon ? 'column' : 'row', backgroundColor: selected ? LIME : p.raised, borderWidth: 1.5, borderColor: selected ? LIME : p.border, opacity: pressed ? 0.85 : 1 })}>
    {icon ? <Sym ios={icon.ios} android={icon.android} size={22} color={selected ? INK : p.muted} /> : null}
    <Text style={{ color: selected ? INK : p.text, fontSize: 13.5, fontWeight: selected ? '900' : '700' }}>{text}</Text>
  </Pressable>;

  return <Modal transparent animationType="slide" statusBarTranslucent onRequestClose={close}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
      <Pressable onPress={close} accessibilityLabel="إغلاق" style={{ flex: 1, backgroundColor: p.overlay }} />
      <View style={{ direction: 'rtl', width: '100%', maxWidth: 560, alignSelf: 'center', maxHeight: '92%', backgroundColor: p.sheet, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: p.border, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 24 }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: p.border, marginBottom: 12 }} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingBottom: 8 }}>
          {state.kind === 'sent' ? <View style={{ alignItems: 'center', gap: 10, paddingVertical: 18 }} accessibilityLiveRegion="polite">
            <View style={{ width: 76, height: 76, borderRadius: 26, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' }}><Sym ios="checkmark" android="check" size={38} color={INK} /></View>
            <Text style={{ color: p.text, fontSize: 21, fontWeight: '900', textAlign: 'center' }}>تم! وصل طلبك</Text>
            <Text style={{ color: p.muted, fontSize: 14, lineHeight: 23, textAlign: 'center' }}>الإدارة رح تراجع معلوماتك وترد عليك. رح يوصلك الرد بصفحة حسابي وبالتنبيهات.</Text>
            <Pressable onPress={onClose} accessibilityRole="button" style={{ alignSelf: 'stretch', minHeight: 52, marginTop: 8, borderRadius: 16, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: INK, fontSize: 15, fontWeight: '900' }}>تمام</Text></Pressable>
          </View> : <>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: p.text, fontSize: 19, fontWeight: '900' }}>طلب انضمام كسائق توصيل</Text>
                <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 19, marginTop: 3 }}>معلومات بسيطة حتى تتعرف عليك الإدارة.</Text>
              </View>
              <Pressable onPress={close} disabled={sending} hitSlop={8} accessibilityRole="button" accessibilityLabel="إغلاق" style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: p.raised }}><Sym ios="xmark" android="close" size={17} color={p.muted} /></Pressable>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>{label('الاسم')}<TextInput value={draft.firstName} onChangeText={(v) => set({ firstName: v })} editable={!sending} maxLength={40} placeholder="مثلاً: أحمد" placeholderTextColor={p.muted} accessibilityLabel="الاسم" style={field(!!shown.firstName)} />{hint(shown.firstName)}</View>
              <View style={{ flex: 1 }}>{label('الكنية')}<TextInput value={draft.lastName} onChangeText={(v) => set({ lastName: v })} editable={!sending} maxLength={40} placeholder="مثلاً: الخطيب" placeholderTextColor={p.muted} accessibilityLabel="الكنية" style={field(!!shown.lastName)} />{hint(shown.lastName)}</View>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>{label('العمر')}<TextInput value={draft.age} onChangeText={(v) => set({ age: asciiDigits(v).replace(/\D/g, '').slice(0, 2) })} editable={!sending} keyboardType="number-pad" maxLength={2} placeholder="سنة" placeholderTextColor={p.muted} accessibilityLabel="العمر" style={field(!!shown.age)} />{hint(shown.age)}</View>
              <View style={{ flex: 2 }}>{label('رقم التواصل')}
                <View style={{ flexDirection: 'row', direction: 'ltr', alignItems: 'stretch', gap: 6 }}>
                  <View style={{ minHeight: 52, paddingHorizontal: 11, borderRadius: 14, backgroundColor: p.raised, borderWidth: 1.5, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.muted, fontSize: 14, fontWeight: '800', writingDirection: 'ltr' }}>+963</Text></View>
                  <TextInput value={draft.phone} onChangeText={(v) => set({ phone: asciiDigits(v).replace(/[^\d\s]/g, '').slice(0, 13) })} editable={!sending} keyboardType="phone-pad" placeholder="9XX XXX XXX" placeholderTextColor={p.muted} accessibilityLabel="رقم التواصل" style={[field(!!shown.phone), { flex: 1, textAlign: 'left', writingDirection: 'ltr' }]} />
                </View>
                {hint(shown.phone)}
              </View>
            </View>

            <View>
              {label('عندك وسيلة توصيل؟')}
              <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup">
                {choice(draft.hasVehicle === true, () => set({ hasVehicle: true }), 'نعم')}
                {choice(draft.hasVehicle === false, () => set({ hasVehicle: false, vehicle: 'none' }), 'لا')}
              </View>
              {draft.hasVehicle ? <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }} accessibilityRole="radiogroup">
                {VEHICLES.map((v) => choice(draft.vehicle === v.key, () => set({ vehicle: v.key }), v.label, { ios: v.ios, android: v.android }, v.key))}
              </View> : null}
              {draft.hasVehicle === false ? <Text style={{ color: p.muted, fontSize: 12, lineHeight: 19, marginTop: 8 }}>تمام، عادي. قدّم طلبك والإدارة بتتواصل معك.</Text> : null}
              {hint(shown.vehicle)}
            </View>

            {state.kind === 'error' ? <View accessibilityRole="alert" style={{ padding: 12, borderRadius: 14, backgroundColor: p.dangerBg, borderWidth: 1, borderColor: p.danger }}><Text style={{ color: p.text, fontSize: 13, lineHeight: 21 }}>{state.text}</Text></View> : null}

            <Pressable onPress={() => void submit()} disabled={sending} accessibilityRole="button" accessibilityState={{ busy: sending, disabled: sending }} style={({ pressed }) => ({ minHeight: 54, borderRadius: 16, backgroundColor: LIME, opacity: sending || (touched && Object.keys(errors).length) ? 0.6 : 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
              {sending ? <ActivityIndicator color={INK} /> : <Sym ios="paperplane.fill" android="send" size={17} color={INK} />}
              <Text style={{ color: INK, fontSize: 15.5, fontWeight: '900' }}>{sending ? 'عم نرسل طلبك…' : state.kind === 'error' ? 'جرّب مرة ثانية' : 'قدّم الطلب'}</Text>
            </Pressable>
            <Text style={{ color: p.muted, fontSize: 11, lineHeight: 17, textAlign: 'center' }}>معلوماتك بتوصل للإدارة فقط، لمراجعة طلبك والتواصل معك.</Text>
          </>}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

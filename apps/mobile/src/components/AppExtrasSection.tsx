import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { SymbolView, type AndroidSymbol, type SFSymbol } from 'expo-symbols';
import { useNetworkState } from 'expo-network';
import { AppText as Text } from '@/components/AppText';
import { useAppToast } from '@/components/Toast';
import { FEEDBACK_MAX, feedbackErrorText, newClientKey, validateFeedback, type FeedbackCategory } from '@/lib/app-growth';
import { copyStoreLink, openStoreListing, shareApp, submitAppFeedback } from '@/lib/app-growth-device';
import { SUPPORT_EMAIL } from '@/lib/legal-contact';
import { useSupportContact, whatsappUrl } from '@/lib/support-contact';
import { supabase } from '@/lib/supabase';
import { requestRoleRefresh } from '@/lib/role-refresh';

// «التطبيق» card in every account screen: how-to guide, rate, share, and feedback.
// direction: 'rtl' keeps the rows right-to-left even before Android's forced RTL applies.

type Palette = { surface: string; raised: string; border: string; text: string; muted: string; accent: string; field: string; danger: string; dangerBg: string; overlay: string; sheet: string };
const palettes: Record<'dark' | 'light', Palette> = {
  dark: { surface: '#142119', raised: '#17251C', border: '#2C4034', text: '#F3F7F3', muted: '#A9B9B0', accent: '#B7FF30', field: '#0F1A13', danger: '#FF8A8A', dangerBg: '#2A1C1D', overlay: 'rgba(5,12,8,0.72)', sheet: '#18241F' },
  light: { surface: '#FFFFFF', raised: '#EFF5E8', border: '#DCE4D8', text: '#20241F', muted: '#5D645B', accent: '#287A55', field: '#F8FBF5', danger: '#B42318', dangerBg: '#FBE9E7', overlay: 'rgba(20,30,24,0.45)', sheet: '#FFFFFF' },
};
const LIME = '#B7FF30';
const INK = '#0B1411';

function Sym({ ios, android, size = 19, color }: { ios: string; android: AndroidSymbol; size?: number; color: string }) {
  return <SymbolView name={{ ios: ios as SFSymbol, android, web: android }} tintColor={color} size={size} />;
}

function useOnline() {
  const network = useNetworkState();
  return network.isConnected !== false && network.isInternetReachable !== false;
}

export type AppExtrasRole = 'customer' | 'driver' | 'admin';

export function AppExtrasSection({ theme, role, onShowGuide }: { theme: 'dark' | 'light'; role: AppExtrasRole; onShowGuide?: () => void }) {
  const p = palettes[theme];
  const showToast = useAppToast();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);

  const rate = async () => {
    const opened = await openStoreListing();
    if (!opened) {
      showToast('ما قدرنا نفتح صفحة التطبيق على Google Play. فيك تبعتلنا رأيك مباشرة من هون.', 'warning');
      setFeedbackOpen(true);
    }
  };
  const share = async () => {
    if (sharing) return;
    setSharing(true);
    const outcome = await shareApp();
    setSharing(false);
    if (outcome === 'error') showToast('ما قدرنا نفتح المشاركة على هالجهاز. انسخ الرابط وشاركه بنفسك.', 'error');
  };
  const copy = async () => {
    const copied = await copyStoreLink();
    showToast(copied ? 'تم نسخ رابط التطبيق.' : 'ما قدرنا ننسخ الرابط على هالجهاز.', copied ? 'success' : 'error');
  };

  // The trailing action (copy link) is a sibling of the row button, never nested inside it.
  const row = (key: string, title: string, hint: string, icon: { ios: string; android: AndroidSymbol }, onPress: () => void, trailing?: React.ReactNode, busy = false) => <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: p.border }}>
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel={`${title}. ${hint}`} accessibilityState={{ busy }} style={({ pressed }) => ({ flex: 1, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 9, opacity: pressed ? 0.75 : 1 })}>
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}>{busy ? <ActivityIndicator size="small" color={p.accent} /> : <Sym ios={icon.ios} android={icon.android} color={p.accent} />}</View>
      <View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: p.text, fontSize: 14, fontWeight: '800' }}>{title}</Text><Text style={{ color: p.muted, fontSize: 11.5, lineHeight: 17, marginTop: 2 }}>{hint}</Text></View>
      {trailing ? null : <Sym ios="chevron.left" android="chevron_left" size={16} color={p.muted} />}
    </Pressable>
    {trailing}
  </View>;

  return <View style={{ direction: 'rtl', marginTop: 14, padding: 15, borderRadius: 18, backgroundColor: p.surface, borderWidth: 1, borderColor: p.border }}>
    <Text style={{ color: p.text, fontSize: 16, fontWeight: '800', marginBottom: 4 }}>التطبيق</Text>
    <Text style={{ color: p.muted, fontSize: 12, marginBottom: 9 }}>شرح الاستخدام، رأيك فينا، ومشاركة لَبّيك.</Text>
    {onShowGuide ? row('guide', 'كيفية استخدام التطبيق', role === 'driver' ? 'شرح سريع لاستلام الطلبات وتوصيلها' : 'شرح سريع لطلب احتياجاتك ومتابعتها', { ios: 'questionmark.circle.fill', android: 'help' }, onShowGuide) : null}
    {row('rate', 'قيّم التطبيق', 'شاركنا رأيك على Google Play', { ios: 'star.fill', android: 'star' }, () => void rate())}
    {row('share', 'شارك التطبيق', 'ابعت لَبّيك لأهلك ورفقاتك', { ios: 'square.and.arrow.up', android: 'share' }, () => void share(),
      <Pressable onPress={() => void copy()} hitSlop={6} accessibilityRole="button" accessibilityLabel="نسخ رابط التطبيق" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, paddingHorizontal: 10, borderRadius: 11, borderWidth: 1, borderColor: p.border, backgroundColor: pressed ? p.raised : 'transparent' })}>
        <Sym ios="doc.on.doc" android="content_copy" size={14} color={p.muted} /><Text style={{ color: p.muted, fontSize: 11.5, fontWeight: '800' }}>نسخ الرابط</Text>
      </Pressable>, sharing)}
    {row('feedback', 'اقتراح أو الإبلاغ عن مشكلة', 'رسالتك بتوصل مباشرة لفريق لَبّيك', { ios: 'bubble.left.and.exclamationmark.bubble.right.fill', android: 'feedback' }, () => setFeedbackOpen(true))}
    {role === 'customer' ? row('store', 'عندي رمز محل', 'إذا عندك رمز من الإدارة لتدير محلك على لَبّيك', { ios: 'storefront.fill', android: 'storefront' }, () => setInviteOpen(true)) : null}
    {inviteOpen ? <StoreInviteSheet theme={theme} onClose={() => setInviteOpen(false)} /> : null}
    <FeedbackSheet visible={feedbackOpen} theme={theme} role={role} onClose={() => setFeedbackOpen(false)} />
  </View>;
}

type SendState = { kind: 'editing' } | { kind: 'sending' } | { kind: 'sent' } | { kind: 'error'; text: string };

function FeedbackSheet({ visible, theme, role, onClose }: { visible: boolean; theme: 'dark' | 'light'; role: AppExtrasRole; onClose: () => void }) {
  const p = palettes[theme];
  const online = useOnline();
  const support = useSupportContact();
  const [category, setCategory] = useState<FeedbackCategory>('suggestion');
  const [message, setMessage] = useState('');
  const [clientKey, setClientKey] = useState(() => newClientKey());
  const [state, setState] = useState<SendState>({ kind: 'editing' });
  const [touched, setTouched] = useState(false);
  const validation = validateFeedback(message);
  const sending = state.kind === 'sending';

  const close = () => {
    if (sending) return;
    // A sent message starts a fresh draft next time; an unsent one stays so nothing typed is lost.
    if (state.kind === 'sent') { setMessage(''); setCategory('suggestion'); setClientKey(newClientKey()); setTouched(false); }
    setState({ kind: 'editing' });
    onClose();
  };
  const send = async () => {
    setTouched(true);
    if (validation || sending) return;
    if (!online) { setState({ kind: 'error', text: feedbackErrorText(null, false) }); return; }
    setState({ kind: 'sending' });
    const result = await submitAppFeedback({ clientKey, category, message });
    if (result.ok) setState({ kind: 'sent' });
    else setState({ kind: 'error', text: feedbackErrorText(result.error, online) });
  };

  const segment = (key: FeedbackCategory, label: string, icon: { ios: string; android: AndroidSymbol }) => {
    const selected = category === key;
    return <Pressable key={key} onPress={() => setCategory(key)} disabled={sending} accessibilityRole="radio" accessibilityState={{ selected }} style={{ flex: 1, minHeight: 46, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: selected ? LIME : p.raised, borderWidth: 1, borderColor: selected ? LIME : p.border }}>
      <Sym ios={icon.ios} android={icon.android} size={17} color={selected ? INK : p.muted} />
      <Text style={{ color: selected ? INK : p.text, fontSize: 13.5, fontWeight: selected ? '900' : '700' }}>{label}</Text>
    </Pressable>;
  };

  const contactLinks = <View style={{ flexDirection: 'row', gap: 8 }}>
    {support.whatsapp ? <Pressable onPress={() => void Linking.openURL(whatsappUrl(support.whatsapp as string)).catch(() => undefined)} accessibilityRole="link" style={{ flex: 1, minHeight: 44, borderRadius: 13, backgroundColor: '#25D366', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#06210F', fontSize: 13, fontWeight: '900' }}>واتساب الدعم</Text></Pressable> : null}
    <Pressable onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(category === 'problem' ? 'مشكلة في تطبيق لَبّيك' : 'اقتراح لتطبيق لَبّيك')}`).catch(() => undefined)} accessibilityRole="link" style={{ flex: 1, minHeight: 44, borderRadius: 13, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontSize: 13, fontWeight: '800' }}>مراسلة بالبريد</Text></Pressable>
  </View>;

  return <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={close}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
      <Pressable onPress={close} accessibilityLabel="إغلاق" style={{ flex: 1, backgroundColor: p.overlay }} />
      <View style={{ direction: 'rtl', width: '100%', maxWidth: 560, alignSelf: 'center', maxHeight: '92%', backgroundColor: p.sheet, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: p.border, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 24 }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: p.border, marginBottom: 12 }} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>
          {state.kind === 'sent' ? <View style={{ alignItems: 'center', gap: 10, paddingVertical: 18 }} accessibilityLiveRegion="polite">
            <View style={{ width: 72, height: 72, borderRadius: 24, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' }}><Sym ios="checkmark" android="check" size={36} color={INK} /></View>
            <Text style={{ color: p.text, fontSize: 20, fontWeight: '900', textAlign: 'center' }}>وصلتنا رسالتك، شكراً إلك</Text>
            <Text style={{ color: p.muted, fontSize: 14, lineHeight: 23, textAlign: 'center' }}>فريق لَبّيك بيقرأ كل رسالة. إذا احتجنا تفاصيل أكتر منتواصل معك.</Text>
            <Pressable onPress={close} accessibilityRole="button" style={{ alignSelf: 'stretch', minHeight: 52, marginTop: 8, borderRadius: 16, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: INK, fontSize: 15, fontWeight: '900' }}>تمام</Text></Pressable>
          </View> : <>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <Text style={{ flex: 1, color: p.text, fontSize: 19, fontWeight: '900' }}>اقتراح أو الإبلاغ عن مشكلة</Text>
              <Pressable onPress={close} disabled={sending} hitSlop={8} accessibilityRole="button" accessibilityLabel="إغلاق" style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: p.raised }}><Sym ios="xmark" android="close" size={17} color={p.muted} /></Pressable>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup">
              {segment('suggestion', 'اقتراح', { ios: 'lightbulb.fill', android: 'lightbulb' })}
              {segment('problem', 'مشكلة', { ios: 'ladybug.fill', android: 'bug_report' })}
            </View>
            {role === 'customer' && category === 'problem' ? <Text style={{ color: p.muted, fontSize: 12, lineHeight: 19 }}>إذا المشكلة بطلب معيّن، الأسرع تبلّغ من صفحة الطلب نفسه بـ«طلباتي».</Text> : null}
            <TextInput value={message} onChangeText={(text) => { setMessage(text); if (state.kind === 'error') setState({ kind: 'editing' }); }} onBlur={() => setTouched(true)} editable={!sending} multiline maxLength={FEEDBACK_MAX} textAlignVertical="top" placeholder={category === 'problem' ? 'شو المشكلة اللي صارت معك؟ وبأي صفحة؟' : 'شو الشي اللي بتحب نضيفه أو نحسّنه؟'} placeholderTextColor={p.muted} accessibilityLabel="نص الرسالة" style={{ minHeight: 132, maxHeight: 220, padding: 13, borderRadius: 15, borderWidth: 1.5, borderColor: touched && validation ? p.danger : p.border, backgroundColor: p.field, color: p.text, fontSize: 14.5, lineHeight: 22, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl' }} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
              <Text style={{ flex: 1, color: touched && validation ? p.danger : p.muted, fontSize: 11.5, lineHeight: 17 }}>{touched && validation ? validation : 'لا تكتب كلمة السر أو رموز التحقق.'}</Text>
              <Text style={{ color: p.muted, fontSize: 11.5, writingDirection: 'ltr' }}>{message.trim().length}/{FEEDBACK_MAX}</Text>
            </View>
            {state.kind === 'error' ? <View accessibilityRole="alert" style={{ gap: 10, padding: 12, borderRadius: 15, backgroundColor: p.dangerBg, borderWidth: 1, borderColor: p.danger }}>
              <Text style={{ color: p.text, fontSize: 13, lineHeight: 21 }}>{state.text}</Text>
              {contactLinks}
            </View> : null}
            <Pressable onPress={() => void send()} disabled={sending} accessibilityRole="button" accessibilityState={{ busy: sending, disabled: sending }} style={({ pressed }) => ({ minHeight: 54, borderRadius: 16, backgroundColor: LIME, opacity: sending || (touched && validation) ? 0.6 : 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
              {sending ? <ActivityIndicator color={INK} /> : <Sym ios="paperplane.fill" android="send" size={17} color={INK} />}
              <Text style={{ color: INK, fontSize: 15.5, fontWeight: '900' }}>{sending ? 'عم نرسل…' : state.kind === 'error' ? 'جرّب مرة ثانية' : 'إرسال'}</Text>
            </Pressable>
            <Text style={{ color: p.muted, fontSize: 11, lineHeight: 17, textAlign: 'center' }}>منرسل مع رسالتك نوع الحساب ونسخة التطبيق ونوع الجهاز فقط، حتى نقدر نتابعها.</Text>
          </>}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

/** A store owner types the invite code the admin gave them; the account becomes the store's owner. */
function StoreInviteSheet({ theme, onClose }: { theme: 'dark' | 'light'; onClose: () => void }) {
  const p = palettes[theme];
  const showToast = useAppToast();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clean = code.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const submit = async () => {
    if (busy || clean.length < 12 || !supabase) return;
    setBusy(true); setError('');
    const { data, error: failure } = await supabase.rpc('redeem_store_invite', { p_code: clean });
    setBusy(false);
    if (failure) {
      const m = failure.message;
      setError(m.includes('invalid, expired') ? 'الرمز غلط أو منتهي أو مستخدم من قبل. اطلب رمز جديد من الإدارة.' : m.includes('Administrator') || m.includes('Driver') ? 'هالحساب ما بيقدر يدير محل (حساب إدارة أو سائق). استخدم حساب زبون عادي.' : 'ما زبطت العملية. تأكد من الاتصال وحاول مرة ثانية.');
      return;
    }
    showToast(`تم ربط حسابك بمحل ${data ?? ''}. عم نفتحلك شاشة المحل.`, 'success');
    onClose();
    requestRoleRefresh();
  };
  return <Modal transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
      <Pressable onPress={onClose} accessibilityLabel="إغلاق" style={{ flex: 1, backgroundColor: p.overlay }} />
      <View style={{ direction: 'rtl', width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: p.sheet, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: p.border, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 24, gap: 12 }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: p.border, marginBottom: 4 }} />
        <Text style={{ color: p.text, fontSize: 19, fontWeight: '900', textAlign: 'right' }}>رمز المحل</Text>
        <Text style={{ color: p.muted, fontSize: 13, lineHeight: 21, textAlign: 'right' }}>اكتب الرمز اللي أعطتك إياه الإدارة (12 خانة). بعدها بتشوف طلبات محلك وبتدير القائمة من نفس الحساب.</Text>
        <TextInput value={clean} onChangeText={(v) => { setCode(v.slice(0, 20)); setError(''); }} autoCapitalize="characters" autoCorrect={false} placeholder="XXXXXXXXXXXX" placeholderTextColor={p.muted} accessibilityLabel="رمز المحل" style={{ color: p.text, backgroundColor: p.field, borderColor: error ? p.danger : p.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, minHeight: 58, textAlign: 'left', writingDirection: 'ltr', fontSize: 22, fontWeight: '900', letterSpacing: 2 }} />
        {error ? <Text accessibilityRole="alert" style={{ color: p.danger, fontSize: 13, lineHeight: 20, textAlign: 'right' }}>{error}</Text> : null}
        <Pressable disabled={busy || clean.length < 12} onPress={() => void submit()} accessibilityRole="button" style={{ minHeight: 54, borderRadius: 16, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center', opacity: busy || clean.length < 12 ? 0.45 : 1 }}>{busy ? <ActivityIndicator color={INK} /> : <Text style={{ color: INK, fontSize: 15.5, fontWeight: '900' }}>ربط الحساب بالمحل</Text>}</Pressable>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

import { useEffect, useState } from 'react';
import { ActivityIndicator, Text as PlainText, TextInput, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { useAppToast } from '@/components/Toast';
import { PasswordCard } from '@/components/PasswordCard';

import { digitsOnly, formatSyrianNational, isSyrianMobile, loginPhoneLabel, ltrText, SYRIA_FLAG, syrianMobileE164, syrianMobileTyping } from '@/lib/phone-login';
import { supabase } from '@/lib/supabase';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string };

// One account, two ways in: an email account confirms its mobile number with an SMS code, and from then on
// signs in with the number or the email. A phone account sees its number here too (and can change it).
export function LoginPhoneCard({ palette: c }: { palette: Palette }) {
  const showToast = useAppToast();
  const [phone, setPhone] = useState<string | null | undefined>(undefined);
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<'idle' | 'number' | 'code'>('idle');
  const [input, setInput] = useState('');
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.auth.getSession().then(({ data }) => { if (live) { setPhone(data.session?.user.phone || null); setEmail(data.session?.user.email || ''); } });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => { if (live) { setPhone(session?.user.phone || null); setEmail(session?.user.email || ''); } });
    return () => { live = false; data.subscription.unsubscribe(); };
  }, []);
  const light = c.primary === '#343A32';
  const accent = light ? '#365600' : '#B7FF30';
  const shown = `⁦${loginPhoneLabel(syrianMobileE164(input))}⁩`;
  const valid = isSyrianMobile(input);
  const cancel = () => { setStep('idle'); setInput(''); setCode(''); setChallenge(''); };

  const submit = async (action: 'send' | 'verify') => {
    if (!supabase || !valid || busy || (action === 'verify' && (code.length !== 6 || !challenge))) return;
    setBusy(true);
    setResending(action === 'send' && step === 'code');
    const number = syrianMobileE164(input);
    try {
      const { data, error } = await supabase.functions.invoke('link-phone', {
        body: { action, phone: number, ...(action === 'verify' ? { challenge, code } : {}) },
      });
      if (error || !data) throw new Error('Phone service unavailable');
      if (data.status === 'sent' && data.challenge) {
        setChallenge(data.challenge);
        setCode('');
        setStep('code');
        showToast(`بعتنا رمز على ${shown}. صالح لمدة ٥ دقايق.`, 'success');
        return;
      }
      if (data.status === 'linked') {
        setPhone(number.slice(1));
        cancel();
        showToast('تأكد رقمك. صار فيك تفوت بالرقم بنفس كلمة السر تبع الإيميل.', 'success');
        await supabase.auth.refreshSession().catch(() => undefined);
        return;
      }
      if (data.status === 'taken') cancel();
      if (['expired', 'locked', 'invalid'].includes(data.status)) setCode('');
      if (['expired', 'locked'].includes(data.status)) setChallenge('');
      const messages: Record<string, string> = {
        taken: 'هالرقم مربوط بحساب. جرّب رقم تاني.',
        invalid: 'الرمز غير صحيح. تأكد من آخر رسالة طلبتها من هالحساب.',
        expired: 'انتهت صلاحية الرمز. اطلب رمز جديد.',
        locked: 'خلصت محاولات التأكيد. اطلب رمز جديد.',
        limited: 'طلبات كتيرة. استنى دقيقة، وإذا تكرر جرّب بعد ساعة.',
        unauthorized: 'سجّل دخول من جديد لتأكيد الرقم.',
      };
      showToast(messages[data.status] ?? 'تعذر إكمال الطلب. جرّب طلب رمز جديد بعد شوي.', 'error');
    } catch {
      showToast('تعذر الاتصال بخدمة التأكيد. تحقق من الإنترنت وحاول مرة ثانية.', 'error');
    } finally {
      setBusy(false);
      setResending(false);
    }
  };

  const field = { height: 50, borderWidth: 1, borderColor: c.border, borderRadius: 13, backgroundColor: c.background, paddingHorizontal: 12, color: c.text, fontSize: 16, fontFamily: 'Tajawal_400Regular' } as const;
  const button = (label: string, onPress: () => void, opts: { primary?: boolean; disabled?: boolean; loading?: boolean } = {}) => <Pressable disabled={opts.disabled || busy} onPress={onPress} accessibilityRole="button" accessibilityState={{ disabled: !!opts.disabled || busy, busy: !!opts.loading }} style={{ flex: opts.primary ? 2 : 1, minHeight: 46, borderRadius: 13, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: opts.primary ? '#B7FF30' : c.surface, borderWidth: opts.primary ? 0 : 1, borderColor: c.border, opacity: opts.disabled ? 0.45 : 1 }}>{opts.loading ? <ActivityIndicator size="small" color={opts.primary ? '#0B1411' : c.text} /> : null}<Text style={{ color: opts.primary ? '#0B1411' : c.text, fontSize: 14, fontWeight: '900' }}>{label}</Text></Pressable>;

  return <View style={{ gap: 12, marginBottom: 14 }}><View testID="login-phone-card" style={{ direction: 'rtl', gap: 10, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text style={{ flex: 1, color: c.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>رقم الموبايل</Text>
      {phone ? <View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: light ? '#EAF3DF' : '#1F3A1F' }}><Text style={{ color: accent, fontSize: 11.5, fontWeight: '900' }}>مؤكَّد</Text></View> : null}
    </View>
    {phone === undefined ? <ActivityIndicator size="small" color={c.muted} style={{ alignSelf: 'flex-start' }} />
      : step === 'idle' ? <>
        <Text selectable style={{ color: phone ? c.text : c.muted, fontSize: phone ? 17 : 13.5, fontWeight: phone ? '800' : '400', textAlign: 'right', writingDirection: phone ? 'ltr' : 'rtl', alignSelf: 'flex-start' }}>{phone ? ltrText(loginPhoneLabel(phone)) : 'ما في رقم مربوط بحسابك.'}</Text>
        <Text style={{ color: c.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right' }}>{phone ? (email ? 'بتفوت عالحساب بهالرقم أو بالإيميل، بنفس كلمة السر.' : 'هاد الرقم اللي بتفوت فيه عالحساب.') : 'أكّد رقمك برمز بيوصلك برسالة، وبتصير تفوت عالحساب نفسه بالرقم أو بالإيميل، بنفس كلمة السر.'}</Text>
        <View style={{ flexDirection: 'row' }}>{button(phone ? 'تغيير الرقم' : 'أضف رقمك', () => setStep('number'), { primary: !phone })}</View>
      </>
      : step === 'number' ? <>
        <View style={{ flexDirection: 'row', direction: 'ltr', gap: 8 }}>
          <View style={{ height: 50, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderColor: c.border, borderRadius: 13, backgroundColor: c.background }}><SvgXml xml={SYRIA_FLAG} width={22} height={15} /><PlainText style={{ fontFamily: 'Tajawal_700Bold', color: c.text, fontSize: 15 }}>+963</PlainText></View>
          <TextInput value={formatSyrianNational(input)} onChangeText={(value) => setInput(syrianMobileTyping(value))} autoFocus keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" maxLength={15} placeholder="9xx xxx xxx" placeholderTextColor={c.muted} style={[field, { flex: 1, textAlign: 'right', writingDirection: 'ltr' }]} accessibilityLabel="رقم موبايلك السوري" />
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>{button('ابعتلي الرمز', () => void submit('send'), { primary: true, disabled: !valid, loading: busy && !resending })}{button('إلغاء', cancel)}</View>
      </>
      : <>
        <Text style={{ color: c.muted, fontSize: 13, textAlign: 'right' }}>أدخل الرمز اللي وصل برسالة على {shown}.</Text>
        <TextInput value={code} onChangeText={(value) => setCode(digitsOnly(value).slice(0, 6))} autoFocus keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={6} placeholder="123456" placeholderTextColor={c.muted} style={[field, { textAlign: 'center', writingDirection: 'ltr', letterSpacing: 2 }]} accessibilityLabel="رمز تأكيد الرقم" />
        <View style={{ flexDirection: 'row', gap: 8 }}>{button('تأكيد', () => void submit('verify'), { primary: true, disabled: code.length !== 6 || !challenge, loading: busy && !resending })}{button('إلغاء', cancel)}</View>
        <Pressable disabled={busy} onPress={() => void submit('send')} accessibilityRole="button" style={{ minHeight: 40, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: accent, fontSize: 13, fontWeight: '800' }}>{resending ? 'عم نعيد إرسال الرمز…' : 'إعادة إرسال الرمز'}</Text></Pressable>
      </>}
  </View>
  {phone !== undefined ? <PasswordCard palette={c} hasPhone={!!phone} hasEmail={!!email} /> : null}
  </View>;
}

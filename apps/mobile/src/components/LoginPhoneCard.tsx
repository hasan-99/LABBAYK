import { useEffect, useState } from 'react';
import { ActivityIndicator, Text as PlainText, TextInput, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { useAppToast } from '@/components/Toast';
import { isNetworkError } from '@/lib/postgrest-errors';
import { formatSyrianNational, isPhoneLoginOffError, isPhoneTakenError, isSmsSendFailure, isSyrianMobile, isTooManyCodesError, loginPhoneLabel, SYRIA_FLAG, syrianMobileE164, syrianMobileTyping } from '@/lib/phone-login';
import { supabase } from '@/lib/supabase';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string };

// One account, two ways in: an email account confirms its mobile number with an SMS code, and from then on
// signs in with the number or the email. A phone account sees its number here too (and can change it).
export function LoginPhoneCard({ palette: c }: { palette: Palette }) {
  const showToast = useAppToast();
  const [phone, setPhone] = useState<string | null | undefined>(undefined);
  const [step, setStep] = useState<'idle' | 'number' | 'code'>('idle');
  const [input, setInput] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.auth.getSession().then(({ data }) => { if (live) setPhone(data.session?.user.phone || null); });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => { if (live) setPhone(session?.user.phone || null); });
    return () => { live = false; data.subscription.unsubscribe(); };
  }, []);
  const light = c.primary === '#343A32';
  const accent = light ? '#365600' : '#B7FF30';
  const shown = `⁦${loginPhoneLabel(syrianMobileE164(input))}⁩`;
  const valid = isSyrianMobile(input);
  const cancel = () => { setStep('idle'); setInput(''); setCode(''); };

  const send = async () => {
    if (!supabase || !valid || busy) return false;
    const { error } = await supabase.auth.updateUser({ phone: syrianMobileE164(input) });
    if (!error) return true;
    showToast(isSmsSendFailure(error) ? 'ما قدرنا نبعت رسالة الرمز هلق. جرّب بعد شوي، وإذا تكرر احكينا.'
      : isNetworkError(error) ? 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.'
      : isPhoneTakenError(error) ? 'هالرقم مربوط بحساب تاني. إذا هو إلك احكينا عالواتساب لنساعدك.'
      : isTooManyCodesError(error) ? 'طلبت رمز من شوي. استنى دقيقة وجرّب مرة ثانية.'
      : isPhoneLoginOffError(error) ? 'تأكيد الرقم مو متاح هلق. جرّب بعدين.'
      : 'ما قدرنا نبعت الرمز. جرّب مرة ثانية.', 'error');
    return false;
  };
  const sendFirst = async () => {
    setBusy(true);
    try { if (await send()) { setCode(''); setStep('code'); showToast(`بعتنا رمز على ${shown}.`, 'success'); } }
    catch { showToast('تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.', 'error'); }
    finally { setBusy(false); }
  };
  const resend = async () => {
    setBusy(true); setResending(true);
    try { if (await send()) showToast(`أعدنا إرسال الرمز على ${shown}.`, 'success'); }
    catch { showToast('تعذر الاتصال. حاول إعادة إرسال الرمز بعد شوي.', 'error'); }
    finally { setBusy(false); setResending(false); }
  };
  const confirm = async () => {
    if (!supabase || code.length < 4 || busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.verifyOtp({ phone: syrianMobileE164(input), token: code, type: 'phone_change' });
      if (error) { showToast(isNetworkError(error) ? 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.' : 'الرمز غلط أو انتهت صلاحيته. جرّب مرة ثانية.', 'error'); return; }
      setPhone(data.user?.phone || syrianMobileE164(input).slice(1));
      cancel();
      showToast('تأكد رقمك. صار فيك تفوت عالحساب بالرقم أو بالإيميل.', 'success');
    } catch { showToast('تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.', 'error'); }
    finally { setBusy(false); }
  };

  const field = { height: 50, borderWidth: 1, borderColor: c.border, borderRadius: 13, backgroundColor: c.background, paddingHorizontal: 12, color: c.text, fontSize: 16, fontFamily: 'Tajawal_400Regular' } as const;
  const button = (label: string, onPress: () => void, opts: { primary?: boolean; disabled?: boolean; loading?: boolean } = {}) => <Pressable disabled={opts.disabled || busy} onPress={onPress} accessibilityRole="button" accessibilityState={{ disabled: !!opts.disabled || busy, busy: !!opts.loading }} style={{ flex: opts.primary ? 2 : 1, minHeight: 46, borderRadius: 13, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: opts.primary ? '#B7FF30' : c.surface, borderWidth: opts.primary ? 0 : 1, borderColor: c.border, opacity: opts.disabled ? 0.45 : 1 }}>{opts.loading ? <ActivityIndicator size="small" color={opts.primary ? '#0B1411' : c.text} /> : null}<Text style={{ color: opts.primary ? '#0B1411' : c.text, fontSize: 14, fontWeight: '900' }}>{label}</Text></Pressable>;

  return <View testID="login-phone-card" style={{ direction: 'rtl', gap: 10, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text style={{ flex: 1, color: c.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>رقم الموبايل</Text>
      {phone ? <View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: light ? '#EAF3DF' : '#1F3A1F' }}><Text style={{ color: accent, fontSize: 11.5, fontWeight: '900' }}>مؤكَّد</Text></View> : null}
    </View>
    {phone === undefined ? <ActivityIndicator size="small" color={c.muted} style={{ alignSelf: 'flex-start' }} />
      : step === 'idle' ? <>
        <Text selectable style={{ color: phone ? c.text : c.muted, fontSize: phone ? 17 : 13.5, fontWeight: phone ? '800' : '400', textAlign: 'right', writingDirection: phone ? 'ltr' : 'rtl', alignSelf: 'flex-start' }}>{phone ? loginPhoneLabel(phone) : 'ما في رقم مربوط بحسابك.'}</Text>
        <Text style={{ color: c.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right' }}>{phone ? 'بتقدر تفوت عالحساب بهالرقم أو بالإيميل.' : 'أكّد رقمك برمز بيوصلك برسالة، وبتصير تفوت عالحساب نفسه بالرقم أو بالإيميل.'}</Text>
        <View style={{ flexDirection: 'row' }}>{button(phone ? 'تغيير الرقم' : 'أضف رقمك', () => setStep('number'), { primary: !phone })}</View>
      </>
      : step === 'number' ? <>
        <View style={{ flexDirection: 'row', direction: 'ltr', gap: 8 }}>
          <View style={{ height: 50, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderColor: c.border, borderRadius: 13, backgroundColor: c.background }}><SvgXml xml={SYRIA_FLAG} width={22} height={15} /><PlainText style={{ fontFamily: 'Tajawal_700Bold', color: c.text, fontSize: 15 }}>+963</PlainText></View>
          <TextInput value={formatSyrianNational(input)} onChangeText={(value) => setInput(syrianMobileTyping(value))} autoFocus keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" maxLength={15} placeholder="9xx xxx xxx" placeholderTextColor={c.muted} style={[field, { flex: 1, textAlign: 'left', writingDirection: 'ltr' }]} accessibilityLabel="رقم موبايلك السوري" />
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>{button('ابعتلي الرمز', () => void sendFirst(), { primary: true, disabled: !valid, loading: busy && !resending })}{button('إلغاء', cancel)}</View>
      </>
      : <>
        <Text style={{ color: c.muted, fontSize: 13, textAlign: 'right' }}>أدخل الرمز اللي وصل برسالة على {shown}.</Text>
        <TextInput value={code} onChangeText={(value) => setCode(value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, '').slice(0, 8))} autoFocus keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={8} placeholder="123456" placeholderTextColor={c.muted} style={[field, { textAlign: 'center', writingDirection: 'ltr', letterSpacing: 2 }]} accessibilityLabel="رمز تأكيد الرقم" />
        <View style={{ flexDirection: 'row', gap: 8 }}>{button('تأكيد', () => void confirm(), { primary: true, disabled: code.length < 4, loading: busy && !resending })}{button('إلغاء', cancel)}</View>
        <Pressable disabled={busy} onPress={() => void resend()} accessibilityRole="button" style={{ minHeight: 40, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: accent, fontSize: 13, fontWeight: '800' }}>{resending ? 'عم نعيد إرسال الرمز…' : 'إعادة إرسال الرمز'}</Text></Pressable>
      </>}
  </View>;
}

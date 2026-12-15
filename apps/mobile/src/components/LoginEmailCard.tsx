import { useEffect, useState } from 'react';
import { ActivityIndicator, TextInput, View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { useAppToast } from '@/components/Toast';
import { supabase } from '@/lib/supabase';

type Palette = { text: string; muted: string; surface: string; border: string; primary: string; background: string };

export function LoginEmailCard({ palette: c }: { palette: Palette }) {
  const showToast = useAppToast();
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [step, setStep] = useState<'idle' | 'email' | 'code'>('idle');
  const [input, setInput] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.auth.getSession().then(({ data }) => { if (live) setEmail(data.session?.user.email_confirmed_at ? data.session.user.email || null : null); });
    void supabase.auth.getUser().then(({ data }) => { if (live && data.user) setEmail(data.user.email_confirmed_at ? data.user.email || null : null); });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => { if (live) setEmail(session?.user.email_confirmed_at ? session.user.email || null : null); });
    return () => { live = false; data.subscription.unsubscribe(); };
  }, []);
  const normalized = input.trim().toLowerCase();
  const valid = /^\S+@\S+\.\S+$/.test(normalized);
  const cancel = () => { setStep('idle'); setInput(''); setCode(''); };
  const send = async () => {
    if (!supabase || !valid || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ email: normalized });
      if (error) { showToast(/already|registered|exists/i.test(error.message) ? 'هالإيميل مربوط بحساب تاني. اختار إيميل غيره.' : 'ما قدرنا نبعت رمز التأكيد. جرّب بعد شوي.', 'error'); return; }
      setCode(''); setStep('code');
      showToast(`بعتنا رسالة تأكيد إلى ${normalized}.`, 'success');
    } catch { showToast('تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.', 'error'); }
    finally { setBusy(false); }
  };
  const verify = async () => {
    if (!supabase || !valid || code.length !== 6 || busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email: normalized, token: code, type: 'email_change' });
      if (error) { showToast('الرمز غلط أو انتهت صلاحيته. جرّب مرة ثانية.', 'error'); return; }
      if (data.user?.email?.toLowerCase() !== normalized) {
        const refreshed = await supabase.auth.getUser();
        if (refreshed.data.user?.email?.toLowerCase() !== normalized) { showToast('لسه عم ننتظر تأكيد الإيميل. جرّب بعد شوي.', 'info'); return; }
      }
      setEmail(normalized); cancel();
      showToast('تأكد إيميلك. صار فيك تفوت للحساب بالإيميل ونفس كلمة السر.', 'success');
    } catch { showToast('تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.', 'error'); }
    finally { setBusy(false); }
  };
  const resend = async () => {
    if (!supabase || !valid || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.resend({ type: 'email_change', email: normalized });
      if (error) { showToast('ما قدرنا نعيد إرسال الرمز. استنى شوي وجرب مرة ثانية.', 'error'); return; }
      setCode(''); showToast(`أعدنا إرسال رسالة التأكيد إلى ${normalized}.`, 'success');
    } catch { showToast('تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.', 'error'); }
    finally { setBusy(false); }
  };
  const checkConfirmed = async () => {
    if (!supabase || busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.getUser();
      if (error) throw error;
      if (data.user?.email_confirmed_at && data.user.email?.toLowerCase() === normalized) {
        await supabase.auth.refreshSession();
        setEmail(normalized); cancel();
        showToast('تأكد إيميلك. صار فيك تفوت فيه مع كلمة السر.', 'success');
      } else showToast('الإيميل لسه ما تأكد. أدخل الرمز أو افتح رابط التأكيد من الرسالة.', 'info');
    } catch { showToast('تعذر التحقق هلق. تأكد من الإنترنت وجرب مرة ثانية.', 'error'); }
    finally { setBusy(false); }
  };
  const field = { height: 50, borderWidth: 1, borderColor: c.border, borderRadius: 13, backgroundColor: c.background, paddingHorizontal: 12, color: c.text, fontSize: 16, fontFamily: 'Tajawal_400Regular' } as const;
  const button = (label: string, onPress: () => void, primary = false, disabled = false) => <Pressable disabled={busy || disabled} onPress={onPress} accessibilityRole="button" accessibilityState={{ disabled: busy || disabled, busy }} style={{ flex: primary ? 2 : 1, minHeight: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: primary ? '#B7FF30' : c.surface, borderWidth: primary ? 0 : 1, borderColor: c.border, opacity: disabled ? 0.45 : 1 }}>{busy && primary ? <ActivityIndicator size="small" color="#0B1411" /> : <Text style={{ color: primary ? '#0B1411' : c.text, fontSize: 14, fontWeight: '900' }}>{label}</Text>}</Pressable>;
  return <View testID="login-email-card" style={{ direction: 'rtl', gap: 10, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
    <Text style={{ color: c.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>البريد الإلكتروني</Text>
    {email === undefined ? <ActivityIndicator size="small" color={c.muted} style={{ alignSelf: 'flex-start' }} /> : email ? <><Text selectable style={{ color: c.text, fontSize: 15, textAlign: 'left', writingDirection: 'ltr' }}>{email}</Text><Text style={{ color: c.muted, fontSize: 12.5, textAlign: 'right' }}>مؤكَّد · بتقدر تفوت بالإيميل ونفس كلمة السر.</Text></> : step === 'idle' ? <><Text style={{ color: c.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right' }}>أضف إيميلك وأكده مرة واحدة، وبعدها فيك تستخدمه مع كلمة السر للدخول بدل رسالة الموبايل.</Text>{button('إضافة إيميل', () => setStep('email'), true)}</> : step === 'email' ? <><TextInput value={input} onChangeText={setInput} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" placeholder="name@example.com" placeholderTextColor={c.muted} style={[field, { textAlign: 'left', writingDirection: 'ltr' }]} accessibilityLabel="البريد الإلكتروني" /><View style={{ flexDirection: 'row', gap: 8 }}>{button('إرسال التأكيد', () => void send(), true, !valid)}{button('إلغاء', cancel)}</View></> : <><Text style={{ color: c.muted, fontSize: 13, textAlign: 'right' }}>أدخل الرمز اللي وصل على {normalized}، أو افتح رابط التأكيد.</Text><TextInput value={code} onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="email" maxLength={6} placeholder="123456" placeholderTextColor={c.muted} style={[field, { textAlign: 'center', writingDirection: 'ltr', letterSpacing: 2 }]} accessibilityLabel="رمز تأكيد البريد" /><View style={{ flexDirection: 'row', gap: 8 }}>{button('تأكيد', () => void verify(), true, code.length !== 6)}{button('إلغاء', cancel)}</View><Text style={{ color: c.muted, fontSize: 12, textAlign: 'right' }}>إذا وصل رابط تأكيد بدل الرمز، افتحه وارجع لهون.</Text><Pressable disabled={busy} onPress={() => void checkConfirmed()} accessibilityRole="button" style={{ minHeight: 40, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.primary, fontSize: 13, fontWeight: '800' }}>تحقّق من تأكيد الإيميل</Text></Pressable><Pressable disabled={busy} onPress={() => void resend()} accessibilityRole="button" style={{ minHeight: 40, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.primary, fontSize: 13, fontWeight: '800' }}>إعادة إرسال التأكيد</Text></Pressable></>}
  </View>;
}

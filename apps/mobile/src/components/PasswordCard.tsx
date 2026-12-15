import { useEffect, useState } from 'react';
import { ActivityIndicator, TextInput, View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { useAppToast } from '@/components/Toast';
import { isNetworkError } from '@/lib/postgrest-errors';
import { digitsOnly, newPasswordProblem, passwordSaveError } from '@/lib/phone-login';
import { supabase } from '@/lib/supabase';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string };

// One password per account: it signs in with the email and with the confirmed mobile number alike.
// A phone account that only ever used SMS codes makes one here, so it stops needing a code each time.
export function PasswordCard({ palette: c, hasPhone, hasEmail }: { palette: Palette; hasPhone: boolean; hasEmail: boolean }) {
  const showToast = useAppToast();
  // null while asking; 'unknown' when the database cannot tell (older database or no connection).
  const [status, setStatus] = useState<'set' | 'none' | 'unknown' | null>(null);
  const [step, setStep] = useState<'idle' | 'form' | 'code'>('idle');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [nonce, setNonce] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.rpc('my_password_set').then(({ data, error }) => {
      if (live) setStatus(error ? 'unknown' : data === true ? 'set' : 'none');
    }, () => { if (live) setStatus('unknown'); });
    return () => { live = false; };
  }, []);
  const light = c.primary === '#343A32';
  const accent = light ? '#365600' : '#B7FF30';
  const cancel = () => { setStep('idle'); setPassword(''); setConfirm(''); setNonce(''); setShow(false); };

  const save = async (withNonce?: string) => {
    if (!supabase || busy) return;
    const problem = newPasswordProblem(password, confirm);
    if (problem) { showToast(problem, 'error'); return; }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser(withNonce ? { password, nonce: withNonce } : { password });
      if (error) {
        const why = passwordSaveError(error);
        if (why === 'same') { showToast('هي نفسها كلمة السر الحالية.', 'info'); cancel(); return; }
        if (why === 'reauth' && !withNonce) {
          // Supabase wants to be sure it is you (the sign-in is old): it sends a code first.
          const sent = await supabase.auth.reauthenticate();
          if (sent.error) { showToast(isNetworkError(sent.error) ? 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.' : 'ما قدرنا نبعت رمز التأكيد. جرّب بعد شوي.', 'error'); return; }
          setNonce(''); setStep('code');
          showToast(hasEmail ? 'لأمان حسابك بعتنا رمز على إيميلك. اكتبه لنحفظ كلمة السر.' : 'لأمان حسابك بعتنا رمز برسالة. اكتبه لنحفظ كلمة السر.', 'info');
          return;
        }
        showToast(why === 'weak' ? 'كلمة السر ضعيفة. جرّب وحدة أطول فيها حروف وأرقام.'
          : why === 'reauth' ? 'الرمز غلط أو انتهى. جرّب مرة ثانية.'
          : isNetworkError(error) ? 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.'
          : 'ما قدرنا نحفظ كلمة السر. جرّب بعد شوي.', 'error');
        return;
      }
      setStatus('set'); cancel();
      showToast(hasPhone ? 'انحفظت كلمة السر. صار فيك تفوت برقمك وكلمة السر بلا رمز.' : 'انحفظت كلمة السر.', 'success');
    } catch {
      showToast('تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.', 'error');
    } finally { setBusy(false); }
  };

  const field = { height: 50, borderWidth: 1, borderColor: c.border, borderRadius: 13, backgroundColor: c.background, paddingHorizontal: 12, color: c.text, fontSize: 16, fontFamily: 'Tajawal_400Regular', textAlign: 'right', writingDirection: 'ltr' } as const;
  const button = (label: string, onPress: () => void, opts: { primary?: boolean; disabled?: boolean; loading?: boolean } = {}) => <Pressable disabled={opts.disabled || busy} onPress={onPress} accessibilityRole="button" accessibilityState={{ disabled: !!opts.disabled || busy, busy: !!opts.loading }} style={{ flex: opts.primary ? 2 : 1, minHeight: 46, borderRadius: 13, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: opts.primary ? '#B7FF30' : c.surface, borderWidth: opts.primary ? 0 : 1, borderColor: c.border, opacity: opts.disabled ? 0.45 : 1 }}>{opts.loading ? <ActivityIndicator size="small" color={opts.primary ? '#0B1411' : c.text} /> : null}<Text style={{ color: opts.primary ? '#0B1411' : c.text, fontSize: 14, fontWeight: '900' }}>{label}</Text></Pressable>;
  const ways = hasPhone && hasEmail ? 'بتفوت بالرقم أو بالإيميل بنفس كلمة السر.' : hasPhone ? 'بتفوت برقمك وكلمة السر بلا رمز.' : 'بتفوت بإيميلك وكلمة السر.';

  return <View testID="password-card" style={{ direction: 'rtl', gap: 10, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: status === 'none' && step === 'idle' ? accent : c.border, backgroundColor: c.surface }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text style={{ flex: 1, color: c.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>كلمة السر</Text>
      {status === 'set' ? <View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: light ? '#EAF3DF' : '#1F3A1F' }}><Text style={{ color: accent, fontSize: 11.5, fontWeight: '900' }}>مضبوطة</Text></View> : null}
    </View>
    {status === null ? <ActivityIndicator size="small" color={c.muted} style={{ alignSelf: 'flex-start' }} />
      : step === 'idle' ? <>
        <Text style={{ color: c.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right' }}>{status === 'set' ? ways : status === 'none' ? 'ما عندك كلمة سر لسا. اعمل وحدة حتى تفوت برقمك بلا ما يوصلك رمز كل مرة.' : 'كلمة سر وحدة للحساب، بتفوّتك بالرقم وبالإيميل.'}</Text>
        <View style={{ flexDirection: 'row' }}>{button(status === 'none' ? 'اعمل كلمة سر' : 'تغيير كلمة السر', () => setStep('form'), { primary: status === 'none' })}</View>
      </>
      : step === 'form' ? <>
        <TextInput value={password} onChangeText={setPassword} autoFocus secureTextEntry={!show} autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" placeholder="كلمة السر الجديدة (8 أحرف على الأقل)" placeholderTextColor={c.muted} style={field} accessibilityLabel="كلمة السر الجديدة" />
        <TextInput value={confirm} onChangeText={setConfirm} onSubmitEditing={() => void save()} returnKeyType="go" secureTextEntry={!show} autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" placeholder="أعد كتابة كلمة السر" placeholderTextColor={c.muted} style={field} accessibilityLabel="تأكيد كلمة السر" />
        <Pressable onPress={() => setShow((v) => !v)} accessibilityRole="button" accessibilityState={{ selected: show }} style={{ alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' }}><Text style={{ color: accent, fontSize: 12.5, fontWeight: '800' }}>{show ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}</Text></Pressable>
        <View style={{ flexDirection: 'row', gap: 8 }}>{button('حفظ', () => void save(), { primary: true, disabled: password.length === 0, loading: busy })}{button('إلغاء', cancel)}</View>
      </>
      : <>
        <Text style={{ color: c.muted, fontSize: 13, textAlign: 'right' }}>اكتب رمز التأكيد اللي وصلك.</Text>
        <TextInput value={nonce} onChangeText={(value) => setNonce(digitsOnly(value).slice(0, 8))} autoFocus keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={8} placeholder="123456" placeholderTextColor={c.muted} style={[field, { textAlign: 'center', letterSpacing: 2 }]} accessibilityLabel="رمز التأكيد" />
        <View style={{ flexDirection: 'row', gap: 8 }}>{button('تأكيد وحفظ', () => void save(nonce), { primary: true, disabled: nonce.length < 6, loading: busy })}{button('إلغاء', cancel)}</View>
      </>}
  </View>;
}

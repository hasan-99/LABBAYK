import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, NativeScrollEvent, NativeSyntheticEvent, Platform, SafeAreaView, ScrollView, StyleSheet, Text as PlainText, TextInput, View } from 'react-native';
import { Pressable } from '@/components/PressableFeedback';
import { isNetworkError } from '@/lib/postgrest-errors';
import type { ScrollViewInstance, TextInputInstance } from 'react-native';
import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { Link } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { AppText as Text } from '@/components/AppText';
import { useAppToast, useToastMessage } from '@/components/Toast';
import { useSupportContact, whatsappUrl } from '@/lib/support-contact';
import { SvgXml } from 'react-native-svg';
import { digitsOnly, formatSyrianMobileInput, formatSyrianNational, isMissingFunction, isNoAccountError, isPhoneLoginOffError, isPhoneOnExistingAccountError, isSmsSendFailure, isSyrianMobile, isTooManyCodesError, newPasswordProblem, passwordSaveError, phoneLoginMethodFrom, SYRIA_FLAG, syrianMobileE164, syrianMobileTyping } from '@/lib/phone-login';

const WHATSAPP_GLYPH = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91C2.13 13.66 2.59 15.36 3.45 16.86L2.05 22L7.3 20.62C8.75 21.41 10.38 21.83 12.04 21.83C17.5 21.83 21.95 17.38 21.95 11.92C21.95 9.27 20.92 6.78 19.05 4.91C17.18 3.03 14.69 2 12.04 2M12.05 3.67C14.25 3.67 16.31 4.53 17.87 6.09C19.42 7.65 20.28 9.72 20.28 11.92C20.28 16.46 16.58 20.15 12.04 20.15C10.56 20.15 9.11 19.76 7.85 19L7.55 18.83L4.43 19.65L5.26 16.61L5.06 16.29C4.24 15 3.8 13.47 3.8 11.91C3.81 7.37 7.5 3.67 12.05 3.67M8.53 7.33C8.37 7.33 8.1 7.39 7.87 7.64C7.65 7.89 7 8.5 7 9.71C7 10.93 7.89 12.1 8 12.27C8.14 12.44 9.76 14.94 12.25 16C12.84 16.27 13.3 16.42 13.66 16.53C14.25 16.72 14.79 16.69 15.22 16.63C15.7 16.56 16.68 16.03 16.89 15.45C17.1 14.87 17.1 14.38 17.04 14.27C16.97 14.17 16.81 14.11 16.56 14C16.31 13.86 15.09 13.26 14.87 13.18C14.64 13.1 14.5 13.06 14.31 13.3C14.15 13.55 13.67 14.11 13.53 14.27C13.38 14.44 13.24 14.46 13 14.34C12.74 14.21 11.94 13.95 11 13.11C10.26 12.45 9.77 11.64 9.62 11.39C9.5 11.15 9.61 11 9.73 10.89C9.84 10.78 10 10.6 10.1 10.45C10.23 10.31 10.27 10.2 10.35 10.04C10.43 9.87 10.39 9.73 10.33 9.61C10.27 9.5 9.77 8.26 9.56 7.77C9.36 7.29 9.16 7.35 9 7.34C8.86 7.34 8.7 7.33 8.53 7.33Z"/></svg>';

// phone → (phone-name, new numbers only) → phone-code: sign in with a Syrian mobile and an SMS code.
// phone-password: a number whose account has a password signs in with it (the SMS code is only for the
// first time and for a forgotten password).
// The phone tab mirrors the email one: sign in, new account, forgotten password, then the code.
type AuthMode = 'login' | 'signup' | 'code' | 'reset' | 'recovery-code' | 'phone' | 'phone-signup' | 'phone-reset' | 'phone-code';
// A note under the number: no password yet, no account, or an account already.
type Notice = 'no-password' | 'no-account' | 'has-account';

function useKeyboardAwareFormScroll() {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const focusedInput = useRef<TextInputInstance | null>(null);
  const scrollY = useRef(0);
  const restoreScrollY = useRef(0);
  const keyboardVisible = useRef(false);

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = event.nativeEvent.contentOffset.y;
  }, []);
  const onInputFocus = useCallback((input: TextInputInstance | null) => {
    focusedInput.current = input;
    if (!keyboardVisible.current) restoreScrollY.current = scrollY.current;
    if (Platform.OS !== 'web' && input) {
      scrollRef.current?.getScrollResponder().scrollResponderScrollNativeHandleToKeyboard(input, 24, true);
    }
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const show = Keyboard.addListener('keyboardDidShow', () => {
      keyboardVisible.current = true;
      const input = focusedInput.current;
      if (input) scrollRef.current?.getScrollResponder().scrollResponderScrollNativeHandleToKeyboard(input, 24, true);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      keyboardVisible.current = false;
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: restoreScrollY.current, animated: true }));
    });
    return () => { show.remove(); hide.remove(); };
  }, []);

  return { scrollRef, onScroll, onInputFocus };
}

/** What the password screen is for: 'recovery' after an email recovery code; 'auto' after an SMS code (a
 * phone account with no password must make one, others go straight in); 'reset' after «نسيت كلمة السر» by SMS;
 * 'new' after the code of a new phone account: its name and password, the last step of «حساب جديد». */
export type PasswordStep = 'recovery' | 'auto' | 'reset' | 'new';

export function PasswordRecoveryScreen({ onDone, onSignOut, theme, kind = 'recovery' }: { onDone: () => void; onSignOut?: () => void; theme: 'dark' | 'light'; kind?: PasswordStep }) {
  const s = useMemo(() => authStyles(theme), [theme]);
  const { scrollRef, onScroll, onInputFocus } = useKeyboardAwareFormScroll();
  const passwordRef = useRef<TextInputInstance>(null);
  const confirmRef = useRef<TextInputInstance>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [name, setName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  // After an SMS code: does this account already have a password? null while asking.
  const [hasPassword, setHasPassword] = useState<boolean | null>(kind === 'recovery' ? true : null);
  // Shown once saving failed, so nobody is ever stuck on this screen.
  const [canSkip, setCanSkip] = useState(false);
  const [, setMessage] = useToastMessage();
  const showToast = useAppToast();
  const doneRef = useRef(onDone);
  useEffect(() => { doneRef.current = onDone; }, [onDone]);
  useEffect(() => {
    if (kind === 'recovery' || !supabase) return;
    let live = true;
    void supabase.rpc('my_password_set').then(({ data, error }) => {
      if (!live) return;
      // Only an older database without the function lets a code sign-in through without a password.
      // A failed or slow request does not: after a code sign-in ('auto') the account has no password
      // yet, so the person makes one now.
      // A new account ('new') always makes its password here.
      if (error) {
        if (kind === 'new') setHasPassword(false);
        else if (isMissingFunction(error)) { if (kind === 'auto') doneRef.current(); else setHasPassword(true); }
        else setHasPassword(kind !== 'auto');
        return;
      }
      // A number that already had an account and a password (it signed up again by mistake) goes straight in.
      if (data === true && (kind === 'auto' || kind === 'new')) { doneRef.current(); return; }
      setHasPassword(data === true);
    }, () => { if (live) setHasPassword(kind === 'reset'); });
    return () => { live = false; };
  }, [kind]);
  const creating = hasPassword === false;
  const save = async () => {
    if (!supabase || busy) return;
    const naming = kind === 'new' && creating;
    if (naming && name.trim().length < 2) { setMessage('اكتب اسمك حتى الإدارة والسائق يعرفوك.'); return; }
    const problem = newPasswordProblem(password, kind === 'recovery' ? password : confirm);
    if (problem) { setMessage(problem); return; }
    setBusy(true); setMessage('');
    try {
      const displayName = name.trim().slice(0, 120);
      const { data: saved, error } = await supabase.auth.updateUser(naming ? { password, data: { display_name: displayName } } : { password });
      // The name people see lives on the profile row (made empty when the account was created by the code).
      if (!error && naming && saved.user) await supabase.from('profiles').update({ display_name: displayName }).eq('id', saved.user.id);
      if (error) {
        const why = passwordSaveError(error);
        if (why === 'same') { showToast('هي نفس كلمة السر القديمة، وبتضل شغّالة.', 'success'); onDone(); return; }
        setCanSkip(true);
        setMessage(why === 'weak' ? 'كلمة السر ضعيفة. جرّب وحدة أطول فيها حروف وأرقام.' : kind === 'recovery' ? 'ما قدرنا نحدّث كلمة السر. اطلب رمز استعادة جديد.' : isNetworkError(error) ? 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.' : 'ما قدرنا نحفظ كلمة السر هلق. فيك تكمّل وتعملها بعدين من «حسابي».');
        return;
      }
      showToast(kind === 'recovery' ? 'تم تغيير كلمة السر.' : kind === 'new' ? 'أهلاً فيك بلَبّيك! المرة الجاية فوت برقمك وكلمة السر.' : 'انحفظت كلمة السر. المرة الجاية فوت برقمك وكلمة السر بلا رمز.', 'success'); onDone();
    } catch { setCanSkip(true); setMessage('تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.'); }
    finally { setBusy(false); }
  };
  if (hasPassword === null) return <SafeAreaView style={[s.safe, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color="#B7FF30" /></SafeAreaView>;
  const naming = kind === 'new' && creating;
  const title = kind === 'recovery' ? 'كلمة سر جديدة' : naming ? 'آخر خطوة' : creating ? 'اعمل كلمة سر' : 'كلمة سر جديدة';
  const copy = kind === 'recovery' ? 'اختر كلمة سر من 8 أحرف على الأقل.'
    : naming ? 'اكتب اسمك واعمل كلمة سر. بالمرات الجاية بتفوت برقمك وهالكلمة، بلا رمز.'
    : creating ? 'مرة وحدة بس. من هلق بتفوت برقمك وكلمة السر بلا ما يوصلك رمز كل مرة. وإذا عندك إيميل بالحساب، نفس كلمة السر بتفوّتك فيه كمان.'
    : 'اختار كلمة سر جديدة، أو كمّل بكلمة السر القديمة.';
  const eye = <Pressable accessibilityRole="button" accessibilityLabel={showPassword ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'} accessibilityState={{ selected: showPassword }} onPress={() => setShowPassword((visible) => !visible)} style={[s.passwordEye,{position:'absolute',left:6,top:6,width:40,marginLeft:0,zIndex:1}]}><View style={s.eyeShape}><View style={s.eyePupil}/>{showPassword ? <View style={s.eyeSlash}/> : null}</View></Pressable>;
  const inputStyle = [s.input,s.passwordInput,{height:50,borderWidth:0,backgroundColor:'transparent',paddingLeft:52}];
  return <SafeAreaView style={s.safe}><KeyboardAvoidingView style={s.keyboardAvoid} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}><ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.scrollContent,{justifyContent:'center'}]}><View accessibilityRole="main" style={s.content}><View style={[s.formCard,{marginTop:0}]} testID="password-step">
    <Text style={s.title}>{title}</Text><Text style={s.copy}>{copy}</Text>
    {naming && <><Text style={s.label}>اسمك</Text><TextInput value={name} onChangeText={setName} onSubmitEditing={() => passwordRef.current?.focus()} returnKeyType="next" autoComplete="name" textContentType="name" maxLength={120} placeholder="اسمك الكامل" placeholderTextColor="#839188" style={[s.input,{textAlign:'right',writingDirection:'rtl'}]} accessibilityLabel="الاسم"/></>}
    <Text style={s.label}>كلمة السر</Text>
    <View style={[s.passwordInputWrap,s.passwordInputFrame]}><TextInput ref={passwordRef} onFocus={() => onInputFocus(passwordRef.current)} value={password} onChangeText={setPassword} onSubmitEditing={() => kind === 'recovery' ? void save() : confirmRef.current?.focus()} returnKeyType={kind === 'recovery' ? 'go' : 'next'} secureTextEntry={!showPassword} autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" placeholder="8 أحرف على الأقل" placeholderTextColor="#839188" style={inputStyle} accessibilityLabel="كلمة السر الجديدة"/>{eye}</View>
    {kind !== 'recovery' && <><Text style={s.label}>أعد كتابة كلمة السر</Text><View style={[s.passwordInputWrap,s.passwordInputFrame]}><TextInput ref={confirmRef} onFocus={() => onInputFocus(confirmRef.current)} value={confirm} onChangeText={setConfirm} onSubmitEditing={() => void save()} returnKeyType="go" secureTextEntry={!showPassword} autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" placeholder="نفس كلمة السر" placeholderTextColor="#839188" style={inputStyle} accessibilityLabel="تأكيد كلمة السر"/></View></>}
    <Pressable accessibilityRole="button" disabled={busy || password.length === 0} onPress={() => void save()} style={[s.button,(busy || password.length === 0)&&s.disabled]}>{busy?<ActivityIndicator color="#0B1411"/>:<Text style={s.buttonText}>{naming ? 'إنشاء الحساب' : 'حفظ كلمة السر'}</Text>}</Pressable>
    {kind !== 'recovery' && (!creating || canSkip) && <Pressable accessibilityRole="button" disabled={busy} onPress={onDone} style={s.back}><Text style={s.backText}>{creating ? 'بعدين' : 'كمّل بلا تغيير'}</Text></Pressable>}
    {kind !== 'recovery' && creating && onSignOut && <Pressable accessibilityRole="button" disabled={busy} onPress={onSignOut} style={s.back}><Text style={s.backText}>تسجيل خروج</Text></Pressable>}
  </View></View></ScrollView></KeyboardAvoidingView></SafeAreaView>;
}

export function AuthScreen({ inviteToken, theme, onPasswordStep }: { inviteToken?: string; theme: 'dark' | 'light'; onPasswordStep?: (step: PasswordStep | null) => void }) {
  const s = useMemo(() => authStyles(theme), [theme]);
  const { scrollRef, onScroll, onInputFocus } = useKeyboardAwareFormScroll();
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const codeRef = useRef<TextInputInstance>(null);
  // Phone first (how most people here sign in); email is one tap away.
  const [mode, setMode] = useState<AuthMode>('phone');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  // The SMS code is for a new account (then its name and password) or for «نسيت كلمة السر».
  const [phoneIsNew, setPhoneIsNew] = useState(false);
  const [phoneReset, setPhoneReset] = useState(false);
  // Where «تغيير الرقم» goes back to from the SMS code.
  const [codeFrom, setCodeFrom] = useState<'phone' | 'phone-signup' | 'phone-reset'>('phone');
  const [notice, setNotice] = useState<Notice | null>(null);
  const phoneRef = useRef<TextInputInstance>(null);
  const showToast = useAppToast();
  const normalized = email.trim().toLowerCase();
  const phoneE164 = syrianMobileE164(phoneInput);
  // Isolated left-to-right so the number reads 0944 123 456 inside Arabic sentences.
  const phoneShown = `\u2066${formatSyrianMobileInput(phoneInput)}\u2069`;
  // Set when the server refused a new account because this number is saved on an existing one.
  const [blockedPhone, setBlockedPhone] = useState('');
  const phoneBlocked = blockedPhone !== '' && blockedPhone === phoneE164;
  const phoneMode = mode === 'phone' || mode === 'phone-signup' || mode === 'phone-reset' || mode === 'phone-code';
  // The button wakes up once what it needs is there, instead of answering a tap with an error.
  const phoneStepReady = mode === 'phone' ? isSyrianMobile(phoneInput) && password.length > 0 : mode === 'phone-signup' || mode === 'phone-reset' ? isSyrianMobile(phoneInput) : mode === 'phone-code' ? code.trim().length >= 4 : true;
  const support = useSupportContact();
  // «احكينا عالواتساب»: for people who cannot sign up, sign in or do not get the code. The message is
  // pre-filled for the step they are on; they see it and send it themselves from WhatsApp.
  const helpTopic = mode === 'phone-code' || mode === 'phone-signup' ? 'عم حاول ادخل لَبّيك برقمي وما وصلني رمز التأكيد' : mode === 'code' || mode === 'signup' ? 'عم حاول اعمل حساب بلَبّيك وما وصلني رمز التأكيد' : mode === 'reset' || mode === 'recovery-code' || mode === 'phone-reset' ? 'ما وصلني رمز تغيير كلمة السر بلَبّيك' : 'عندي مشكلة بتسجيل الدخول على لَبّيك';
  const helpMessage = `مرحبا، ${helpTopic}.${phoneMode ? (isSyrianMobile(phoneInput) ? `\nالرقم: ${phoneShown}` : '') : normalized ? `\nالإيميل: ${normalized}` : ''}`;
  const openWhatsappHelp = () => {
    if (!support.whatsapp) return;
    void Linking.openURL(`${whatsappUrl(support.whatsapp)}?text=${encodeURIComponent(helpMessage)}`).catch(() => showMessage(`ما قدرنا نفتح واتساب. راسلنا على الرقم ${support.whatsapp}.`, 'error'));
  };

  const showMessage = (text: string, tone: 'error' | 'success' | 'info' = 'info') => {
    if (text) showToast(text, tone);
  };

  // The phone tab works like the email one: «تسجيل الدخول» with the number and password,
  // «إنشاء حساب جديد» (number, SMS code, then name and password) and «نسيت كلمة السر؟».
  // Sends the SMS code: to an existing account, or (create) making the account once the code is entered.
  const sendPhoneCode = async (create: boolean): Promise<'sent' | 'no-account' | 'on-email' | 'failed'> => {
    if (!supabase) return 'failed';
    const { error } = await supabase.auth.signInWithOtp({ phone: phoneE164, options: { shouldCreateUser: create } });
    if (!error) return 'sent';
    if (!create && isNoAccountError(error)) return 'no-account';
    // A number saved on an email account: sign in with the email (the note there says so).
    if (create && isPhoneOnExistingAccountError(error)) { setBlockedPhone(phoneE164); return 'on-email'; }
    showMessage(isSmsSendFailure(error) ? 'ما قدرنا نبعت رسالة الرمز هلق. جرّب بعد شوي أو ادخل بالإيميل.'
      : isNetworkError(error) ? 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.'
      : isTooManyCodesError(error) ? 'طلبت رمز من شوي. استنى دقيقة وجرّب مرة ثانية.'
      : isPhoneLoginOffError(error) ? 'الدخول بالرقم مو متاح هلق. ادخل بالإيميل.'
      : 'ما قدرنا نبعت الرمز لرقمك. جرّب مرة ثانية أو ادخل بالإيميل.', 'error');
    return 'failed';
  };
  const toPhoneCode = (from: 'phone' | 'phone-signup' | 'phone-reset', isNew: boolean, reset: boolean) => {
    setPhoneIsNew(isNew); setPhoneReset(reset); setCodeFrom(from); setCode(''); setNotice(null); setMode('phone-code');
    showMessage(`بعتنا رمز على ${phoneShown}.`, 'success');
  };
  const goPhone = (next: AuthMode) => { setMode(next); setNotice(null); setPassword(''); setCode(''); };
  // How the database knows this number: with a password, without one yet, or not at all.
  const lookUpPhone = async () => {
    if (!supabase) return 'network' as const;
    const { data, error } = await supabase.rpc('phone_login_method', { p_phone: phoneE164 });
    return phoneLoginMethodFrom(data, error, isNetworkError(error));
  };

  const submitPhone = async () => {
    if (!supabase) return;
    if (mode !== 'phone-code' && !isSyrianMobile(phoneInput)) { showMessage('اكتب رقم موبايل سوري صحيح، متل 0944 123 456.', 'error'); return; }
    setBusy(true); setNotice(null);
    try {
      if (mode === 'phone') {
        if (!password) { showMessage('اكتب كلمة السر.', 'error'); return; }
        const { error } = await supabase.auth.signInWithPassword({ phone: phoneE164, password });
        // Success needs nothing more: the new session opens the app.
        if (!error) return;
        if (isNetworkError(error)) { showMessage('تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.', 'error'); return; }
        if (isTooManyCodesError(error)) { showMessage('محاولات كتيرة. استنى شوي وجرّب مرة ثانية.', 'error'); return; }
        // Say why: no account, no password yet, or a wrong password.
        const method = await lookUpPhone();
        if (method === 'code') { setNotice('no-password'); return; }
        if (method === 'new') { setNotice('no-account'); return; }
        showMessage(method === 'password' ? 'كلمة السر غلط. إذا نسيتها، اضغط «نسيت كلمة السر؟».' : 'الرقم أو كلمة السر غلط. إذا ما عندك حساب، اضغط «إنشاء حساب جديد».', 'error');
        return;
      }
      if (mode === 'phone-signup') {
        if (phoneBlocked) { setMode('login'); return; }
        const method = await lookUpPhone();
        if (method === 'network') { showMessage('تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.', 'error'); return; }
        if (method === 'invalid') { showMessage('اكتب رقم موبايل سوري صحيح، متل 0944 123 456.', 'error'); return; }
        if (method === 'password') { setNotice('has-account'); return; }
        if (method === 'code') { setNotice('no-password'); return; }
        // 'new', or a database that cannot tell ('missing', 'unknown'): the code makes the account.
        const sent = await sendPhoneCode(true);
        if (sent === 'sent') toPhoneCode('phone-signup', true, false);
        else if (sent === 'on-email') setMode('login');
        return;
      }
      if (mode === 'phone-reset') {
        const sent = await sendPhoneCode(false);
        if (sent === 'sent') toPhoneCode('phone-reset', false, true);
        else if (sent === 'no-account') setNotice('no-account');
        return;
      }
      const token = code.trim();
      if (token.length < 4) { showMessage('أدخل الرمز اللي وصلك برسالة.', 'error'); return; }
      // After the code: a new account gives its name and password; one without a password makes one;
      // «نسيت كلمة السر» offers a new one.
      onPasswordStep?.(phoneIsNew ? 'new' : phoneReset ? 'reset' : 'auto');
      const { error } = await supabase.auth.verifyOtp({ phone: phoneE164, token, type: 'sms' });
      if (error) { onPasswordStep?.(null); showMessage(isNetworkError(error) ? 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.' : 'الرمز غلط أو انتهت صلاحيته. جرّب مرة ثانية.', 'error'); }
    } catch {
      if (mode === 'phone-code') onPasswordStep?.(null);
      showMessage('تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.', 'error');
    } finally { setBusy(false); }
  };

  // The button inside a note: the code for an account without a password, or the other screen.
  const noticeAction = async () => {
    if (notice === 'no-account') { goPhone('phone-signup'); return; }
    if (notice === 'has-account') { goPhone('phone'); return; }
    if (!supabase || busy) return;
    setBusy(true); setResending(true);
    try {
      const sent = await sendPhoneCode(false);
      if (sent === 'sent') toPhoneCode(mode === 'phone-signup' ? 'phone-signup' : 'phone', false, false);
    } catch { showMessage('تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.', 'error'); }
    finally { setBusy(false); setResending(false); }
  };

  const resendPhoneCode = async () => {
    if (!supabase || busy) return;
    setBusy(true); setResending(true);
    try {
      if (await sendPhoneCode(phoneIsNew) === 'sent') showMessage(`أعدنا إرسال الرمز على ${phoneShown}.`, 'success');
    } catch { showMessage('تعذر الاتصال. حاول إعادة إرسال الرمز بعد شوي.', 'error'); }
    finally { setBusy(false); setResending(false); }
  };

  const submit = async () => {
    if (!supabase) return;
    if (phoneMode) { await submitPhone(); return; }
    if (!/^\S+@\S+\.\S+$/.test(normalized)) { showMessage('تأكد من كتابة بريد إلكتروني صحيح.', 'error'); return; }
    if ((mode === 'login' || mode === 'signup') && !password) { showMessage('اكتب كلمة السر أولاً.', 'error'); return; }
    setBusy(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email: normalized, password });
        // A weak connection is not a wrong password: say which one it was.
        if (error) { showMessage(isNetworkError(error) ? 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.' : 'البريد أو كلمة السر غير صحيحة. إذا ما عندك حساب، أنشئ حساب جديد.', 'error'); return; }
        return;
      }
      if (mode === 'signup') {
        if (fullName.trim().length < 2) { showMessage('اكتب اسمك حتى الإدارة والسائق يعرفوك.', 'error'); return; }
        if (password.length < 8) { showMessage('كلمة السر لازم تكون 8 أحرف على الأقل.', 'error'); return; }
        const baseUrl = Platform.OS === 'web' && typeof window !== 'undefined' ? new URL('/', window.location.origin).toString() : Linking.createURL('/');
        const separator = baseUrl.includes('?') ? '&' : '?';
        const emailRedirectTo = `${baseUrl}${inviteToken ? `${separator}invite=${encodeURIComponent(inviteToken)}` : ''}`;
        const { data, error } = await supabase.auth.signUp({ email: normalized, password, options: { emailRedirectTo, data: { display_name: fullName.trim().slice(0, 120) } } });
        if (error) {
          const alreadyRegistered = /already registered|already been registered|user exists/i.test(error.message);
          showMessage(alreadyRegistered ? 'إيميلك مسجل من قبل. سجّل دخولك.' : isNetworkError(error) ? 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.' : 'ما قدرنا ننشئ الحساب. تأكد من البريد وجرب مرة ثانية.', 'error'); return;
        }
        if (data.user && data.user.identities?.length === 0) { showMessage('إيميلك مسجل من قبل. سجّل دخولك.', 'error'); return; }
        if (data.session) { showMessage('تم إنشاء الحساب ودخولك بنجاح.', 'success'); return; }
        setMode('code'); showMessage(`بعتنا رمز تأكيد إلى ${normalized}. أدخله مرة واحدة لتفعيل حسابك.`, 'success'); return;
      }
      if (mode === 'code' || mode === 'recovery-code') {
        if (!code.trim()) { showMessage('أدخل الرمز اللي وصلك على الإيميل.', 'error'); return; }
        const { error } = await supabase.auth.verifyOtp({ email: normalized, token: code.trim(), type: mode === 'code' ? 'signup' : 'recovery' });
        if (error) { showMessage(isNetworkError(error) ? 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.' : 'الرمز غير صحيح أو انتهت صلاحيته. جرّب مرة ثانية.', 'error'); return; }
        showMessage(mode === 'recovery-code' ? 'تم تأكيد الرمز. اختر كلمة سر جديدة.' : 'تم تأكيد بريدك وإنشاء الحساب.', 'success'); return;
      }
      const baseUrl = Platform.OS === 'web' && typeof window !== 'undefined' ? new URL('/', window.location.origin).toString() : Linking.createURL('/');
      const { error } = await supabase.auth.resetPasswordForEmail(normalized, { redirectTo: baseUrl });
      if (error) { showMessage(isNetworkError(error) ? 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.' : 'ما قدرنا نبعت رمز استعادة كلمة السر. تحقق من البريد وجرب مرة ثانية.', 'error'); return; }
      setMode('recovery-code'); showMessage(`إذا كان البريد مسجلاً، رح يصلك رمز تغيير كلمة السر إلى ${normalized}.`, 'success');
    } catch {
      showMessage('تعذر الاتصال. تحقق من الإنترنت وحاول مرة ثانية.', 'error');
    } finally { setBusy(false); }
  };

  const resendCode = async () => {
    if (!supabase || !normalized || busy) return;
    setBusy(true); setResending(true);
    try {
      const { error } = await supabase.auth.resend({ type: 'signup', email: normalized });
      showMessage(error ? 'ما قدرنا نعيد إرسال الرمز. انتظر شوي وجرب مرة ثانية.' : `أعدنا إرسال رمز التأكيد إلى ${normalized}.`, error ? 'error' : 'success');
    } catch { showMessage('تعذر الاتصال. حاول إعادة إرسال الرمز بعد شوي.', 'error'); }
    finally { setBusy(false); setResending(false); }
  };

  const resendRecoveryCode = async () => {
    if (!supabase || !normalized || busy) return;
    const baseUrl = Platform.OS === 'web' && typeof window !== 'undefined' ? new URL('/', window.location.origin).toString() : Linking.createURL('/');
    setBusy(true); setResending(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalized, { redirectTo: baseUrl });
      showMessage(error ? 'ما قدرنا نعيد إرسال رمز التغيير. انتظر شوي وجرب مرة ثانية.' : `أعدنا إرسال رمز تغيير كلمة السر إلى ${normalized}.`, error ? 'error' : 'success');
    } catch { showMessage('تعذر الاتصال. حاول إعادة إرسال الرمز بعد شوي.', 'error'); }
    finally { setBusy(false); setResending(false); }
  };

  const title = mode === 'login' || mode === 'phone' ? 'أهلاً فيك' : mode === 'phone-signup' ? 'حساب جديد' : mode === 'phone-reset' ? 'نسيت كلمة السر؟' : mode === 'phone-code' ? 'تأكيد الرقم' : mode === 'signup' ? 'حساب جديد' : mode === 'code' ? 'تأكيد البريد' : mode === 'recovery-code' ? 'رمز تغيير كلمة السر' : 'نسيت كلمة السر؟';
  return <SafeAreaView style={s.safe}><KeyboardAvoidingView style={s.keyboardAvoid} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}><ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} keyboardShouldPersistTaps="handled" contentContainerStyle={s.scrollContent}><View accessibilityRole="main" style={s.content}>
    <View style={s.hero}><View style={s.heroText}><Text style={{color:'#435431',fontSize:11.5,fontWeight:'700',marginBottom:8,textAlign:'right'}}>اطلب، والباقي علينا.</Text><Text style={s.eyebrow}>خدمة يومك تبدأ من هون</Text><Text style={s.heroTitle}>احتياجاتك،{'\n'}بطلب واحد.</Text><Text style={s.heroCopy}>اكتب طلبك وخلي علينا الباقي.</Text></View><View style={s.art} accessibilityElementsHidden><View style={s.artOrbit}><View style={s.artTile}><Image source={require('../../assets/images/labbayk-delivery-logo.png')} style={s.artLogo} contentFit="contain" accessibilityLabel="شعار لَبّيك"/></View><View style={s.artPin}><Text style={s.artPinGlyph}>⌖</Text></View><View style={s.artSpark}/></View></View></View>
    <View style={s.formCard}><Text style={s.title}>{title}</Text><Text style={s.copy}>{mode === 'phone' ? 'سجّل دخولك برقمك وكلمة السر.' : mode === 'phone-signup' ? 'اكتب رقم موبايلك، ومنبعتلك رمز برسالة لنتأكد إنو إلك.' : mode === 'phone-reset' ? 'اكتب رقمك، ومنبعتلك رمز برسالة لتعمل كلمة سر جديدة.' : mode === 'phone-code' ? `أدخل الرمز اللي وصل برسالة على ${phoneShown}.` : mode === 'login' ? 'سجّل دخولك بالبريد وكلمة السر.' : mode === 'signup' ? 'أنشئ حسابك. رح نطلب رمز البريد مرة واحدة لتأكيده.' : mode === 'code' ? `أدخل الرمز اللي وصل إلى ${normalized}.` : mode === 'recovery-code' ? `أدخل رمز تغيير كلمة السر الذي وصل إلى ${normalized}.` : 'أدخل بريدك لنرسل لك رمز تغيير كلمة السر.'}</Text>
    {(mode === 'login' || mode === 'phone') && <View accessibilityRole="tablist" style={s.methodRow}>
      {([['phone', 'رقم الموبايل'], ['login', 'الإيميل']] as const).map(([key, label]) => { const on = mode === key; return <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => { setMode(key); setNotice(null); }} style={[s.methodPill, on && s.methodPillOn]}><Text style={[s.methodText, on && s.methodTextOn]}>{label}</Text></Pressable>; })}
    </View>}
    {mode === 'login' && blockedPhone !== '' && <View style={s.dupHint} testID="phone-on-account-note"><Text style={s.dupHintText}>رقمك مسجّل بحساب إيميل. فوت بالإيميل وأكّد رقمك من «حسابي».</Text></View>}
    {(mode === 'phone' || mode === 'phone-signup' || mode === 'phone-reset') && <><Text style={s.label}>رقم الموبايل</Text><View style={s.phoneRow}>
      <View style={s.phonePrefix} accessibilityLabel="سوريا، مفتاح 963"><SvgXml xml={SYRIA_FLAG} width={24} height={16}/><PlainText style={s.phonePrefixText}>+963</PlainText></View>
      <TextInput ref={phoneRef} onFocus={() => onInputFocus(phoneRef.current)} value={formatSyrianNational(phoneInput)} onChangeText={(value) => { setPhoneInput(syrianMobileTyping(value)); setNotice(null); }} onSubmitEditing={() => { if (mode === 'phone') passwordRef.current?.focus(); else if (phoneStepReady) void submit(); }} returnKeyType={mode === 'phone' ? 'next' : 'go'} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" importantForAutofill="yes" maxLength={15} placeholder="9xx xxx xxx" placeholderTextColor="#839188" style={[s.input, s.phoneInput]} accessibilityLabel="رقم الموبايل السوري"/>
    </View></>}
    {mode === 'phone-code' && <><Text style={s.label}>رمز التأكيد</Text><TextInput ref={codeRef} onFocus={() => onInputFocus(codeRef.current)} value={code} onChangeText={(value) => setCode(value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, '').slice(0, 8))} onSubmitEditing={() => void submit()} returnKeyType="go" keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" textAlign="center" maxLength={8} placeholder="123456" placeholderTextColor="#839188" style={[s.input,{writingDirection:'ltr'}]} accessibilityLabel="رمز تأكيد الرقم" accessibilityHint="أدخل الرمز اللي وصلك برسالة"/></>}
    {mode === 'signup' && <><Text style={s.label}>الاسم</Text><TextInput value={fullName} onChangeText={setFullName} autoComplete="name" textContentType="name" maxLength={120} placeholder="اسمك الكامل" placeholderTextColor="#839188" style={[s.input,{textAlign:'right',writingDirection:'rtl'}]} accessibilityLabel="الاسم"/></>}
    {mode !== 'code' && !phoneMode && <><Text style={s.label}>البريد الإلكتروني</Text><TextInput ref={emailRef} onFocus={() => onInputFocus(emailRef.current)} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete={mode === 'login' ? 'username' : 'email'} textContentType={mode === 'login' ? 'username' : 'emailAddress'} importantForAutofill="yes" placeholder="أدخل بريدك الإلكتروني" placeholderTextColor="#839188" style={[s.input, { textAlign: email ? 'left' : 'right', writingDirection: email ? 'ltr' : 'rtl' }]} accessibilityLabel="البريد الإلكتروني"/></>}
    {(mode === 'login' || mode === 'signup' || mode === 'phone') && <><Text style={s.label}>كلمة السر</Text><View style={[s.passwordInputWrap,s.passwordInputFrame]}><TextInput ref={passwordRef} onFocus={() => onInputFocus(passwordRef.current)} onSubmitEditing={() => void submit()} returnKeyType="go" value={password} onChangeText={setPassword} secureTextEntry={!showPassword} autoCapitalize="none" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} textContentType={mode === 'signup' ? 'newPassword' : 'password'} importantForAutofill="yes" placeholder="8 أحرف على الأقل" placeholderTextColor="#839188" style={[s.input,s.passwordInput,{height:50,borderWidth:0,backgroundColor:'transparent',paddingLeft:52}]} accessibilityLabel="كلمة السر"/><Pressable accessibilityRole="button" accessibilityLabel={showPassword ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'} accessibilityState={{ selected: showPassword }} onPress={() => setShowPassword((visible) => !visible)} style={[s.passwordEye,{position:'absolute',left:6,top:6,width:40,marginLeft:0,zIndex:1}]}><View style={s.eyeShape}><View style={s.eyePupil}/>{showPassword ? <View style={s.eyeSlash}/> : null}</View></Pressable></View></>}
    {(mode === 'code' || mode === 'recovery-code') && <><Text style={s.label}>{mode === 'code' ? 'رمز التأكيد' : 'رمز تغيير كلمة السر'}</Text><TextInput ref={codeRef} onFocus={() => onInputFocus(codeRef.current)} value={code} onChangeText={(value) => setCode(digitsOnly(value).slice(0, 8))} keyboardType="number-pad" textAlign="center" maxLength={8} placeholder="12345678" placeholderTextColor="#839188" style={[s.input,{writingDirection:'ltr'}]} accessibilityLabel={mode === 'code' ? 'رمز تأكيد البريد' : 'رمز تغيير كلمة السر'} accessibilityHint="أدخل الرمز المكوّن من 8 أرقام الذي وصلك بالبريد"/></>}
    {notice && phoneMode && <View style={[s.dupHint,{marginTop:12}]} testID={`notice-${notice}`}><Text style={s.dupHintText}>{notice === 'no-password' ? 'حسابك ما إلو كلمة سر لهلق. منبعتلك رمز برسالة، وبعدها بتعمل كلمة سر.' : notice === 'no-account' ? 'ما في حساب بهالرقم.' : 'هالرقم إلو حساب بلَبّيك. فوت بكلمة السر.'}</Text><Pressable accessibilityRole="button" disabled={busy} onPress={() => void noticeAction()} style={{minHeight:40,justifyContent:'center'}}><Text style={s.dupHintLink}>{notice === 'no-password' ? (resending ? 'عم نبعت الرمز…' : 'ابعتلي الرمز') : notice === 'no-account' ? 'إنشاء حساب بهالرقم' : 'تسجيل الدخول بهالرقم'}</Text></Pressable></View>}
    {mode === 'phone-signup' && <Text style={s.consent}>بمتابعتك، بتوافق على <Link href="/terms" style={s.consentLink}>الشروط</Link> و<Link href="/privacy" style={s.consentLink}>سياسة الخصوصية</Link>.</Text>}
    <Pressable disabled={busy || !phoneStepReady} onPress={() => void submit()} style={[s.button,(busy || !phoneStepReady)&&s.disabled]} accessibilityRole="button" accessibilityState={{ busy: busy && !resending, disabled: busy || !phoneStepReady }}>{busy && !resending?<ActivityIndicator color="#0B1411"/>:<Text style={s.buttonText}>{mode === 'phone' ? 'تسجيل الدخول' : mode === 'phone-signup' || mode === 'phone-reset' ? 'ابعتلي الرمز' : mode === 'phone-code' ? 'تأكيد ودخول' : mode === 'login' ? 'تسجيل الدخول' : mode === 'signup' ? 'إنشاء الحساب' : mode === 'recovery-code' || mode === 'code' ? 'تأكيد الرمز' : 'إرسال رمز التغيير'}{mode !== 'login' && mode !== 'phone' && <> <Text style={s.arrow}>←</Text></>}</Text>}</Pressable>
    {mode === 'phone' && <Pressable accessibilityRole="button" onPress={() => goPhone('phone-signup')} style={s.back}><Text style={s.backText}>إنشاء حساب جديد</Text></Pressable>}
    {mode === 'phone' && <Pressable accessibilityRole="button" onPress={() => goPhone('phone-reset')} style={s.back}><Text style={s.backText}>نسيت كلمة السر؟</Text></Pressable>}
    {mode === 'login' && <Pressable accessibilityRole="button" onPress={() => { setMode('signup'); }} style={s.back}><Text style={s.backText}>إنشاء حساب جديد</Text></Pressable>}
    {mode === 'login' && <Pressable accessibilityRole="button" onPress={() => { setMode('reset'); }} style={s.back}><Text style={s.backText}>نسيت كلمة السر؟</Text></Pressable>}
    {mode === 'phone-code' && <Pressable accessibilityRole="button" disabled={busy} onPress={() => void resendPhoneCode()} style={s.back}><Text style={s.backText}>{resending ? 'عم نعيد إرسال الرمز…' : 'إعادة إرسال الرمز'}</Text></Pressable>}
    {mode === 'phone-code' && <Pressable accessibilityRole="button" onPress={() => goPhone(codeFrom)} style={s.back}><Text style={s.backText}>تغيير الرقم</Text></Pressable>}
    {(mode === 'phone-signup' || mode === 'phone-reset') && <Pressable accessibilityRole="button" onPress={() => goPhone('phone')} style={s.back}><Text style={s.backText}>رجوع لتسجيل الدخول</Text></Pressable>}
    {mode === 'code' && <Pressable accessibilityRole="button" disabled={busy} onPress={() => void resendCode()} style={s.back}><Text style={s.backText}>{resending ? 'عم نعيد إرسال الرمز…' : 'إعادة إرسال الرمز'}</Text></Pressable>}
    {mode === 'recovery-code' && <Pressable accessibilityRole="button" disabled={busy} onPress={() => void resendRecoveryCode()} style={s.back}><Text style={s.backText}>{resending ? 'عم نعيد إرسال الرمز…' : 'إعادة إرسال رمز التغيير'}</Text></Pressable>}
    {(mode === 'signup' || mode === 'reset' || mode === 'code' || mode === 'recovery-code') && <Pressable accessibilityRole="button" onPress={() => { setMode('login'); }} style={s.back}><Text style={s.backText}>رجوع لتسجيل الدخول</Text></Pressable>}
    </View>
    {mode === 'phone-code' && support.whatsapp ? <Text style={s.codeHint}>ما وصلك الرمز؟ استنى دقيقة وأعد الإرسال، أو احكينا عالواتساب</Text> : null}
    {(mode === 'code' || mode === 'recovery-code') && <Text style={s.codeHint}>{support.whatsapp ? 'ما وصلك الرمز؟ شيك على مجلد Spam، أو احكينا عالواتساب' : 'ما وصلك الرمز؟ شيك على مجلد Spam بالإيميل'}</Text>}
    <View style={s.legal}>
      <Link href="/privacy" style={s.legalLink}>الخصوصية</Link>
      <Link href="/terms" style={s.legalLink}>الشروط</Link>
      <Link href="/support" style={s.legalLink}>الدعم</Link>
      {support.whatsapp ? <><View style={s.legalSep}/><Pressable onPress={openWhatsappHelp} accessibilityRole="link" accessibilityLabel="تواصل مع الدعم على واتساب" hitSlop={8} style={s.waLink}><SvgXml xml={WHATSAPP_GLYPH} width={14} height={14} color={StyleSheet.flatten(s.legalLink).color}/><PlainText style={s.waLinkText}>تواصل</PlainText></Pressable></> : null}
    </View>
  </View></ScrollView></KeyboardAvoidingView></SafeAreaView>;
}
const authStyleDefinitions = {
  safe:{flex:1,backgroundColor:'#0B1411'},keyboardAvoid:{flex:1},scrollContent:{flexGrow:1},content:{width:'100%',maxWidth:500,alignSelf:'center',paddingHorizontal:22,paddingTop:18,paddingBottom:24},
  topline:{flexDirection:'row-reverse',alignItems:'center',gap:11,justifyContent:'flex-start'},brandCopy:{gap:0},brand:{color:'#fff',fontSize:18,fontWeight:'800'},tag:{color:'#A9B9B0',fontSize:11,marginTop:-2},
  hero:{height:218,marginTop:24,borderRadius:24,backgroundColor:'#B7FF30',overflow:'hidden',flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:19},heroText:{width:'56%',zIndex:2},eyebrow:{color:'#455832',fontSize:11,fontWeight:'700',textAlign:'right'},heroTitle:{color:'#101912',fontSize:27,lineHeight:34,fontWeight:'800',marginTop:9,textAlign:'right'},heroCopy:{color:'#435431',fontSize:13,marginTop:7,textAlign:'right'},art:{width:'39%',alignItems:'center',justifyContent:'center'},artOrbit:{width:132,height:132,borderRadius:66,borderWidth:1,borderColor:'rgba(11,20,17,.18)',alignItems:'center',justifyContent:'center',transform:[{rotate:'-15deg'}]},artTile:{width:84,height:84,borderRadius:28,backgroundColor:'#fff',alignItems:'center',justifyContent:'center',transform:[{rotate:'15deg'}],shadowColor:'#243819',shadowOpacity:.16,shadowRadius:14,shadowOffset:{width:0,height:7},elevation:4},artLogo:{width:70,height:64,borderRadius:13},artPin:{position:'absolute',right:0,top:9,width:35,height:35,borderRadius:12,backgroundColor:'#18251A',alignItems:'center',justifyContent:'center',transform:[{rotate:'15deg'}]},artPinGlyph:{fontSize:19,color:'#B7FF30'},artSpark:{position:'absolute',left:5,top:26,width:10,height:10,borderRadius:4,backgroundColor:'#F8FFE9'},
  formCard:{marginTop:19,padding:19,borderRadius:21,borderWidth:1,borderColor:'#2C4034',backgroundColor:'#142119'},title:{color:'#fff',fontSize:22,fontWeight:'800',textAlign:'right',alignSelf:'stretch'},copy:{color:'#A9B9B0',fontSize:13,textAlign:'right',alignSelf:'stretch',lineHeight:21,marginTop:5,marginBottom:21},label:{fontSize:12,fontWeight:'700',color:'#E4EEE7',marginBottom:8,textAlign:'right',alignSelf:'stretch',marginTop:11},input:{fontFamily:'Tajawal_400Regular',height:52,borderWidth:1,borderColor:'#405449',borderRadius:13,backgroundColor:'#0F1A13',paddingHorizontal:14,color:'#fff',fontSize:16,textAlign:'right',writingDirection:'rtl'},passwordInputWrap:{flexDirection:'row',alignItems:'center',justifyContent:'center'},passwordInput:{flex:1,paddingLeft:14,textAlign:'right',writingDirection:'ltr'},passwordEye:{width:28,height:40,marginLeft:10,alignItems:'center',justifyContent:'center'},eyeShape:{width:19,height:13,borderWidth:1.5,borderColor:'#B7FF30',borderRadius:10,alignItems:'center',justifyContent:'center'},eyePupil:{width:5,height:5,borderRadius:3,backgroundColor:'#B7FF30'},eyeSlash:{position:'absolute',width:22,height:1.5,backgroundColor:'#B7FF30',transform:[{rotate:'-35deg'}]},button:{height:53,backgroundColor:'#B7FF30',borderRadius:13,alignItems:'center',justifyContent:'center',marginTop:13},buttonText:{fontSize:14,fontWeight:'800',color:'#0B1411'},arrow:{fontSize:17},disabled:{opacity:.55},back:{minHeight:44,paddingVertical:10,justifyContent:'center'},backText:{color:'#D3EFA4',textAlign:'center',fontSize:13},message:{fontSize:13,lineHeight:20,textAlign:'right',marginTop:15,padding:12,borderRadius:12,borderWidth:1},messageError:{color:'#FFD1D1',borderColor:'#9A4242',backgroundColor:'#451E21'},messageSuccess:{color:'#DFFFAE',borderColor:'#557744',backgroundColor:'#263820'},messageInfo:{color:'#F6D795',borderColor:'#6F5B31',backgroundColor:'#352D1D'},
  codeHint:{color:'#A9B9B0',fontSize:12,lineHeight:18,textAlign:'center',marginTop:16,marginBottom:-6},legal:{flexDirection:'row',flexWrap:'wrap',justifyContent:'center',alignItems:'center',gap:4,marginTop:14},legalLink:{color:'#D3EFA4',fontSize:12,padding:8},legalSep:{width:1,height:14,backgroundColor:'#2C4034'},waLink:{flexDirection:'row',alignItems:'center',gap:5,padding:8},waLinkText:{color:'#D3EFA4',fontSize:12},
  phoneRow:{flexDirection:'row',direction:'ltr',gap:8},phonePrefix:{height:52,paddingHorizontal:12,flexDirection:'row',alignItems:'center',gap:8,borderWidth:1,borderColor:'#405449',borderRadius:13,backgroundColor:'#0F1A13'},phonePrefixText:{fontFamily:'Tajawal_700Bold',color:'#fff',fontSize:16,writingDirection:'ltr'},phoneInput:{flex:1,textAlign:'left',writingDirection:'ltr',letterSpacing:0.5},
  dupHint:{paddingVertical:8,paddingHorizontal:12,borderRadius:12,borderWidth:1,borderColor:'#6F5B31',backgroundColor:'#352D1D',gap:0,marginBottom:2},dupHintText:{color:'#F6D795',fontSize:12.5,lineHeight:20,textAlign:'right'},dupHintLink:{color:'#F6D795',fontSize:13,fontWeight:'800',textAlign:'right',textDecorationLine:'underline'},
  consent:{color:'#A9B9B0',fontSize:12,lineHeight:19,textAlign:'right',marginTop:14},consentLink:{color:'#D3EFA4',textDecorationLine:'underline'},
  methodRow:{flexDirection:'row-reverse',gap:6,padding:4,borderRadius:14,backgroundColor:'#0F1A13',borderWidth:1,borderColor:'#2C4034',marginBottom:4},methodPill:{flex:1,minHeight:40,borderRadius:10,alignItems:'center',justifyContent:'center'},methodPillOn:{backgroundColor:'#B7FF30'},methodText:{color:'#A9B9B0',fontSize:13.5,fontWeight:'800'},methodTextOn:{color:'#0B1411'},
  passwordInputFrame:{height:52,borderWidth:1,borderColor:'#405449',borderRadius:13,backgroundColor:'#0F1A13',position:'relative'},
};
const authLightColors: Record<string,string> = {'#0B1411':'#F3F6F2','#142119':'#FFFFFF','#0F1A13':'#F3F6F2','#17251C':'#EDF3ED','#fff':'#18251C','#A9B9B0':'#58675D','#B8C8BE':'#58675D','#E4EEE7':'#24352A','#839188':'#65746A','#DFFFAD':'#365600','#DFFFAE':'#365600','#D3EFA4':'#365600','#2C4034':'#D5DFD6','#405449':'#C5D2C7','#F6D795':'#755A00','#FFD1D1':'#A33420','#451E21':'#FBE9E7','#263820':'#EAF3DF','#352D1D':'#FFF4D6'};
function authStyles(theme: 'dark' | 'light'): Record<string, any> {
  if (theme === 'dark') return StyleSheet.create(authStyleDefinitions as never) as Record<string, any>;
  const styles = Object.fromEntries(Object.entries(authStyleDefinitions).map(([name, style]) => [name, Object.fromEntries(Object.entries(style).map(([key,value]) => [key, typeof value === 'string' && /color/i.test(key) ? (key === 'color' && value === '#0B1411' ? '#18251C' : authLightColors[value] ?? (key === 'borderColor' ? '#D5DFD6' : value)) : value]))]));
  return StyleSheet.create(styles as never) as Record<string, any>;
}

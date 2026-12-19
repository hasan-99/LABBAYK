import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { confirmDialog } from '@/components/ConfirmDialog';
import { readAppLook, rememberAppLook } from '@/lib/app-look';
import { isSchemaError } from '@/lib/postgrest-errors';
import { supabase } from '@/lib/supabase';

type Palette = { text: string; muted: string; border: string; primary: string };
type Loaded = { state: 'loading' } | { state: 'ready'; living: boolean } | { state: 'missing' } | { state: 'failed' };

async function loadLook(): Promise<Loaded> {
  if (!supabase) return { state: 'failed' };
  try {
    const { data, error } = await supabase.rpc('get_app_look');
    if (error) return { state: isSchemaError(error) ? 'missing' : 'failed' };
    const living = readAppLook(data);
    return living === null ? { state: 'failed' } : { state: 'ready', living };
  } catch { return { state: 'failed' }; }
}

async function saveLook(living: boolean): Promise<boolean | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('set_app_look', { p_living: living });
    return error ? null : readAppLook(data);
  } catch { return null; }
}

/** The administrator's switch for the customers' new look: on for everyone, or back to the usual look. */
export function AdminLookRow({ palette: c }: { palette: Palette }) {
  const [look, setLook] = useState<Loaded>({ state: 'loading' });
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    let active = true;
    void loadLook().then((next) => { if (active) setLook(next); });
    return () => { active = false; };
  }, []);
  const change = async (next: boolean) => {
    if (saving || look.state !== 'ready') return;
    setSaving(true); setProblem(false);
    const saved = await saveLook(next);
    setSaving(false);
    if (saved === null) { setProblem(true); return; }
    setLook({ state: 'ready', living: saved });
    rememberAppLook(saved);
  };
  const living = look.state === 'ready' && look.living;
  const requestChange = async () => {
    if (saving || look.state !== 'ready') return;
    const next = !living;
    const confirmed = await confirmDialog(
      next ? 'تشغيل الشكل الجديد؟' : 'إيقاف الشكل الجديد؟',
      next
        ? 'رح ينعرض الشكل الجديد لكل الزباين.'
        : 'رح يرجع التطبيق للشكل العادي عند كل الزباين.',
      next ? 'شغّل الشكل' : 'إيقاف الشكل',
      { danger: !next },
    );
    if (confirmed) await change(next);
  };
  const hint = problem ? 'ما قدرنا نغيّر الشكل. جرّب مرة ثانية.'
    : look.state === 'missing' ? 'الميزة لسا مو مفعّلة بقاعدة البيانات.'
    : look.state === 'failed' ? 'ما قدرنا نقرا الحالة. افتح الصفحة مرة ثانية.'
    : living ? 'شغّال: الزباين شايفين الشكل الجديد. طفّيه لترجع للشكل العادي.'
    : 'موقوف: الزباين شايفين الشكل العادي. شغّلو لتجرّب الشكل الجديد.';
  const ready = look.state === 'ready' && !saving;
  // the same row and switch as «المظهر» below it: the whole row is the button
  return <Pressable disabled={!ready} onPress={() => void requestChange()} accessibilityRole="switch" accessibilityState={{ checked: living, disabled: !ready, busy: saving }} accessibilityLabel="الشكل الجديد للزباين" style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 60, paddingHorizontal: 14, paddingVertical: 10 }}>
    <SymbolView name={{ ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' }} tintColor={c.muted} size={19} />
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ color: c.text, fontSize: 14.5, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>الشكل الجديد للزباين</Text>
      <Text style={{ color: problem ? '#FF8A7A' : c.muted, fontSize: 12.5, lineHeight: 18, textAlign: 'right', writingDirection: 'rtl', marginTop: 1 }}>{hint}</Text>
    </View>
    {look.state === 'loading' || saving ? <ActivityIndicator color={c.primary} />
      : look.state === 'ready' ? <View style={{ width: 46, height: 27, borderRadius: 14, backgroundColor: living ? c.primary : c.border, justifyContent: 'center', paddingHorizontal: 3 }}><View style={{ alignSelf: living ? 'flex-start' : 'flex-end', width: 21, height: 21, borderRadius: 11, backgroundColor: '#F5F5F5' }} /></View>
      : null}
  </Pressable>;
}

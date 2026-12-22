import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { confirmDialog } from '@/components/ConfirmDialog';
import { Pressable } from '@/components/PressableFeedback';
import { lastSeen, rememberSeen } from '@/lib/last-seen';
import { supabase } from '@/lib/supabase';

type Palette = { text: string; muted: string; surface: string; border: string };

/**
 * «متاح للشغل» for the signed-in admin, at the top of «حسابي والإعدادات». While it is off, no admin-work
 * notification reaches this admin (the server drops them). Shows nothing until the server answers, and
 * nothing at all on a database without the admin_available_for_work migration.
 */
export function AdminDutyBar({ palette: c, light, round }: { palette: Palette; light: boolean; round: number }) {
  const [available, setAvailable] = useState<boolean | null>(() => lastSeen<boolean>('admin-duty'));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.rpc('my_admin_duty').then(({ data, error }) => { if (!error && typeof data === 'boolean') { rememberSeen('admin-duty', data); if (live) setAvailable(data); } });
    return () => { live = false; };
  }, [round]);

  if (available === null) return null;

  const tone = available
    ? { fg: light ? '#287A55' : '#52D5A0', bg: light ? 'rgba(40,122,85,0.10)' : 'rgba(82,213,160,0.12)', line: light ? 'rgba(40,122,85,0.45)' : 'rgba(82,213,160,0.5)' }
    : { fg: light ? '#A86400' : '#FFB44A', bg: light ? 'rgba(168,100,0,0.10)' : 'rgba(255,180,74,0.10)', line: light ? 'rgba(168,100,0,0.45)' : 'rgba(255,180,74,0.55)' };

  const press = async () => {
    if (!supabase || saving) return;
    const next = !available;
    const ok = next
      ? await confirmDialog('ترجع متاح للشغل؟', 'رح ترجع توصلك إشعارات الطلبات الجديدة والتنبيهات متل العادة.', 'صرت متاح')
      : await confirmDialog('توقّف عن استقبال الطلبات؟', 'ما رح يوصلك أي إشعار عن شغل الإدارة (طلبات جديدة، تسعير، تنبيهات) لحتى ترجع متاح. الطلبات بتروح لباقي الأدمنية المتاحين.', 'صرت مو متاح', { danger: true });
    if (!ok) return;
    setSaving(true);
    setFailed(false);
    const { data, error } = await supabase.rpc('set_my_admin_duty', { p_available: next });
    setSaving(false);
    if (error || typeof data !== 'boolean') { setFailed(true); return; }
    rememberSeen('admin-duty', data);
    setAvailable(data);
  };

  return (
    <View style={{ gap: 6 }}>
      <Pressable accessibilityRole="switch" accessibilityState={{ checked: available, busy: saving }} accessibilityLabel={available ? 'متاح للشغل' : 'مو متاح للشغل'} onPress={() => void press()}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: tone.line, backgroundColor: tone.bg }}>
        <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: tone.fg }} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: c.text, fontSize: 15.5, fontWeight: '900', textAlign: 'right' }}>{available ? 'متاح للشغل' : 'مو متاح للشغل'}</Text>
          <Text style={{ color: c.muted, fontSize: 12.5, textAlign: 'right' }}>{available ? 'بتوصلك الطلبات والتنبيهات' : 'ما عم يوصلك أي إشعار إدارة'}</Text>
        </View>
        {saving ? <ActivityIndicator size="small" color={tone.fg} /> : (
          <View style={{ width: 46, height: 27, borderRadius: 14, backgroundColor: available ? tone.fg : c.border, justifyContent: 'center', paddingHorizontal: 3 }}>
            <View style={{ alignSelf: available ? 'flex-start' : 'flex-end', width: 21, height: 21, borderRadius: 11, backgroundColor: '#F5F5F5' }} />
          </View>
        )}
      </Pressable>
      {failed ? <Text style={{ color: tone.fg, fontSize: 12.5, textAlign: 'right' }}>ما انحفظ التغيير. تأكد من النت وجرّب مرة تانية.</Text> : null}
    </View>
  );
}

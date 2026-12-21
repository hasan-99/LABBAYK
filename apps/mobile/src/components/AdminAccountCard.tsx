import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { useLoginIdentity, usePasswordStatus } from '@/hooks/useAccountLogin';
import { loginPhoneLabel, ltrText } from '@/lib/phone-login';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string };

/** The short card on «حسابي والإعدادات»: who this is and the way to the edit page. The details live there. */
export function AdminAccountCard({ palette: c, onEdit }: { palette: Palette; onEdit: () => void }) {
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={styles.row}>
        <View style={[styles.avatar, { backgroundColor: c.raised }]}>
          <SymbolView name={{ ios: 'person.crop.circle', android: 'admin_panel_settings', web: 'admin_panel_settings' }} size={25} tintColor={c.primary} />
        </View>
        <View style={styles.identity}>
          <Text style={[styles.name, { color: c.text }]}>مدير لَبّيك</Text>
          <Text style={[styles.role, { color: c.muted }]}>حساب الإدارة</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="تعديل الحساب" onPress={onEdit} style={[styles.edit, { backgroundColor: c.primary }]}>
          <SymbolView name={{ ios: 'pencil', android: 'edit', web: 'edit' }} size={17} tintColor={c.background} />
          <Text style={{ color: c.background, fontSize: 15, fontWeight: '900' }}>تعديل</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** The account's sign-in details (email, mobile number, password), shown at the top of «تعديل الحساب». */
export function AdminAccountDetails({ palette: c, email }: { palette: Palette; email: string }) {
  const { phone } = useLoginIdentity();
  const { status } = usePasswordStatus();
  const passwordLabel = status === 'set' ? 'مضبوطة' : status === 'none' ? 'غير مضبوطة' : 'تعذّر التحقق';
  return (
    <View style={[styles.card, styles.detailsCard, { backgroundColor: c.surface, borderColor: c.border }]}>
      {email.includes('@') ? (
        <View style={styles.row}>
          <SymbolView name={{ ios: 'envelope', android: 'mail', web: 'mail' }} size={18} tintColor={c.muted} />
          <Text style={[styles.label, { color: c.muted }]}>الإيميل</Text>
          <Text selectable style={[styles.value, { color: c.text }]}>{ltrText(email)}</Text>
        </View>
      ) : null}
      <View style={styles.row}>
        <SymbolView name={{ ios: 'phone', android: 'phone', web: 'phone' }} size={18} tintColor={c.muted} />
        <Text style={[styles.label, { color: c.muted }]}>رقم الموبايل</Text>
        {phone === undefined ? <ActivityIndicator size="small" color={c.muted} /> :
          <Text selectable style={[styles.value, { color: phone ? c.text : c.muted }]}>{phone ? ltrText(loginPhoneLabel(phone)) : 'غير مربوط'}</Text>}
      </View>
      <View style={styles.row}>
        <SymbolView name={{ ios: 'lock', android: 'lock', web: 'lock' }} size={18} tintColor={c.muted} />
        <Text style={[styles.label, { color: c.muted }]}>كلمة السر</Text>
        {status === null ? <ActivityIndicator size="small" color={c.muted} /> :
          <Text style={[styles.value, { color: status === 'set' ? c.primary : c.muted }]}>{passwordLabel}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { direction: 'rtl', padding: 14, gap: 12, borderWidth: 1, borderRadius: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  identity: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, fontWeight: '900', textAlign: 'right' },
  role: { fontSize: 13, textAlign: 'right' },
  edit: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 14, minHeight: 44, borderRadius: 14 },
  detailsCard: { gap: 10 },
  label: { flexGrow: 1, fontSize: 14, fontWeight: '700', textAlign: 'right' },
  value: { flexShrink: 1, fontSize: 14, fontWeight: '600', textAlign: 'left' },
});

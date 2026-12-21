import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '@/lib/supabase';

/** What the app owner may switch on for an ordinary admin. Everything else an admin does needs no permission. */
export type AdminPermission = 'drivers' | 'stores' | 'announce' | 'offers' | 'hours' | 'money';
export type AdminAccess = { owner: boolean; permissions: AdminPermission[] };

export const ADMIN_PERMISSIONS: { key: AdminPermission; title: string; hint: string }[] = [
  { key: 'announce', title: 'إشعار للزباين', hint: 'بيشوف القسم وبيبعت إشعارات للزباين' },
  { key: 'offers', title: 'عروض لَبّيك', hint: 'بيشوف العروض وبيعدّل هدية الترحيب وبيهدي توصيلة' },
  { key: 'drivers', title: 'قبول ورفض السائقين', hint: 'بيقبل وبيرفض طلبات الانضمام وبيعمل روابط دعوة' },
  { key: 'stores', title: 'تعديل المحلات والأصناف', hint: 'بيضيف وبيعدّل وبيحذف محل أو صنف أو عرض' },
  { key: 'hours', title: 'أوقات التوصيل', hint: 'بيفتح وبيسكّر التوصيل وبيعدّل الساعات' },
  { key: 'money', title: 'المال', hint: 'بيشوف صفحة المال وبيسجّل دفعات السائقين' },
];

// Everything, as before the permissions existed: what the app shows until the server answers, and on a
// database without the feature. The server refuses a forbidden change by itself either way.
const FULL: AdminAccess = { owner: false, permissions: ADMIN_PERMISSIONS.map((entry) => entry.key) };
const KEYS = new Set<string>(FULL.permissions);

export function readAdminAccess(value: unknown): AdminAccess | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  if (!Array.isArray(source.permissions)) return null;
  return { owner: source.owner === true, permissions: source.permissions.filter((entry): entry is AdminPermission => typeof entry === 'string' && KEYS.has(entry)) };
}

const known = new Map<string, { access: AdminAccess; at: number }>();
const asking = new Map<string, Promise<AdminAccess | null>>();
function ask(userId: string): Promise<AdminAccess | null> {
  let answer = asking.get(userId);
  if (!answer) {
    answer = (async () => {
      if (!supabase) return null;
      try {
        const { data, error } = await supabase.rpc('my_admin_access');
        const access = error ? null : readAdminAccess(data);
        if (access) known.set(userId, { access, at: Date.now() });
        return access;
      } catch { return null; } finally { asking.delete(userId); }
    })();
    asking.set(userId, answer);
  }
  return answer;
}

/**
 * The signed-in admin's permissions. `round` asks again (not more than twice a minute), and so does coming
 * back to the app, so a permission the owner switches shows up without signing out.
 */
export function useAdminAccess(userId: string, round = 0): { owner: boolean; can: (permission: AdminPermission) => boolean } {
  const [access, setAccess] = useState<AdminAccess>(() => known.get(userId)?.access ?? FULL);
  useEffect(() => {
    let live = true;
    const refresh = () => {
      const last = known.get(userId);
      void (last && Date.now() - last.at < 30_000 ? Promise.resolve(last.access) : ask(userId)).then((next) => { if (live && next) setAccess(next); });
    };
    refresh();
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
    return () => { live = false; listener.remove(); };
  }, [userId, round]);
  return { owner: access.owner, can: (permission) => access.owner || access.permissions.includes(permission) };
}

/** The server's «you lack this permission» answer, in words for the admin; '' for any other failure. */
export function permissionRefusal(error: { message?: string } | null | undefined): string {
  return (error?.message ?? '').includes('Admin permission required') ? 'ما عندك صلاحية لهالشغلة. اطلبها من صاحب التطبيق.' : '';
}

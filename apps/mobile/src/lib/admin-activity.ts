import { ADMIN_PERMISSIONS } from '@/lib/admin-access';
import { supabase } from '@/lib/supabase';
import { moneyText } from './money';

/** The owner's «سجل الأدمنية»: one line per thing an admin did. Read with `owner_admin_activity`. */
export type ActivityKind = 'orders' | 'money' | 'stores' | 'drivers' | 'customers' | 'settings';
export type ActivityRow = {
  id: number; at: string; actorId: string; actor: string; actorOwner: boolean; action: string; kind: ActivityKind;
  entityType: string; entityId: string; reason: string; before: Record<string, unknown>; after: Record<string, unknown>;
  person: string; driver: string; driverBefore: string; store: string;
};
export type ActivityAdmin = { id: string; name: string; owner: boolean };
export type ActivityPage = { rows: ActivityRow[]; more: boolean; admins: ActivityAdmin[] };
export type ActivityLoad = { kind: 'ready'; page: ActivityPage } | { kind: 'missing' } | { kind: 'failed' };

export const ACTIVITY_KINDS: { key: ActivityKind; title: string }[] = [
  { key: 'orders', title: 'الطلبات' },
  { key: 'money', title: 'المصاري' },
  { key: 'stores', title: 'المحلات والأصناف' },
  { key: 'drivers', title: 'السائقين' },
  { key: 'customers', title: 'الزباين' },
  { key: 'settings', title: 'الإعدادات والصلاحيات' },
];

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const kinds = new Set<string>(ACTIVITY_KINDS.map((kind) => kind.key));

export function readActivityPage(value: unknown): ActivityPage | null {
  const data = record(value);
  if (!Array.isArray(data.rows)) return null;
  const rows = data.rows.flatMap((entry): ActivityRow[] => {
    const row = record(entry);
    if (typeof row.id !== 'number' || typeof row.at !== 'string' || typeof row.action !== 'string') return [];
    return [{
      id: row.id, at: row.at, actorId: text(row.actor_id), actor: text(row.actor) || 'بدون اسم', actorOwner: row.actor_owner === true,
      action: row.action, kind: kinds.has(text(row.kind)) ? text(row.kind) as ActivityKind : 'settings',
      entityType: text(row.entity_type), entityId: text(row.entity_id), reason: text(row.reason),
      before: record(row.before), after: record(row.after),
      person: text(row.person), driver: text(row.driver), driverBefore: text(row.driver_before), store: text(row.store),
    }];
  });
  const admins = (Array.isArray(data.admins) ? data.admins : []).flatMap((entry): ActivityAdmin[] => {
    const row = record(entry);
    return typeof row.user_id === 'string' && row.user_id ? [{ id: row.user_id, name: text(row.name) || 'بدون اسم', owner: row.owner === true }] : [];
  });
  return { rows, more: data.more === true, admins };
}

export async function loadActivity(filter: { admin: string | null; kind: ActivityKind | null; before?: number | null }): Promise<ActivityLoad> {
  if (!supabase) return { kind: 'failed' };
  try {
    const args: { p_limit: number; p_admin?: string; p_kind?: string; p_before?: number } = { p_limit: 40 };
    if (filter.admin) args.p_admin = filter.admin;
    if (filter.kind) args.p_kind = filter.kind;
    if (filter.before) args.p_before = filter.before;
    const { data, error } = await supabase.rpc('owner_admin_activity', args);
    if (error) return { kind: error.code === 'PGRST202' || error.code === '42883' ? 'missing' : 'failed' };
    const page = readActivityPage(data);
    return page ? { kind: 'ready', page } : { kind: 'failed' };
  } catch { return { kind: 'failed' }; }
}

const numbers = new Intl.NumberFormat('en-US');
const amount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? moneyText(Math.abs(value)) : ''; // stored amounts are hundredths of a pound
const clock = (value: unknown) => typeof value === 'number' ? `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}` : '';
const join = (...parts: string[]) => parts.filter(Boolean).join(' · ');
const STATUS: Record<string, string> = { shopping: 'عم يشتري', purchased: 'اشترى الأغراض', delivering: 'بالطريق للزبون', delivered: 'تم التسليم', settled: 'تم التسليم', accepted: 'استلم الطلب', assigned: 'استلم الطلب' };
const STORE_FIELDS: Record<string, string> = { open_hour: 'ساعات الدوام', close_hour: 'ساعات الدوام', area: 'العنوان', logo_path: 'اللوغو', cover_path: 'صورة الغلاف', kind: 'النوع', tags: 'النوع', icon: 'الأيقونة', tone: 'اللون' };
const ITEM_FIELDS: Record<string, string> = { name: 'الاسم', unit: 'الوحدة', description: 'الوصف', category: 'القسم', emoji: 'الأيقونة', image_path: 'الصورة' };
const fields = (changed: Record<string, unknown>, names: Record<string, string>) => [...new Set(Object.keys(changed).map((key) => names[key]).filter(Boolean))].join('، ');

export type ActivityLine = { icon: string; what: string; more: string };

/** What the line says. Unknown actions (a newer database) fall back to the reason the server stored. */
export function describeActivity(row: ActivityRow): ActivityLine {
  const { action, after, before } = row;
  const order = row.entityType === 'order' && row.entityId ? ` \u2066#${row.entityId.slice(0, 6)}\u2069` : '';
  const label = text(after._label) || text(before._label);
  const shop = text(after._store) || text(before._store) || row.store;
  const has = (key: string) => key in after || key in before;
  switch (action) {
    case 'set_order_delivery_quote': return { icon: '💰', what: `سعّر طلب${order}`, more: join(amount(after.delivery_fee_minor) && `أجرة ${amount(after.delivery_fee_minor)}`, after.sent_to_store === true ? 'انبعت للمحل' : '', row.driver && `للسائق ${row.driver}`) };
    case 'offer_order_to_driver': return { icon: '📤', what: `بعت طلب${order} للسائقين`, more: row.driver ? `للسائق ${row.driver}` : 'لكل السائقين المتاحين' };
    case 'send_order_to_store': return { icon: '🏪', what: `حوّل طلب${order} لمحل`, more: join(row.store, row.driver && `السائق: ${row.driver}`) };
    case 'ring_store_order': return { icon: '🔔', what: `ذكّر المحل بطلب${order}`, more: row.store };
    case 'continue_store_order': return { icon: '▶️', what: `كمّل طلب${order} كطلب عادي`, more: 'بعد رفض المحل' };
    case 'transfer_order_driver': return { icon: '↪️', what: `نقل طلب${order} لسائق تاني`, more: row.driverBefore && row.driver ? `من ${row.driverBefore} لـ ${row.driver}` : row.driver };
    case 'admin_step_order_for_driver': return { icon: '⏩', what: `كمّل مرحلة عن السائق بطلب${order}`, more: join(STATUS[text(after.status)] ?? '', amount(after.amount_minor)) };
    case 'cancel_order': return { icon: '❌', what: `لغى طلب${order}`, more: row.reason && `السبب: ${row.reason}` };
    case 'pause_order': return { icon: '⏸️', what: `وقّف طلب${order} مؤقتاً`, more: 'بسبب بلاغ' };
    case 'open_admin_order_review': return { icon: '🚩', what: `فتح بلاغ على طلب${order}`, more: row.reason };
    case 'resolve_order_dispute': return { icon: '✅', what: `حلّ بلاغ طلب${order}`, more: row.reason };
    case 'admin_confirm_delivery': return { icon: '✅', what: `أكّد تسليم طلب${order}`, more: row.reason };
    case 'settle_cash_order': return { icon: '💵', what: `سوّى حساب طلب${order}`, more: row.reason };
    case 'reverse_cash_settlement': return { icon: '↩️', what: `رجّع تسوية طلب${order}`, more: row.reason };
    case 'top_up_driver_wallet': return { icon: '💵', what: 'سجّل دفعة من سائق', more: join(row.person, amount(after.amount_minor)) };
    case 'adjust_driver_wallet': return { icon: '🧮', what: 'عدّل رصيد سائق', more: join(row.person, amount(after.amount_minor), row.reason) };
    case 'reverse_driver_wallet_entry': return { icon: '↩️', what: 'رجّع حركة برصيد سائق', more: join(row.person, amount(after.amount_minor), row.reason) };
    case 'block_customer_orders': return { icon: '🚫', what: 'حظر زبون من الطلب', more: join(row.person, row.reason) };
    case 'unblock_customer_orders': return { icon: '✅', what: 'فك حظر زبون', more: row.person };
    case 'gift_delivery': return { icon: '🎁', what: 'أعطى زبون توصيلة هدية', more: row.person };
    case 'send_announcement': return { icon: '📣', what: 'بعت إشعار للزباين', more: join(text(after.title), text(after.recipient_label) ? `لـ ${text(after.recipient_label)}` : typeof after.recipients === 'number' ? `${numbers.format(after.recipients)} زبون` : '') };
    case 'create_driver_invite': return { icon: '🔗', what: 'عمل رابط دعوة لسائق', more: '' };
    case 'driver_accept': return { icon: '✅', what: 'قبل سائق جديد', more: row.person };
    case 'driver_reject': return { icon: '❌', what: 'رفض طلب سائق', more: row.person };
    case 'owner_remove_driver': return { icon: '🗑️', what: 'شال سائق', more: row.person };
    case 'owner_add_admin': return { icon: '➕', what: 'ضاف أدمن', more: row.person };
    case 'owner_remove_admin': return { icon: '➖', what: 'شال أدمن', more: row.person };
    case 'owner_grant_permission':
    case 'owner_revoke_permission': {
      const key = row.reason.replace('Permission:', '').trim();
      const title = ADMIN_PERMISSIONS.find((permission) => permission.key === key)?.title ?? key;
      return action === 'owner_grant_permission' ? { icon: '🔑', what: `أعطى صلاحية «${title}»`, more: row.person } : { icon: '🔒', what: `سحب صلاحية «${title}»`, more: row.person };
    }
    case 'owner_admin_available': return { icon: '🟢', what: 'خلّى أدمن متاح للشغل', more: row.person };
    case 'owner_admin_unavailable': return { icon: '⚪', what: 'خلّى أدمن مو متاح للشغل', more: row.person };
    case 'update_user_profile': return { icon: '✏️', what: 'عدّل بيانات مستخدم', more: row.person };
    case 'set_welcome_offer': return { icon: '🎁', what: 'عدّل عرض أول طلب', more: after.welcome_enabled === true ? join('شغّال', typeof after.welcome_free_orders === 'number' ? `${after.welcome_free_orders} طلبات ببلاش` : '') : 'موقّف' };
    case 'set_home_deals': return { icon: '🔥', what: after.enabled === true ? 'شغّل «عروض اليوم» بالرئيسية' : 'وقّف «عروض اليوم» بالرئيسية', more: '' };
    case 'set_top_ordered': return { icon: '🔥', what: after.enabled === true ? 'شغّل «الأكتر طلباً» بالرئيسية' : 'وقّف «الأكتر طلباً» بالرئيسية', more: '' };
    case 'set_delivery_time_offer': {
      const at = (value: unknown) => typeof value === 'number' ? `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}` : '';
      const hours = at(after.from_minute) && at(after.to_minute) ? `من ${at(after.from_minute)} لـ ${at(after.to_minute)}` : '';
      return { icon: '🛵', what: 'عدّل عرض التوصيل بوقت محدد', more: after.enabled === true ? join('شغّال', hours, typeof after.fee_minor === 'number' ? `التوصيل بـ ${moneyText(after.fee_minor)}` : '') : 'موقّف' };
    }
    case 'set_store_owner_accepts': return { icon: '🏪', what: after.owner_accepts_orders === true ? 'فعّل استقبال الطلبات عند صاحب المحل' : 'وقّف استقبال الطلبات عند صاحب المحل', more: row.store };
    case 'stores_insert': return { icon: '🏪', what: 'ضاف محل', more: label };
    case 'stores_delete': return { icon: '🗑️', what: 'حذف محل', more: label };
    case 'stores_update':
      if (has('visible')) return { icon: after.visible === false ? '🙈' : '👁️', what: after.visible === false ? 'خفى محل' : 'رجّع محل ظاهر', more: label };
      if (has('paused_until')) return { icon: after.paused_until ? '⏸️' : '▶️', what: after.paused_until ? 'وقّف محل مؤقتاً' : 'رجّع فتح محل', more: label };
      if (has('name')) return { icon: '✏️', what: 'غيّر اسم محل', more: join(`${text(before.name)} ← ${text(after.name)}`) };
      return { icon: '✏️', what: 'عدّل بيانات محل', more: join(label, fields(after, STORE_FIELDS)) };
    case 'store_items_insert': return { icon: '➕', what: 'ضاف صنف', more: join(label, shop) };
    case 'store_items_delete': return { icon: '🗑️', what: 'حذف صنف', more: join(label, shop) };
    case 'store_items_update':
      if (has('sold_out_until')) return { icon: after.sold_out_until ? '⛔' : '✅', what: after.sold_out_until ? 'علّم صنف «خلص»' : 'رجّع صنف متوفر', more: join(label, shop) };
      if (has('fixed_price_minor')) return { icon: '✏️', what: 'عدّل سعر صنف', more: join(`${label}: ${amount(before.fixed_price_minor) || 'بدون سعر'} ← ${amount(after.fixed_price_minor) || 'بدون سعر'}`, shop) };
      if (has('offer_price_minor')) return { icon: '🔥', what: after.offer_price_minor == null ? 'شال خصم عن صنف' : 'حط خصم على صنف', more: join(amount(after.offer_price_minor) ? `${label}: سعر العرض ${amount(after.offer_price_minor)}` : label, shop) };
      return { icon: '✏️', what: 'عدّل صنف', more: join(label, shop, fields(after, ITEM_FIELDS)) };
    case 'store_offers_insert': return { icon: '🎁', what: 'ضاف عرض لمحل', more: join(shop, label) };
    case 'store_offers_delete': return { icon: '🗑️', what: 'حذف عرض محل', more: join(shop, label) };
    case 'store_offers_update': return { icon: '🎁', what: has('active') ? (after.active === false ? 'وقّف عرض محل' : 'شغّل عرض محل') : 'عدّل عرض محل', more: join(shop, label) };
    case 'store_contacts_insert':
    case 'store_contacts_update':
    case 'store_contacts_delete': return { icon: '☎️', what: 'عدّل رقم محل', more: shop };
    case 'store_managers_insert': return { icon: '👤', what: 'ربط صاحب محل', more: join(text(after._user), shop) };
    case 'store_managers_delete': return { icon: '👤', what: 'فك ربط صاحب محل', more: join(text(before._user), shop) };
    case 'delivery_hours_insert':
    case 'delivery_hours_update':
      if (after.closed_by_admin === true) return { icon: '🔴', what: 'سكّر التوصيل', more: '' };
      if (after.closed_by_admin === false) return { icon: '🟢', what: 'فتح التوصيل', more: '' };
      if (has('forced_open_until')) return { icon: after.forced_open_until ? '🟢' : '🕘', what: after.forced_open_until ? 'فتح التوصيل برا الدوام' : 'رجّع التوصيل عالدوام العادي', more: '' };
      return { icon: '🕘', what: 'عدّل ساعات التوصيل', more: join(clock(after.open_minute) && `يفتح ${clock(after.open_minute)}`, clock(after.close_minute) && `يسكّر ${clock(after.close_minute)}`) };
    default: return { icon: '📝', what: row.reason || action, more: '' };
  }
}

const pad = (value: number) => String(value).padStart(2, '0');
/** «اليوم» / «مبارح» / 21/12 for the day header, in the phone's own time. */
export function activityDay(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const start = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((start(now) - start(date)) / 86400000);
  return days === 0 ? 'اليوم' : days === 1 ? 'مبارح' : `${date.getDate()}/${date.getMonth() + 1}${date.getFullYear() === now.getFullYear() ? '' : `/${date.getFullYear()}`}`;
}
export function activityTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : `${date.getHours()}:${pad(date.getMinutes())}`;
}

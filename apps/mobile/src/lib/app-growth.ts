// Onboarding copy, store links, the share message, review-prompt timing and feedback validation.
// Pure values and functions only (no React Native imports) so scripts/test-app-growth.mjs can test them directly.

export const PLAY_PACKAGE_ID = 'com.hasan99.labbayk';
export const PLAY_STORE_WEB_URL = `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE_ID}`;
export const PLAY_STORE_MARKET_URL = `market://details?id=${PLAY_PACKAGE_ID}`;

export const SHARE_MESSAGE = [
  'بدك شي من السوق وما عندك وقت تطلع؟ 🛵',
  '',
  'مع لَبّيك، اطلب احتياجاتك بسهولة وخلي الباقي علينا.',
  '',
  'حمّل تطبيق لَبّيك:',
  PLAY_STORE_WEB_URL,
].join('\n');

// ---------- Onboarding ----------
export type OnboardingRole = 'customer' | 'driver';
export type OnboardingArt = 'welcome' | 'request' | 'address' | 'track' | 'driver-welcome' | 'offers' | 'shopping' | 'proof';
export type OnboardingSlide = { key: string; art: OnboardingArt; eyebrow: string; title: string; body: string; points: string[] };

// Bump the version only when the slides change enough that everyone should see them again.
export const ONBOARDING_VERSION = 1;
export const onboardingStorageKey = (role: OnboardingRole) => `labbayk:onboarding:v${ONBOARDING_VERSION}:${role}`;

// Every sentence describes something the current app really does (manual address entry, admin-set
// delivery fee, cash on delivery, up to 3 photos, status notifications). No GPS or live map claims.
const customerSlides: OnboardingSlide[] = [
  {
    key: 'welcome', art: 'welcome', eyebrow: 'أهلاً بك في لَبّيك',
    title: 'اطلب، والباقي علينا.',
    body: 'احتياجاتك اليومية من السوق لباب بيتك، بدمشق وريف دمشق.',
    points: ['طلبك بيوصل مع سائق من فريق لَبّيك', 'الدفع نقداً عند الاستلام'],
  },
  {
    key: 'request', art: 'request', eyebrow: 'الخطوة 1',
    title: 'اطلب احتياجاتك بسهولة',
    body: 'اكتب شو بدك متل ما بتحكي، وإذا بتحب حدد من وين تنشرى.',
    points: ['أرفق لحد 3 صور توضّح طلبك', 'فيك تعلّم الطلب «مستعجل» إذا ضروري'],
  },
  {
    key: 'address', art: 'address', eyebrow: 'الخطوة 2',
    title: 'حدد موقعك وأرسل طلبك',
    body: 'أضف عنوان التوصيل ورقم التواصل مرة وحدة، وبعدها أرسل طلبك بضغطة.',
    points: ['العنوان بينحفظ لطلباتك الجاية', 'أجرة التوصيل بتبينلك بالتطبيق'],
  },
  {
    key: 'track', art: 'track', eyebrow: 'الخطوة 3',
    title: 'تابع حالة طلبك حتى وصوله',
    body: 'من «طلباتي» بتشوف وين صار طلبك، وبتوصلك إشعارات مع كل تحديث.',
    points: ['قبول السائق، التسوق، الطريق، التسليم', 'وإذا صار شي، بلّغ الدعم من نفس الطلب'],
  },
];

const driverSlides: OnboardingSlide[] = [
  {
    key: 'driver-welcome', art: 'driver-welcome', eyebrow: 'أهلاً بك بفريق لَبّيك',
    title: 'جاهز تبلّش التوصيل؟',
    body: 'من هون بتستلم طلبات دمشق وريف دمشق وبتتابع كل طلب خطوة بخطوة.',
    points: ['كمّل ملفك الشخصي أول شي', 'خلّي الإشعارات مفعّلة لتوصلك العروض'],
  },
  {
    key: 'offers', art: 'offers', eyebrow: 'استقبال الطلبات',
    title: 'فعّل توفرك واستقبل العروض',
    body: 'شغّل التوفر من الرئيسية. بكل عرض بتشوف الطلب والمنطقة وأجرة التوصيل.',
    points: ['العرض إلو وقت محدود', 'اقبله أو اعتذر عنه'],
  },
  {
    key: 'shopping', art: 'shopping', eyebrow: 'تنفيذ الطلب',
    title: 'اشترِ الطلب وسجّل المبلغ',
    body: 'بعد القبول بتلاقي تفاصيل الطلب وعنوان الزبون ورقمه بصفحة الطلبات.',
    points: ['سجّل مبلغ المشتريات الفعلي', 'بعدها ابدأ التوصيل'],
  },
  {
    key: 'proof', art: 'proof', eyebrow: 'التسليم',
    title: 'وثّق التسليم وتابع سجلّك',
    body: 'عند التسليم صوّر إثبات التسليم وسجّل المبلغ اللي استلمته.',
    points: ['طلباتك المنجزة بتلاقيها بالسجل', 'لأي مشكلة تواصل مع الإدارة'],
  },
];

export function onboardingSlides(role: OnboardingRole): OnboardingSlide[] {
  return role === 'driver' ? driverSlides : customerSlides;
}

/** A customer account counts as new (and gets the intro after its first sign-in) for this many days. */
export const ACCOUNT_IS_NEW_DAYS = 7;
export function isNewAccount(createdAt: string | null | undefined, now: number, days = ACCOUNT_IS_NEW_DAYS): boolean {
  const created = createdAt ? Date.parse(createdAt) : NaN;
  if (!Number.isFinite(created)) return false;
  return now - created <= days * 24 * 60 * 60 * 1000;
}

/** Swipe distance (px) or speed needed to change page. */
export function swipeTarget(index: number, count: number, dx: number, vx: number, width: number): number {
  // Arabic reads right to left, so the next page comes in from the left: dragging the finger to the right moves forward.
  const passed = Math.abs(dx) > Math.max(48, width * 0.22) || Math.abs(vx) > 0.45;
  if (!passed) return index;
  const next = dx > 0 ? index + 1 : index - 1;
  return Math.min(count - 1, Math.max(0, next));
}

// ---------- In-app review timing ----------
export type ReviewPromptState = { firstSeenAt: number | null; lastPromptAt: number | null; promptCount: number };
export const emptyReviewPromptState: ReviewPromptState = { firstSeenAt: null, lastPromptAt: null, promptCount: 0 };
const DAY = 24 * 60 * 60 * 1000;
export const REVIEW_RULES = { minCompletedOrders: 2, minDaysSinceFirstSeen: 3, minDaysBetweenPrompts: 120, maxPrompts: 3 } as const;

/** Only after real use (2+ delivered orders, 3+ days), at most 3 times, at least 120 days apart. */
export function shouldAutoPromptReview(state: ReviewPromptState, completedOrders: number, now: number): boolean {
  if (completedOrders < REVIEW_RULES.minCompletedOrders) return false;
  if (!state.firstSeenAt || now - state.firstSeenAt < REVIEW_RULES.minDaysSinceFirstSeen * DAY) return false;
  if (state.promptCount >= REVIEW_RULES.maxPrompts) return false;
  if (state.lastPromptAt && now - state.lastPromptAt < REVIEW_RULES.minDaysBetweenPrompts * DAY) return false;
  return true;
}

export function parseReviewPromptState(raw: string | null): ReviewPromptState {
  if (!raw) return { ...emptyReviewPromptState };
  try {
    const value = JSON.parse(raw) as Partial<ReviewPromptState>;
    const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : null);
    return { firstSeenAt: num(value.firstSeenAt), lastPromptAt: num(value.lastPromptAt), promptCount: Math.max(0, Math.floor(num(value.promptCount) ?? 0)) };
  } catch {
    return { ...emptyReviewPromptState };
  }
}

// ---------- Feedback ----------
export type FeedbackCategory = 'suggestion' | 'problem';
export const FEEDBACK_MIN = 10;
export const FEEDBACK_MAX = 1000;

export function validateFeedback(message: string): string | null {
  const length = message.trim().length;
  if (length < FEEDBACK_MIN) return `اكتب ${FEEDBACK_MIN} أحرف على الأقل حتى نفهم ملاحظتك.`;
  if (length > FEEDBACK_MAX) return `الرسالة أطول من ${FEEDBACK_MAX} حرف. اختصرها شوي.`;
  return null;
}

/** Arabic message for a failed submission. Never echoes server text to the person. */
export function feedbackErrorText(error: { message?: string; code?: string } | null | undefined, online: boolean): string {
  if (!online) return 'ما في اتصال بالإنترنت. رسالتك محفوظة هون، جرّب لما يرجع النت.';
  const message = error?.message ?? '';
  if (/rate limit/i.test(message)) return 'وصلتنا عدة رسائل منك بآخر ساعة. جرّب بعد شوي، أو تواصل معنا مباشرة.';
  if (/sign in/i.test(message) || error?.code === 'PGRST301') return 'انتهت الجلسة. سجّل الدخول من جديد وجرّب.';
  if (/does not exist|could not find|PGRST202/i.test(message) || error?.code === 'PGRST202') return 'الخدمة غير متاحة حالياً. تواصل معنا عبر واتساب أو البريد.';
  return 'ما قدرنا نرسل رسالتك. تأكد من الاتصال وجرّب مرة ثانية.';
}

/** Random v4-style id used as the retry-safe key of one feedback draft. */
export function newClientKey(random: () => number = Math.random): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const value = (random() * 16) | 0;
    return (char === 'x' ? value : (value & 3) | 8).toString(16);
  });
}

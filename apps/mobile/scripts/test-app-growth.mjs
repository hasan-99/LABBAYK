import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/lib/app-growth.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const m = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const DAY = 24 * 60 * 60 * 1000;

// ---------- Store links and share message ----------
assert.equal(m.PLAY_PACKAGE_ID, 'com.hasan99.labbayk');
assert.equal(m.PLAY_STORE_WEB_URL, 'https://play.google.com/store/apps/details?id=com.hasan99.labbayk');
assert.equal(m.PLAY_STORE_MARKET_URL, 'market://details?id=com.hasan99.labbayk');
assert.ok(m.SHARE_MESSAGE.startsWith('بدك شي من السوق وما عندك وقت تطلع؟ 🛵'));
assert.ok(m.SHARE_MESSAGE.includes('مع لَبّيك، اطلب احتياجاتك بسهولة وخلي الباقي علينا.'));
assert.ok(m.SHARE_MESSAGE.trimEnd().endsWith(m.PLAY_STORE_WEB_URL), 'the link is the last line so apps can preview it');
assert.ok(!/مكافأة|نقاط مجانية|5 نجوم|five stars/i.test(m.SHARE_MESSAGE), 'no incentive or rating request in the share text');

// ---------- Onboarding content ----------
const customer = m.onboardingSlides('customer');
const driver = m.onboardingSlides('driver');
assert.equal(customer.length, 4);
assert.equal(driver.length, 4);
assert.deepEqual(customer.map((s) => s.title), ['اطلب، والباقي علينا.', 'اطلب احتياجاتك بسهولة', 'حدد موقعك وأرسل طلبك', 'تابع حالة طلبك حتى وصوله']);
assert.equal(customer[0].eyebrow, 'أهلاً بك في لَبّيك');
const all = (slides) => slides.map((s) => [s.eyebrow, s.title, s.body, ...s.points].join(' ')).join(' ');
// Customer slides never talk about driver work, and driver slides never describe placing an order.
assert.ok(!/عرض توصيل|اقبله|توفرك|إثبات التسليم/.test(all(customer)), 'customer slides contain driver instructions');
assert.ok(!/اطلب احتياجاتك|أرسل طلبك/.test(all(driver)), 'driver slides contain customer instructions');
// No claims the app does not support: GPS / live map, card payments, guaranteed delivery times, other cities.
for (const text of [all(customer), all(driver)]) {
  assert.ok(!/GPS|خريطة|تتبع مباشر|بطاقة|دقيقة|حلب|حمص|اللاذقية|كل سوريا/.test(text), `unsupported claim in: ${text}`);
}
assert.equal(new Set([...customer, ...driver].map((s) => s.key)).size, 8, 'slide keys are unique');
for (const slide of [...customer, ...driver]) {
  assert.ok(slide.title.length <= 32, `title too long for small phones: ${slide.title}`);
  assert.ok(slide.body.length <= 90, `body too long: ${slide.body}`);
  assert.ok(slide.points.length <= 2);
}
assert.equal(m.onboardingStorageKey('customer'), 'labbayk:onboarding:v1:customer');
assert.notEqual(m.onboardingStorageKey('customer'), m.onboardingStorageKey('driver'));

// ---------- Swipe (RTL: finger to the right = next page) ----------
assert.equal(m.swipeTarget(0, 4, 120, 0, 360), 1);
assert.equal(m.swipeTarget(1, 4, -120, 0, 360), 0);
assert.equal(m.swipeTarget(0, 4, -120, 0, 360), 0, 'cannot go before the first page');
assert.equal(m.swipeTarget(3, 4, 200, 0, 360), 3, 'cannot go past the last page');
assert.equal(m.swipeTarget(2, 4, 20, 0.1, 360), 2, 'a small drag springs back');
assert.equal(m.swipeTarget(2, 4, 30, 0.9, 360), 3, 'a quick flick counts');

// ---------- Review prompt timing ----------
const now = Date.parse('2026-12-01T10:00:00Z');
const seen = (days, extra = {}) => ({ firstSeenAt: now - days * DAY, lastPromptAt: null, promptCount: 0, ...extra });
assert.equal(m.shouldAutoPromptReview(seen(10), 1, now), false, 'needs 2 delivered orders');
assert.equal(m.shouldAutoPromptReview(seen(10), 2, now), true);
assert.equal(m.shouldAutoPromptReview(seen(2), 5, now), false, 'not during the first 3 days');
assert.equal(m.shouldAutoPromptReview({ firstSeenAt: null, lastPromptAt: null, promptCount: 0 }, 5, now), false);
assert.equal(m.shouldAutoPromptReview(seen(400, { lastPromptAt: now - 30 * DAY, promptCount: 1 }), 9, now), false, '120 days between prompts');
assert.equal(m.shouldAutoPromptReview(seen(400, { lastPromptAt: now - 121 * DAY, promptCount: 1 }), 9, now), true);
assert.equal(m.shouldAutoPromptReview(seen(900, { lastPromptAt: now - 300 * DAY, promptCount: 3 }), 9, now), false, 'never more than 3 times');
assert.deepEqual(m.parseReviewPromptState(null), { firstSeenAt: null, lastPromptAt: null, promptCount: 0 });
assert.deepEqual(m.parseReviewPromptState('{bad json'), { firstSeenAt: null, lastPromptAt: null, promptCount: 0 });
assert.deepEqual(m.parseReviewPromptState('{"firstSeenAt":5,"lastPromptAt":"x","promptCount":2.7}'), { firstSeenAt: 5, lastPromptAt: null, promptCount: 2 });

// ---------- Feedback ----------
assert.match(m.validateFeedback('قصير'), /10 أحرف/);
assert.match(m.validateFeedback('          '), /10 أحرف/);
assert.equal(m.validateFeedback('التطبيق ممتاز بس بدي خيار جديد'), null);
assert.match(m.validateFeedback('أ'.repeat(1001)), /1000/);
assert.equal(m.validateFeedback('أ'.repeat(1000)), null);
assert.match(m.feedbackErrorText(null, false), /ما في اتصال/);
assert.match(m.feedbackErrorText({ message: 'Feedback rate limit reached' }, true), /بآخر ساعة/);
assert.match(m.feedbackErrorText({ message: 'Could not find the function public.submit_app_feedback', code: 'PGRST202' }, true), /غير متاحة/);
const generic = m.feedbackErrorText({ message: 'duplicate key value violates unique constraint "app_feedback_pkey"' }, true);
assert.ok(!/duplicate|constraint|app_feedback/.test(generic), 'server text is never shown to the person');
const key = m.newClientKey();
assert.match(key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
assert.notEqual(key, m.newClientKey());

// ---------- Who gets the customer intro after sign-in ----------
assert.equal(m.ACCOUNT_IS_NEW_DAYS, 7);
assert.equal(m.isNewAccount(new Date(now - 60 * 1000).toISOString(), now), true, 'account created a minute ago');
assert.equal(m.isNewAccount(new Date(now - 6 * DAY).toISOString(), now), true);
assert.equal(m.isNewAccount(new Date(now - 7 * DAY).toISOString(), now), true, 'boundary is inclusive');
assert.equal(m.isNewAccount(new Date(now - 7 * DAY - 1000).toISOString(), now), false);
assert.equal(m.isNewAccount(new Date(now - 200 * DAY).toISOString(), now), false, 'existing customer on a new phone');
assert.equal(m.isNewAccount(undefined, now), false);
assert.equal(m.isNewAccount('not a date', now), false);

console.log('app-growth: all checks passed');

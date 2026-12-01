import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Checks docs/google-play-store-listing.md against Google Play limits and against claims the app cannot back.
const doc = await readFile(new URL('../../../docs/google-play-store-listing.md', import.meta.url), 'utf8');
const block = (heading) => {
  const start = doc.indexOf(heading);
  assert.ok(start >= 0, `missing section ${heading}`);
  const match = doc.slice(start).match(/```text\r?\n([\s\S]*?)\r?\n```/);
  assert.ok(match, `missing text block under ${heading}`);
  return match[1];
};
const title = block('## اسم التطبيق');
const short = block('## الوصف المختصر');
const full = block('## الوصف الكامل');
const count = (text) => [...text].length;

assert.ok(count(title) <= 30, `title ${count(title)} > 30`);
assert.ok(count(short) <= 80, `short description ${count(short)} > 80`);
assert.ok(count(full) <= 4000, `full description ${count(full)} > 4000`);
assert.ok(full.includes('اطلب، والباقي علينا.'), 'brand slogan kept');
assert.ok(/دمشق/.test(title + short), 'service area in title or short description');

const everything = `${title}\n${short}\n${full}`;
// Areas where the service is not launched, features the app does not have, and Play policy red flags.
const forbidden = [/حلب|حمص|حماة|اللاذقية|طرطوس|درعا|كل سوريا|جميع المحافظات/, /GPS|خريطة|تتبع مباشر|تتبع لحظي/, /بطاقة ائتمان|فيزا|ماستركارد|دفع إلكتروني/, /الأسرع|الأفضل|رقم 1|#1|مجاني/, /\d+\s*دقيقة/, /قيّمنا|5 نجوم|مكافأة مقابل التقييم/, /دواء|أدوية|صيدلية|دخان|تبغ/];
for (const pattern of forbidden) assert.ok(!pattern.test(everything), `listing contains a forbidden claim: ${pattern}`);
// Keyword stuffing guard for the main search terms.
for (const word of ['توصيل', 'دمشق']) {
  const n = full.split(word).length - 1;
  assert.ok(n <= 12, `"${word}" repeated ${n} times`);
}
console.log(`store listing: title ${count(title)}/30, short ${count(short)}/80, full ${count(full)}/4000 — checks passed`);

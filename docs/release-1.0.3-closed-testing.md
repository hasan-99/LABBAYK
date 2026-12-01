# لَبّيك 1.0.3 — تحديث الاختبار المغلق (Closed testing)

## ملاحظات الإصدار (Release notes)

الصقها في Play Console عند إنشاء الإصدار. حد Google لكل لغة 500 حرف.

```text
<ar>
• شاشات تعريفية جديدة تشرح طريقة الطلب ومتابعته، وشرح خاص للسائقين، ويمكن إعادة عرضها من «حسابي» ← «كيفية استخدام التطبيق».
• «قيّم التطبيق» و«شارك التطبيق» من صفحة «حسابي».
• «اقتراح أو الإبلاغ عن مشكلة»: رسالتك بتوصل مباشرة لفريق لَبّيك.
• تصغير حجم الصور وتحسينات بالأداء والاستقرار.
</ar>
<en-US>
• New onboarding screens explaining how to order and track, with a dedicated guide for drivers. Replay them anytime from Account → How to use the app.
• Rate the app and Share the app from the Account screen.
• Suggest or report a problem: your message goes straight to the Labbayk team.
• Smaller images plus performance and stability improvements.
</en-US>
```

## ما الذي يحتاج تحديثاً أصلياً (Native build)؟

أضيفت مكتبتان أصليتان: `expo-store-review` (Google Play In-App Review API) و`expo-clipboard`. لذلك:

- رُفع `version` إلى **1.0.3**. لأن `runtimeVersion` مضبوط على `appVersion`، لن يصل هذا الكود عبر OTA إلى نسخ 1.0.2 المثبتة (ولو وصل، المكتبتان محمّلتان بشكل آمن ولن يتعطل التطبيق).
- `versionCode` يُدار من EAS (`appVersionSource: remote` + `autoIncrement`) فيزيد تلقائياً عند البناء؛ لا تعدّله يدوياً.
- Package ID ثابت: `com.hasan99.labbayk`.

## خطوات البناء والرفع إلى الاختبار المغلق

```bash
git pull && pnpm install
# 1) طبّق هجرة الملاحظات على Supabase قبل نشر النسخة
supabase db push        # أو الصق supabase/migrations/20261201063038_app_feedback.sql في SQL Editor
# 2) ابنِ AAB
cd apps/mobile
eas env:list production   # تأكد من EXPO_PUBLIC_SUPABASE_URL و EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
eas build -p android --profile production
# 3) ارفع إلى مسار الاختبار المغلق كمسودة (لا ينشر شيئاً حتى تراجعها أنت)
 eas submit -p android --latest --profile closed-testing
```

- ملف التعريف `closed-testing` في `eas.json` يرفع إلى المسار `alpha` (الاسم الافتراضي لمسار Closed testing في Google Play API) كمسودة مؤقتة حتى نضيف ملاحظات الإصدار.
- إذا كان مسارك المغلق باسم مخصص، عدّل `track` إلى اسمه، أو ارفع ملف AAB يدوياً من Play Console ← Testing ← Closed testing ← Create new release.
- ملف التعريف `production` الحالي في `submit` بقي كما هو (`internal`).
- لا شيء في هذه الخطوات يغيّر مجموعة المختبرين أو ينشئ مساراً جديداً أو ينشر إلى Production.

## بعد الرفع

1. أضف ملاحظات الإصدار أعلاه إلى الإصدار المسودة في Play Console.
2. راجع الإصدار وابدأ الطرح إلى Closed testing ليصبح متاحاً للمختبرين.
3. حدّث **Data safety** (رسائل الملاحظات) و**Store listing** من `docs/google-play-store-listing.md`.
4. ثبّت الإصدار من رابط الاختبار على جهاز حقيقي وجرّب: الشاشات التعريفية (تثبيت جديد)، «قيّم التطبيق»، «شارك التطبيق»، «نسخ الرابط»، إرسال ملاحظة وظهورها عند الإدارة في «المزيد».

## إشعار التحديث للمستخدمين

لكل إصدار جديد، انتظر حتى يصبح متاحاً للمختبرين أو المستخدمين المقصودين، ثم اتبع [قائمة إشعار الإصدارات](release-notification-checklist.md). ترسل هذه الخطوة إشعاراً داخل التطبيق وPush خارج التطبيق، مع زر يفتح صفحة لبّيك على Google Play.

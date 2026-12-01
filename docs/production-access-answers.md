# Labbayk — Answers for the Google Play production access application

Package: `com.hasan99.labbayk` · Version prepared for this application: **1.0.3**

> **Before you paste:** Google's form is split into three sections (about your closed test, about your app, production readiness). Match each answer below to the closest question on your form; wording may differ slightly.
> Items in **[square brackets]** are facts only you can confirm from Play Console (tester counts, dates, install numbers). They were left blank on purpose so nothing is invented — fill them in or delete the sentence.

---

## Part 1 — About your closed test

### 1. How did you recruit testers, and how easy was it?

We recruited testers through the Testers Community program, plus people from our own circle in Damascus who represent our real customers. **[Number of opted-in testers and test duration from Play Console → Testing → Closed testing, e.g. "X testers stayed opted in for 14+ days".]** Recruiting enough testers was manageable; keeping them engaged over 14 days required regular reminders and a clear list of things to try.

### 2. Describe the engagement you received from testers.

Testers installed the closed-testing build and used the main customer flows: creating an account with email verification, adding a delivery address, sending an order with photos, following the order status and receiving notifications. A test driver account was used to accept offers, record the purchase, and confirm delivery with a proof photo, so both sides of an order were exercised. **[Add engagement figures if you have them, e.g. number of test orders or active days from Play Console statistics.]**

### 3. Summarize the feedback you received and how you collected it.

We collected feedback through the Testers Community report and direct messages from testers (WhatsApp and email). The report stated that the app works well and that **no critical issues were found**. It recommended four improvements:

1. An onboarding experience for first-time users.
2. A "Rate the app" option.
3. A "Share the app" option.
4. A better optimized Google Play store listing.

It also recommended a clearer in-app way to send feedback. All five recommendations were implemented in version 1.0.3 (see Part 3).

---

## Part 2 — About your app

### 4. Who is the intended audience of your app?

Adults in Damascus and Rif Dimashq, Syria, who want everyday items (groceries, bread, produce, household needs) bought from local shops and delivered to their door. A second audience is delivery drivers who join by invitation and are approved by our team. The app is in Arabic, works on low-end Android devices, and is designed for slow or unstable internet connections, which are common in Syria. It is not directed at children.

### 5. How does your app provide value to users?

Customers write what they need in their own words, optionally add up to three photos and the shop to buy from, choose their saved address, and send the order. Our team sets the delivery fee, which the customer sees in the app, and an approved driver buys and delivers the order. Payment is cash on delivery, so no bank card is needed. Customers follow each stage (driver accepted, shopping, on the way, delivered) with push notifications, see a delivery proof photo, and can report a problem on a specific order. The app keeps the last loaded data on the device and recovers automatically when the connection returns. Drivers get delivery offers, order details, and a history of completed deliveries in one place.

### 6. How many installs do you expect in the first year?

**[Choose the range on the form that matches your own plan.]** The service currently operates only in Damascus and Rif Dimashq, and drivers are onboarded by invitation, so growth is planned to stay in line with our delivery capacity.

---

## Part 3 — Production readiness

### 7. What changes did you make based on what you learned during the closed test?

Version 1.0.3 implements every recommendation from the testers' report:

- **Onboarding:** four short, swipeable intro screens shown right after a new customer creates an account (and to drivers after approval), with animated page indicators and Next / Skip / "Let's start" buttons. Customers and drivers get different content, so nobody sees instructions for the other role. Completion is stored on the device, existing users are not interrupted, and the guide can be replayed from Account → "How to use the app".
- **Rate the app:** a button that opens the Google Play listing, plus the official Google Play In-App Review API, requested only after real use (at least 2 delivered orders and 3 days since install, at most 3 times, at least 120 days apart). There is no incentive and no request for a specific rating.
- **Share the app:** the native Android share sheet with an editable message and the store link, plus a "Copy link" option.
- **Feedback:** a new "Suggest or report a problem" form in the Account screen with real loading, success, and error states. Messages are stored securely in our backend (only our admins can read them, rate limited, removed when the account is deleted) and appear in the admin screen. Administrators get a push notification for each new message, with an unread badge until they open the list. If sending fails, the person can contact support on WhatsApp or by email.
- **Store listing:** a rewritten Arabic title, short description, and full description that describe only features the app really has and only the areas we serve.
- **Performance:** compressed images (the main logo went from 1.28 MB to 259 KB), and the new screens use only built-in animation APIs, with no heavy libraries.
- The privacy policy was updated to cover feedback messages.

### 8. How did you test the app and decide it is ready for production?

- No critical issues were reported during the closed test.
- Automated checks on version 1.0.3: TypeScript type checks for the mobile app, admin panel, and shared package pass. ESLint reports **0 errors** (13 existing errors were fixed in this release; the remaining items are non-blocking warnings). Unit tests for the new features (onboarding content per role, swipe direction, review timing rules, feedback validation, share text, store listing limits) pass alongside the existing test suites.
- The new database function was tested on a local PostgreSQL instance: input validation, protection against duplicates on retry, rate limiting, admin-only reads, blocked anonymous access, and deletion with the account.
- Production Android (Hermes) and web bundles build successfully.
- The new screens were checked on 320, 360, and 412 px wide screens in both dark and light themes, with correct right-to-left Arabic layout and no horizontal overflow.
- **[After installing the 1.0.3 closed-testing build on a real device, add one sentence confirming that the main flows work: sign in, place an order, driver acceptance, delivery confirmation, notifications, sign out, account deletion.]**

### 9. How will you support users and handle issues after launch?

Users can report a problem on any order from the order screen, send suggestions or general problems from Account → "Suggest or report a problem", or contact us by phone, WhatsApp, or email from the app. Admins see feedback and order reports in the admin screen. Fixes that do not change native code can be delivered through Expo updates, and larger fixes through new Play releases tested on the closed track first. Customers can delete their account and data from inside the app.

### 10. Is there anything else Google should know?

Labbayk is a physical goods and delivery service paid in cash on delivery; it sells no digital goods or subscriptions, and it contains no ads. Orders are priced and dispatched by our administrators, so a new customer order waits for the delivery fee until an admin acts. For review we provide pre-approved customer and driver test accounts and pre-created orders, described in App access.

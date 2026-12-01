# Release notification checklist

For **every Google Play version**, send both the in-app announcement and an external push notification after Google Play makes that version available to its intended audience. Do not send an “update now” message while the release is still a draft or awaiting review.

## Why this works

- The app already shows `app_announcement` rows titled `تحديث جديد في تطبيق لبّيك` as a one-time modal with an **Update app now** button that opens the Google Play listing.
- The database dispatches a push notification when each row is inserted. It sends to registered Expo push tokens; users who have not granted notification permission can still see the in-app announcement the next time they open the app.
- The release announcement is one row per user so the existing in-app inbox and push dispatch both work. No schema or RLS change is required.

## Required steps for every release

1. Finish Google Play review and confirm the release is available to its intended audience. For a closed test, use only after the release is available to that test's testers.
2. In `supabase/pending/broadcast_app_update.sql`, update the release version and Arabic message. Keep the title exactly `تحديث جديد في تطبيق لبّيك`; the app uses that exact title to show the Play Store update button. Set `v_google_play_available` to `true` only after confirming availability.
3. Run the script **once** in the Supabase SQL Editor for the LABBAYK project. It broadcasts to all existing accounts and reports the number of newly notified users. The script is safe to rerun for the same version and message; it skips users who already received that announcement.
4. Verify the count and check a test account: the push should arrive if notifications are enabled, and opening the app should show the in-app update modal. The modal's update button opens the LABBAYK Google Play page.

Do not run the script before approval/availability: testers or customers may otherwise receive a store link to a version they cannot install yet.

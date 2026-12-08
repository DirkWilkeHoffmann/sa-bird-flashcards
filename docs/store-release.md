# Releasing SA Birds to the App Store and Google Play

The web app stays the one source of truth. Both store apps live in [`native/`](../native/):

| | What it is | Updates |
|---|---|---|
| **Android** | A Trusted Web Activity: opens https://sabirds.co.za full screen in Chrome. | Every web release reaches it at once. A new store build is only needed to change the app itself. |
| **iPhone** | Capacitor app with the web files **bundled** (`native/www`, copied from the repo root). | Web changes need a new build and App Store review (`npm run ios:sync`, then archive). |

Native-only code is in [`native.js`](../native.js) and only runs inside the iPhone app (`IS_IOS_APP`);
on the website and Android nothing changes. Everything below marked **You** needs your accounts.

Tools (already installed on this Mac): Node 24 (`brew install node@24`, put `/opt/homebrew/opt/node@24/bin`
first on `PATH`), JDK 17, the Android SDK in `/opt/homebrew/share/android-commandlinetools`, Xcode.

## One-time set-up

### Accounts (You)
- **Google Play Console**: $25 once. A new personal account must verify identity, then run a **closed test with
  at least 12 testers for 14 days** before Production is offered.
- **Apple Developer Program**: $99 a year. Note your **Team ID** (Membership page).

### Supabase (You, dashboard → project sa-bird-flashcards)
1. **Authentication → URL Configuration → Redirect URLs**: add `za.co.sabirds.app://auth` (Google sign-in
   in the iPhone app comes back to this address).
2. **Authentication → Providers → Apple**: enable it; **Client IDs** = `za.co.sabirds.app`. (No secret is
   needed for the iPhone app: it sends Apple's token straight to Supabase.)
3. **Edge Functions → Secrets** (for iPhone notifications; skip and the app works, just without them):
   `APNS_KEY` (the whole text of the `.p8` key), `APNS_KEY_ID`, `APNS_TEAM_ID`. Make the key in Apple
   Developer → Keys → "Apple Push Notifications service (APNs)".

Already done (8 Dec 2026): migrations `20261208_delete_account.sql` and `20261208_native_push.sql` are applied, and
the updated `quiz-push` function is deployed.

### Apple Developer portal (You)
1. Identifiers → **App IDs** → `za.co.sabirds.app` with **Push Notifications** and **Sign In with Apple** switched on.
2. Open `native/ios/App/App.xcodeproj` in Xcode (`cd native && npx cap open ios`), select the App target →
   Signing & Capabilities → pick your **Team**. Push and Sign in with Apple are already in `App.entitlements`.

## Android: build and release

```bash
cd native
export PATH=/opt/homebrew/opt/node@24/bin:$PATH
# first time only: node make-android.mjs   (the project in native/android is already made)
./build-android.sh        # → native/android/sabirds-release.aab (for Play) and sabirds-release.apk (to try)
```
Every new upload needs a higher `appVersionCode` (and `appVersionName`) in [`make-android.mjs`](../native/make-android.mjs):
edit, `node make-android.mjs`, then `./build-android.sh`.

**The upload key** is `~/.sabirds-keys/sabirds-upload.keystore` (password in `sabirds-upload.txt` next to it).
**Back both up somewhere safe** (a password manager). If it's lost, Google can reset the upload key, but only
through support. It is not in git.

Play Console (You):
1. Create app → name "SA Birds: Bird Flashcards", free, app (not game). Use **Play App Signing** (default).
2. Upload `sabirds-release.aab` to a **closed test** track and add 12+ testers; keep it 14 days.
3. Store listing: text from [store-listing.md](store-listing.md); icon `native/store/play/icon-512.png`; feature
   graphic `native/store/play/feature-graphic-1024x500.png`; phone screenshots `native/store/screenshots/android-phone/`.
4. Policy: privacy policy `https://sabirds.co.za/privacy.html`; **account deletion URL**
   `https://sabirds.co.za/delete-account.html`; Data safety form (answers in store-listing.md); content rating
   questionnaire (answers: no violence, no user-to-user free text, all ages); target audience 13+ is simplest.
5. **Digital Asset Links** (so Chrome's address bar disappears): Play Console → Setup → **App signing** → copy the
   **SHA-256 certificate fingerprint** of the *app signing key*, add it to
   [`.well-known/assetlinks.json`](../.well-known/assetlinks.json) next to the upload-key one already there, release
   to main and publish sabirds.co.za. Check
   `curl https://sabirds.co.za/.well-known/assetlinks.json`. Until then the app shows a thin address bar.
6. After the 14 days: apply for Production, then create a Production release with the same bundle.

## iPhone: build and release

```bash
cd native
export PATH=/opt/homebrew/opt/node@24/bin:$PATH
npm run ios:sync          # copies the web app into native/www and into the iOS project
npx cap open ios          # opens Xcode
```
In Xcode: set the **version / build** (General tab; build number must rise for every upload), choose
**Any iOS Device (arm64)**, **Product → Archive**, then **Distribute App → App Store Connect → Upload**.
Xcode switches push to production when it signs for distribution.

App Store Connect (You):
1. My Apps → New App → bundle ID `za.co.sabirds.app`, name "SA Birds", primary language English (South Africa
   or UK), SKU `sabirds`.
2. Text from [store-listing.md](store-listing.md); screenshots `native/store/screenshots/iphone-6.9/` (1290×2796,
   the 6.9″ set; the smaller sizes are made from it); icon is in the build.
3. **Privacy policy URL** `https://sabirds.co.za/privacy.html`; **App Privacy** labels (answers in store-listing.md).
4. Age rating: 4+ (answer "None" to everything; no web access, UGC or chat questions apply: friends see only
   scores and a display name).
5. **Review notes**: the app works fully without signing in. Sign-in (Apple or Google) is optional and only
   needed for quizzes with friends. Account deletion: progress screen (chart button) → Delete my account.
6. Add the build (after it finishes processing), **Submit for Review**. First reviews usually take 1–3 days.

### Known limits of the first iPhone release
- **No offline downloads** in the iPhone app (an app's web view has no service worker). The app and all bird
  data open offline; photos and calls need a connection. The "Download for offline" button is hidden there.
- **Invite links** (`sabirds.co.za/?add=…`) open in Safari, not the app. Making them open the app needs Universal
  Links: add the **Associated Domains** capability (`applinks:sabirds.co.za`) in Xcode and serve
  `/.well-known/apple-app-site-association` listing `<TeamID>.za.co.sabirds.app`. (On Android they open the app
  automatically once Digital Asset Links is set up.)
- iPhone sign-in/notification code could not be run on a device in the build session; **test on a real iPhone via
  TestFlight before submitting**: sign in with Apple, sign in with Google, turn on notifications, send yourself a quiz.

## Every release afterwards
- Web change: ship as today. Android follows automatically. For iPhone, run `npm run ios:sync`, raise the
  build number, archive, upload (only when the change is worth a new iPhone build).
- Remember `APP_CACHE` in `sw.js` for the website, as always.

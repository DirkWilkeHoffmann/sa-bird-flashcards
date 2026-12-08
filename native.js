"use strict";
// The iPhone app (Capacitor) around this same web app. On the website, in an installed web app and in
// the Android app (which is just the website in Chrome) none of this runs: IS_NATIVE is false.
//
// What the iPhone app does differently:
//   * Sign in with Apple (Apple requires it next to Google) and Google through the system browser sheet
//     (Google refuses to sign in inside an app's own web view);
//   * quiz notifications through Apple's push service instead of web push;
//   * a little haptic feedback on Got it / Missed it.
// Plugins are reached as window.Capacitor.Plugins.<Name> (they are built into the app, see ios/).

const IS_NATIVE = Boolean(window.Capacitor?.isNativePlatform?.());
const IS_IOS_APP = IS_NATIVE && window.Capacitor.getPlatform?.() === "ios";
const NATIVE_BUNDLE_ID = "za.co.sabirds.app";  // also the sign-in return address: za.co.sabirds.app://auth
const nativePlugin = (name) => window.Capacitor?.Plugins?.[name];

// One location prompt in the iPhone app: use the native plugin instead of WKWebView's own.
if (IS_IOS_APP && window.Capacitor?.Plugins?.Geolocation) {
  const geo = window.Capacitor.Plugins.Geolocation;
  const shim = {
    getCurrentPosition(ok, fail, opts) {
      geo.getCurrentPosition({ enableHighAccuracy: !!opts?.enableHighAccuracy, timeout: opts?.timeout || 15000, maximumAge: opts?.maximumAge || 0 })
        .then(ok, (e) => fail?.({ code: 1, message: String(e?.message || e) }));
    },
  };
  try { Object.defineProperty(navigator, "geolocation", { value: shim, configurable: true }); } catch (e) {}
}

/* ---------- In the app ---------- */

// An app's web view has no service worker, which downloads for offline use rely on: leave them out there.
if (!("serviceWorker" in navigator) || !window.caches) $("offlineOpen")?.setAttribute("hidden", "");

// Links to the site's pages open in the phone's browser, so a page never replaces the app.
if (IS_NATIVE) {
  document.querySelectorAll('a[href$="privacy.html"]').forEach((a) => { a.href = "https://sabirds.co.za/privacy.html"; });
}

/* ---------- Sign-in ---------- */

async function sha256Hex(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function chooseNativeSignIn() {
  let d = document.getElementById("signInChoice");
  if (!d) {
    d = document.createElement("dialog");
    d.className = "sheet";
    d.id = "signInChoice";
    d.innerHTML = `<form method="dialog">
      <div class="sheet-head"><button class="close-x" type="submit" aria-label="Close"><svg class="i"><use href="#i-xmark"/></svg></button><h2>Sign in</h2></div>
      <p class="note">Keep your progress safe and use it on any device.</p>
      <button class="btn apple" id="choiceApple" type="button"><span aria-hidden="true"></span> Sign in with Apple</button>
      <button class="btn google" id="choiceGoogle" type="button"><span aria-hidden="true">G</span> Sign in with Google</button>
    </form>`;
    document.body.append(d);
    d.querySelector("#choiceApple").addEventListener("click", () => { d.close(); nativeAppleSignIn(); });
    d.querySelector("#choiceGoogle").addEventListener("click", () => { d.close(); signInWithGoogle(); });
  }
  d.showModal();
}

async function nativeAppleSignIn() {
  const apple = nativePlugin("SignInWithApple");
  const status = $("accountStatus");
  if (!apple) { status.textContent = "Sign in with Apple isn't available here."; return; }
  status.textContent = "Opening Apple…";
  try {
    // Apple gets the hash of a random value, Supabase the value itself (it checks they match).
    const raw = crypto.randomUUID() + crypto.randomUUID();
    const res = await apple.authorize({
      clientId: NATIVE_BUNDLE_ID, redirectURI: "https://sabirds.co.za", scopes: "email name",
      state: crypto.randomUUID(), nonce: await sha256Hex(raw),
    });
    const { error } = await authClient.auth.signInWithIdToken({ provider: "apple", token: res.response.identityToken, nonce: raw });
    if (error) throw error;
    status.textContent = "";
  } catch (e) {
    // Closing Apple's sheet isn't an error.
    const cancelled = /1001|cancel/i.test(String(e?.code ?? e?.message ?? ""));
    status.textContent = cancelled ? "" : "Couldn't sign in with Apple. Please try again.";
    if (!cancelled) console.warn("apple sign-in", e);
  }
}

async function nativeGoogleSignIn() {
  const status = $("accountStatus");
  const browser = nativePlugin("Browser");
  status.textContent = "Opening Google…";
  const { data, error } = await authClient.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${NATIVE_BUNDLE_ID}://auth`, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
  });
  if (error || !data?.url || !browser) { status.textContent = "Couldn't open Google sign-in. Please try again."; return; }
  await browser.open({ url: data.url });
}

// Google sends the player back to za.co.sabirds.app://auth?code=…: finish the sign-in and close the sheet.
nativePlugin("App")?.addListener("appUrlOpen", async ({ url }) => {
  if (!url?.startsWith(`${NATIVE_BUNDLE_ID}://`)) return;
  nativePlugin("Browser")?.close().catch(() => {});
  const code = new URL(url).searchParams.get("code");
  if (!code) return;
  const { error } = await authClient.auth.exchangeCodeForSession(code);
  $("accountStatus").textContent = error ? "Couldn't finish signing in. Please try again." : "";
});

/* ---------- Notifications (Apple push) ---------- */

// "default" = not asked yet, like Notification.permission on the web.
let nativePushPerm = "unknown";
const pushPlugin = () => (IS_IOS_APP ? nativePlugin("PushNotifications") : null);
const asPerm = (p) => (p === "granted" ? "granted" : p === "denied" ? "denied" : "default");
pushPlugin()?.checkPermissions().then((p) => { nativePushPerm = asPerm(p.receive); }).catch(() => {});

// Asks (only when ask) and registers with Apple; the device token goes to the database like a web subscription.
async function nativeEnablePush(ask) {
  const push = pushPlugin();
  if (!push) return false;
  let perm = asPerm((await push.checkPermissions()).receive);
  if (perm !== "granted") {
    if (!ask) return false;
    perm = asPerm((await push.requestPermissions()).receive);
  }
  nativePushPerm = perm;
  if (perm !== "granted") return false;
  const token = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("no token")), 15000);
    push.addListener("registration", (r) => { clearTimeout(t); resolve(r.value); });
    push.addListener("registrationError", (e) => { clearTimeout(t); reject(new Error(e.error)); });
    push.register();
  });
  await qrpc("push_subscribe_native", { p_env: QUIZ_ENV, p_token: token });
  return true;
}

// Tapping a quiz notification opens that quiz.
pushPlugin()?.addListener("pushNotificationActionPerformed", (a) => {
  const id = a.notification?.data?.round;
  if (typeof id === "string" && /^[0-9a-f-]{36}$/.test(id) && typeof openRoundFromNotification === "function") openRoundFromNotification(id);
});

/* ---------- Haptics ---------- */

if (IS_IOS_APP) {
  const haptics = nativePlugin("Haptics");
  const buzz = (type) => () => haptics?.notification({ type }).catch(() => {});
  $("gotIt")?.addEventListener("click", buzz("SUCCESS"));
  $("missed")?.addEventListener("click", buzz("WARNING"));
  $("reveal")?.addEventListener("click", () => haptics?.impact({ style: "LIGHT" }).catch(() => {}));
}

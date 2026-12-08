"use strict";
// Google sign-in through Supabase Auth. A signed-in account is linked to a sync code
// (table public.accounts), so progress follows the account to every device.
// Without the library (e.g. offline on first launch) the app simply works signed out.

const SUPABASE_URL = "https://oenkcaswabrkqhvukcyb.supabase.co";
// The Dev build signs in separately and links accounts in its own table.
const ACCOUNTS_TABLE = IS_DEV ? "accounts_dev" : "accounts";
const authClient = window.supabase?.createClient(SUPABASE_URL, SYNC_API_KEY, {
  auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true,
          ...(IS_DEV ? { storageKey: "sabirds-dev-auth" } : {}) },
});
let account = null;  // the signed-in user, if any

function renderAccount() {
  const signedIn = Boolean(account);
  const status = $("accountStatus");
  status.textContent = !authClient ? "Sign-in isn't available right now (offline?)."
    : signedIn ? "" : "Sign in to keep your progress safe and use it on any device.";
  if (signedIn) {
    const email = document.createElement("b");
    email.textContent = account.email;
    status.append("Signed in as ", email, ". Your progress is saved to this account.");
  }
  $("signIn").hidden = signedIn || !authClient;
  $("signInApple").hidden = signedIn || !authClient || !IS_IOS_APP;  // Sign in with Apple: iPhone app only
  $("signOut").hidden = !signedIn;
  $("deleteAccountBtn").hidden = !signedIn || !$("deleteBox").hidden;
  // While signed out, "Sign in" sits in the top bar and on the progress page.
  $("barSignIn").hidden = signedIn || !authClient;
  $("sheetSignIn").hidden = signedIn || !authClient;
}

// Link this account and this phone: an existing account brings its progress here,
// a new one takes over the progress already on this phone.
async function linkAccount(user) {
  const { data, error } = await authClient.from(ACCOUNTS_TABLE).select("sync_code").eq("user_id", user.id).maybeSingle();
  if (error) throw error;
  if (data?.sync_code) {
    if (data.sync_code !== syncCode()) await adoptCode(data.sync_code);
  } else {
    const { error: insertError } = await authClient.from(ACCOUNTS_TABLE).insert({ user_id: user.id, sync_code: syncCode() });
    if (insertError) throw insertError;
  }
}

async function signIn() {
  // In the iPhone app Apple wants Sign in with Apple offered next to Google: ask which one.
  if (IS_IOS_APP) { chooseNativeSignIn(); return; }
  return signInWithGoogle();
}

async function signInWithGoogle() {
  // The iPhone app signs in through the system browser sheet (Google blocks sign-in inside web views).
  if (IS_NATIVE) return nativeGoogleSignIn();
  // Google refuses to sign in inside other apps' browsers (Facebook, Instagram, …).
  if (typeof device !== "undefined" && device.browser === "inapp") {
    const android = device.os === "android";
    const text = `Google sign-in doesn't work inside this app's browser. Open SA Birds in ${android ? "Chrome" : "Safari"} to sign in.`;
    $("accountStatus").textContent = text;
    showToast(text, android && typeof openInChrome === "function" ? { action: { label: "Open Chrome", run: openInChrome }, ms: 9000 } : { ms: 9000 });
    logEvent("onboard", null, { step: "signin_blocked_inapp", os: device.os });
    return;
  }
  $("accountStatus").textContent = "Opening Google…";
  const { error } = await authClient.auth.signInWithOAuth({
    provider: "google",
    // Always let the player choose the Google account, instead of reusing the last one.
    options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } },
  });
  if (error) $("accountStatus").textContent = "Couldn't open Google sign-in. Please try again.";
}

async function signOut() {
  // Make sure the account has everything before this phone starts over.
  $("accountStatus").textContent = "Saving your progress to your account…";
  await syncNow();
  if (dirty.size || learnDirty || (typeof daysDirty !== "undefined" && daysDirty)) {
    $("accountStatus").textContent = "Couldn't save your latest progress to your account. Connect to the internet and try again.";
    return;
  }
  logEvent("sign_out");
  await sendEvents().catch(() => {});
  await authClient.auth.signOut();
  account = null;
  startFresh();
  renderAccount();
  $("accountStatus").textContent = "Signed out. Your progress is safe in your account — sign in again to get it back.";
}

if (authClient) {
  authClient.auth.onAuthStateChange((event, session) => {
    const user = session?.user || null;
    const fresh = user && user.id !== account?.id;
    account = user;
    renderAccount();
    if (fresh && event === "SIGNED_IN") {
      logEvent("sign_in", null, { from: load("sabirds.signInFrom.v1", "link") });
      save("sabirds.signInFrom.v1", "link");
    }
    // Opening the app signed out: today's reminder, once the first card is up.
    if (event === "INITIAL_SESSION" && !user) setTimeout(dailySignInNudge, 2500);
    // A signed-in account that hasn't seen the first-card tips gets them (coach.js).
    if (user && typeof maybeStartCoach === "function") setTimeout(maybeStartCoach, 2500);
    if (fresh) {
      linkAccount(user).catch(() => { $("accountStatus").textContent = "Signed in, but couldn't link your progress yet — it will retry next time."; });
    }
    // Tidy the address bar after returning from Google.
    if (location.search.includes("code=")) history.replaceState(null, "", location.pathname);
  });
}

/* ---------- Delete my account (the stores require this inside the app) ---------- */

async function deleteAccount() {
  const status = $("accountStatus");
  $("deleteConfirm").disabled = $("deleteCancel").disabled = true;
  status.textContent = "Deleting your account…";
  const { error } = await authClient.rpc("delete_my_account", { p_device_key: load(SYNC_CODE_KEY, null) });
  if (error) {
    $("deleteConfirm").disabled = $("deleteCancel").disabled = false;
    status.textContent = "Couldn't delete your account. Check your connection and try again, or email wilkehoffmann@gmail.com.";
    return;
  }
  // Gone from the server. Now this phone: notifications, the sign-in and everything stored here.
  try { (await (await navigator.serviceWorker?.ready)?.pushManager?.getSubscription())?.unsubscribe(); } catch { /* none */ }
  await authClient.auth.signOut({ scope: "local" }).catch(() => {});
  const prefix = storeKey("sabirds.");
  for (const k of Object.keys(localStorage)) if (k.startsWith(prefix)) localStorage.removeItem(k);
  status.textContent = "Your account and its data have been deleted.";
  showToast("Your account was deleted.", { ms: 2500 });
  setTimeout(() => location.replace(location.pathname), 1800);
}

function askDelete(open) {
  $("deleteBox").hidden = !open;
  $("deleteAccountBtn").hidden = open || !account;
  $("deleteConfirm").disabled = $("deleteCancel").disabled = false;
}
$("deleteAccountBtn").addEventListener("click", () => askDelete(true));
$("deleteCancel").addEventListener("click", () => askDelete(false));
$("deleteConfirm").addEventListener("click", deleteAccount);
// The web page for deleting an account (delete-account.html) links here.
if (new URLSearchParams(location.search).has("deleteAccount")) {
  history.replaceState(null, "", location.pathname);
  setTimeout(() => $("progressBtn").click(), 1200);
}

$("signIn").addEventListener("click", signIn);
$("signInApple").addEventListener("click", () => nativeAppleSignIn());
$("barSignIn").addEventListener("click", () => signInFrom("bar"));
$("sheetSignIn").addEventListener("click", () => signInFrom("progress"));
$("signOut").addEventListener("click", signOut);
$("progressBtn").addEventListener("click", renderAccount);
renderAccount();

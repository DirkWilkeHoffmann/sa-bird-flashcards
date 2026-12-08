"use strict";

const STATS_KEY = "sabirds.stats.v1";
const SETTINGS_KEY = "sabirds.settings.v1";
const HIDDEN_KEY = "sabirds.hiddenPhotos.v1";
const COUNTRY_NAMES = {
  ZA: "South Africa", NA: "Namibia", BW: "Botswana", ZW: "Zimbabwe",
  MZ: "Mozambique", LS: "Lesotho", SZ: "Eswatini",
};
const LEVEL_NAMES = { beginner: "Beginner", easy: "Easy", medium: "Medium", hard: "Hard" };
const PREFETCH = 3;
const $ = (id) => document.getElementById(id);
const icon = (name, cls = "") => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
// The Dev build is published at …/dev/ on the same site as the main app. It keeps its own
// saved data (progress, settings, downloads) so testing never touches the real app.
const IS_DEV = location.pathname.includes("/dev/");
const storeKey = (key) => (IS_DEV ? key.replace(/^sabirds\./, "sabirds-dev.") : key);

/* ---------- The move to sabirds.co.za (Nov 2026) ----------
   The app used to live at dirkwilkehoffmann.github.io/sa-bird-flashcards/. A browser keeps saved data
   per address, so the new address starts empty. Everything that matters is already on the server
   under the player's private sync code, so the old address sends that code across (in the part of
   the address after #, which never leaves the phone) with a few small on-phone-only settings, and
   the new address picks it up before anything else loads. The next sync then brings the progress in. */
const OLD_HOST = "dirkwilkehoffmann.github.io";
const NEW_HOME = "https://sabirds.co.za";
// Kept only on the phone (not synced), so they travel with the move. Synced data doesn't need to.
const MOVE_KEYS = ["sabirds.onboard.v1", "sabirds.onboardSkipped.v1", "sabirds.coach.v1", "sabirds.coachDone.v1",
  "sabirds.seenBirds.v1", "sabirds.masteredShown.v1", "sabirds.signInNudged.v1"];

(function arriveFromOldHome() {
  const m = location.hash.match(/^#move=([^&]+)(?:&keep=([^&]*))?$/);
  if (!m) return;
  history.replaceState(history.state, "", location.pathname + location.search);  // the code isn't kept in the address
  try {
    const code = decodeURIComponent(m[1]);
    if (!/^[A-Za-z0-9-]{20,80}$/.test(code)) return;
    // Only the old address may hand a player over, so a link someone made up can't swap a player's progress.
    if (!document.referrer.startsWith(`https://${OLD_HOST}/`) && !document.referrer.startsWith(`http://${OLD_HOST}:`)) return;
    const get = (k) => localStorage.getItem(storeKey(k));
    const set = (k, v) => localStorage.setItem(storeKey(k), v);
    if (get("sabirds.syncCode.v1") === JSON.stringify(code)) return;  // moved before
    // Played here already (e.g. from a shared link): what this phone learned here is added to the moved
    // progress, but only if the player says so.
    const played = Object.keys(JSON.parse(get("sabirds.stats.v1") || "{}")).length > 0;
    if (played && get("sabirds.syncCode.v1") != null
        && !confirm("Bring your SA Birds progress over from the old address? It's combined with what you've learned here.")) return;
    const before = get("sabirds.syncCode.v1");
    if (before != null) set("sabirds.syncCodeBeforeMove.v1", before);  // so it can be found again if needed
    set("sabirds.syncCode.v1", JSON.stringify(code));
    set("sabirds.syncedOnce.v1", "false");
    if (played) set("sabirds.joining.v1", "true");
    const keep = m[2] ? JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(m[2]))))) : {};
    for (const k of MOVE_KEYS) if (typeof keep[k] === "string" && get(k) == null) set(k, keep[k]);
  } catch { /* odd address or private mode: start as usual */ }
})();

// On the old address: once everything on this phone has reached the server, go to the new one.
// An app added to the Home Screen can't change its address, so it shows a note with a button instead.
// Main moves too once the move has been tested on Dev with the real sabirds.co.za (set to true then).
const MOVE_MAIN = false;
async function moveHome(firstSync) {
  if (location.hostname !== OLD_HOST || !navigator.onLine || (!IS_DEV && !MOVE_MAIN)) return;
  const folder = (location.pathname.replace(/^\/sa-bird-flashcards/, "") || "/").replace(/[^/]*$/, "");
  try {  // the new address is set up and serving SA Birds (until then nothing moves)
    const r = await fetch(`${NEW_HOME}${folder}manifest.webmanifest`, { cache: "no-store" });
    if (!r.ok || !/Birds/.test((await r.json()).short_name || "")) return;
  } catch { return; }
  await firstSync;
  if (unsynced()) return;  // something hasn't reached the server yet: move next time
  const keep = {};
  for (const k of MOVE_KEYS) { const v = localStorage.getItem(storeKey(k)); if (v != null) keep[k] = v; }
  const packed = btoa(unescape(encodeURIComponent(JSON.stringify(keep))));
  const url = `${NEW_HOME}${folder}#move=${encodeURIComponent(syncCode())}&keep=${encodeURIComponent(packed)}`;
  const installed = (typeof IS_NATIVE !== "undefined" && IS_NATIVE) || matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (installed) {
    showToast("SA Birds has moved to sabirds.co.za. Your progress comes with you. Open it, add it to your Home Screen, then remove this one.",
      { action: { label: "Open", run: () => window.open(url, "_blank") }, ms: 30000 });
    return;
  }
  showToast("SA Birds has moved to sabirds.co.za. Taking you there with your progress…", { ms: 4000 });
  setTimeout(() => location.replace(url), 1800);
}

// Where this visit came from, sent with the "open" event so the dashboard can show which links
// bring players who stay. A shared link can name its place: …/?from=groot-brak-club. Otherwise the
// site the player tapped the link on, if the browser says (WhatsApp usually doesn't).
// The ?from= is then taken off the address, so a player who shares the page doesn't pass it on.
const VISIT_SOURCE = (() => {
  const out = {};
  try {
    const url = new URL(location.href);
    const from = url.searchParams.get("from") || url.searchParams.get("utm_source");
    if (from) {
      const tidy = from.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
      if (tidy) out.from = tidy;
      for (const p of ["from", "utm_source", "utm_medium", "utm_campaign", "fbclid"]) url.searchParams.delete(p);
      history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    }
    const ref = document.referrer && new URL(document.referrer).hostname.replace(/^(www|m|l|lm)\./, "");
    if (ref && ref !== location.hostname) out.ref = ref.slice(0, 60);
  } catch { /* odd address: no source */ }
  return out;
})();

// Nothing else downloads until the first photo is on screen: the next birds' previews and
// info, and the offline copy of the app, all wait, so the very first photo gets the connection.
let firstPhotoShown = false;
const afterFirstPhoto = [];
function whenFirstPhotoShown(fn) { if (firstPhotoShown) fn(); else afterFirstPhoto.push(fn); }
function firstPhotoDone() {
  if (firstPhotoShown) return;
  firstPhotoShown = true;
  for (const fn of afterFirstPhoto.splice(0)) fn();
}
setTimeout(firstPhotoDone, 6000);  // a slow or failing first photo doesn't hold everything up

let species = [];
let stats = load(STATS_KEY, {});   // { [speciesId]: { right, wrong, hint, streak, seen, updated } }
// The study set is one area (see "The area" below). First-time default: South Africa.
let settings = settingsFrom(load(SETTINGS_KEY, {}));
// Settings from before the Dirk Progression (levels, countries, card type) become one area.
function settingsFrom(old) {
  if (old.v === 2) return { family: "", ...old };
  let area = "c:ZA";
  if (old.area === "near" && old.near) area = "near";
  else if (old.area && old.area !== "near") area = old.area;
  else if (old.countries?.length === 1) area = `c:${old.countries[0]}`;
  else if (Array.isArray(old.countries) && !old.countries.length) area = "all";
  return { v: 2, area, near: area === "near" ? old.near : null, u: null };
}
// Names: English with the Afrikaans name under it, or the other way round.
const NAMES_KEY = "sabirds.names.v1";
const NAMES_U_KEY = "sabirds.namesChanged.v1";  // when the order was last changed (newest wins in syncing)
let afFirst = load(NAMES_KEY, "en") === "af";
const nameOf = (s) => (afFirst && s.af) || s.name;
const otherNameOf = (s) => (afFirst ? (s.af ? s.name : "") : s.af || "");
function setAltName(el, s) {
  el.textContent = otherNameOf(s);
  el.lang = afFirst ? "en" : "af";
  el.hidden = !el.textContent;
}
// The answer screen's two names, with a small "?" after the Afrikaans one to suggest a better name,
// and the bird's former English name if the IOC list renamed it ("Formerly Spotted Dikkop").
function showNames(s) {
  $("name").textContent = nameOf(s);
  $("name").lang = afFirst && s.af ? "af" : "en";
  setAltName($("altName"), s);
  $("wasName").textContent = s.was ? `Formerly ${s.was}` : "";
  $("wasName").hidden = !s.was;
  if (!s.af) return;
  const q = document.createElement("button");
  q.type = "button";
  q.className = "name-q";
  q.textContent = "?";
  q.setAttribute("aria-label", "Is this Afrikaans name wrong?");
  q.addEventListener("click", () => openNameSheet(s));
  (afFirst ? $("name") : $("altName")).append(q);
}
const PRAISE = ["Well done!", "You're doing great!", "Nice work!", "Keep it up!"];
let areas = { areas: [], birds: {} };  // named birding areas and their bird lists
let areaSets = {};                      // area id -> Set of bird ids
let nearSet = null;                     // bird ids recorded near settings.near
let queue = [];                     // upcoming cards, prefetched
let card = null;                    // { s, kind, photos, callIndex }
let session = { right: 0, seen: 0 };
let hiddenPhotos = new Set(load(HIDDEN_KEY, []));  // photos reported as bad (e.g. a dead bird)
const SEEN_KEY = "sabirds.seenBirds.v1";
let seenBirds = new Set(load(SEEN_KEY, []));      // birds already shown on this phone (for the NEW tag)
// The owner's final say on flagged photos (from the review emails), kept for offline use.
let photoDecisions = load("sabirds.photoDecisions.v1", { removed: [], kept: [] });

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(storeKey(key))) ?? fallback; }
  catch { return fallback; }
}

function save(key, value) {
  try { localStorage.setItem(storeKey(key), JSON.stringify(value)); } catch { /* private mode */ }
}

const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const photoUrl = (p, size) => `${p.base}/${size}.${p.ext}`;

/* ---------- The area ---------- */

// One area at a time: everywhere, a country ("c:ZA"), a region (today's areas) or near me.
// Or one family, across all areas (chosen in the settings or from a family's bird list).
// Players don't pick levels: the birds come from the Dirk Progression (learn.js).
function areaHas(s) {
  if (settings.family) return s.family === settings.family;
  return inArea(s);
}

// Whether a bird lives in the selected area, whatever family is being studied.
function inArea(s) {
  const a = settings.area;
  if (a === "all") return true;
  if (a.startsWith("c:")) return s.countries.includes(a.slice(2));
  if (a === "near") return !nearSet || nearSet.has(s.id);
  return areaSets[a] ? areaSets[a].has(s.id) : true;
}

// Every filter on what can be shown now: the area, a photo, and (offline) downloaded photos.
function placeOk(s) {
  if (!areaHas(s) || !s.photos.length) return false;
  if (typeof offlineAvailable === "function" && !offlineAvailable(s)) return false;
  return true;
}

// The birds in the player's pool here (offline.js downloads these).
const inSet = (s) => areaHas(s) && Learn.bird(learn, s.id).added;

const familyLabel = (code) => species.find((s) => s.family === code)?.familyName || code;

// The name of what's being studied: the family ("Cuckoos · all areas") or the area.
function areaName() {
  return settings.family ? `${familyLabel(settings.family)} · all areas` : areaNameOf(settings.area);
}

function areaNameOf(area) {
  if (area === "all") return "Everywhere";
  if (area === "near") return "Near me";
  if (area.startsWith("c:")) return COUNTRY_NAMES[area.slice(2)] || area.slice(2);
  return areas.areas.find((a) => a.id === area)?.name || "Everywhere";
}

function summary() {
  return areaName();
}

// The area's birds, commonest first, and its difficulty groups (worked out for every area from how
// common, widespread and easily confused each bird is: see Learn.groupsFor).
let areaCache = { key: null };
function areaInfo() {
  const key = `${settings.family}|${settings.area}|${settings.area === "near" ? nearSet?.size : ""}|${species.length}`;
  if (areaCache.key === key) return areaCache;
  const byId = new Map(species.map((s) => [s.id, s]));
  const listed = !settings.family && areaSets[settings.area] ? areas.birds[settings.area].map((id) => byId.get(id)).filter(Boolean)
    : [...species].sort((x, y) => y.obs - x.obs);
  const list = listed.filter((s) => areaHas(s) && s.photos.length);
  const ids = list.map((s) => s.id);
  const rank = Object.fromEntries(ids.map((id, i) => [id, i]));
  const info = Object.fromEntries(list.map((s) => [s.id, {
    rank: rank[s.id], spread: spread[s.id] || 0, mixups: s.similar.filter((x) => x.why === "mixup").length,
  }]));
  const groups = Learn.groupsFor(ids, info, !settings.family && (settings.area === "near" || Boolean(areaSets[settings.area])));
  const groupOf = {};
  groups.forEach((g, i) => g.forEach((id) => { groupOf[id] = Learn.GROUPS[i]; }));
  areaCache = { key, ids, rank, groups, groupOf };
  return areaCache;
}

/* ---------- The Dirk Progression: state on this phone ---------- */

const LEARN_KEY = "sabirds.learn.v1";
let learn = load(LEARN_KEY, null);
let learnDirty = load("sabirds.learnDirty.v1", false);  // changed since the last push to the account
let spread = {};           // bird id -> map cells it's found in (data/spread.json)
let lastAnswer = null;     // what the last answer did, for the badge and the Dev line
let lastWhy = "";          // why the current card was picked (Dev line)

function saveLearn() {
  save(LEARN_KEY, learn);
  profileChanged();
}

// Something in the account's profile changed (weights, name order, hidden birds): push it soon.
function profileChanged() {
  learnDirty = true;
  save("sabirds.learnDirty.v1", true);
  if (typeof syncSoon === "function") syncSoon();
}

// Weight 4 or more = mastered.
const mastered = (id) => Learn.bird(learn, id).w >= Learn.C.MASTERED;

// The area's eligible birds right now and how they split into L, mastered and resting.
const eligibleIds = () => areaInfo().ids.filter((id) => placeOk(speciesById.get(id)));
const areaSplit = () => Learn.split(learn, eligibleIds());
let speciesById = new Map();

// Top up the pool (first visit: the 20 commonest Beginner birds). Returns the birds added.
// Practising a family adds nothing: it's practice only (see "Practising one family" below).
function topUp() {
  if (settings.family) return [];
  const info = areaInfo();
  const added = Learn.maybeAdd(learn, eligibleIds(), info.groups, Date.now());
  if (added.length) {
    saveLearn();
    logEvent("added", null, { n: added.length, group: info.groupOf[added[0]], area: settings.area, family: settings.family || undefined });
  }
  return added;
}

// Start of a session or a new day: resting birds may come back, momentum starts again.
function wakeLearn() {
  const now = Date.now();
  const back = Learn.restDecay(learn, now);
  const fresh = Learn.touch(learn, now);
  if (back || fresh) saveLearn();
  if (fresh) queue = [];
}

/* ---------- Practising one family ---------- */
// Studying a family is practice only (Dirk, 21 Nov 2026): it goes round the family's birds and changes
// nothing else. No weights, momentum, mastered birds, right/wrong counts, daily goal or stickers;
// the only reward is the green tick. Each time round, every bird comes up until it's been named
// (Got it, without a hint); a missed bird comes back after 3–5 cards, as when learning. A family of
// one bird simply shows that bird again. Once all have been named: well done, and a way back to
// the area, and the next time round starts.
const FAMILY_KEY = "sabirds.familyRound.v1";
let familyRound = load(FAMILY_KEY, null);  // { family, left: ids still to name, missed: { id: card n it's due }, n: cards shown }
const saveFamilyRound = () => save(FAMILY_KEY, familyRound);

function familyState() {
  const ids = eligibleIds();
  if (!familyRound || familyRound.family !== settings.family) familyRound = { family: settings.family, left: [...ids], missed: {}, n: 0 };
  familyRound.left = familyRound.left.filter((id) => ids.includes(id));
  if (!familyRound.left.length) familyRound.left = [...ids];
  return familyRound;
}

function pickFamily(exclude, ahead) {
  const st = familyState();
  const at = st.n + ahead;
  const missed = Object.entries(st.missed).map(([id, due]) => [Number(id), due]).sort((a, b) => a[1] - b[1]);
  const due = missed.find(([id, when]) => when <= at && !exclude.has(id));
  if (due) return { id: due[0], why: "missed" };
  const waiting = new Set(missed.map(([id]) => id));
  const fresh = st.left.filter((id) => !exclude.has(id) && !waiting.has(id));
  if (fresh.length) return { id: fresh[Math.floor(Math.random() * fresh.length)], why: "family" };
  // Only birds on screen or waiting to come back are left: the soonest one, or the same bird again.
  const soon = missed.find(([id]) => !exclude.has(id));
  if (soon) return { id: soon[0], why: "missed" };
  const pool = st.left.length ? st.left : eligibleIds();
  return { id: pool[Math.floor(Math.random() * pool.length)], why: "family" };
}

function familyAnswer(result) {
  const st = familyState();
  const id = card.s.id;
  if (result === "right") {
    st.left = st.left.filter((x) => x !== id);
    delete st.missed[id];
  } else {
    st.missed[id] = st.n + 3 + Math.floor(Math.random() * 3);
  }
  lastAnswer = { before: 0, after: 0, mastered: false };
  logEvent("answer", id, { r: result, kind: "family", family: settings.family });
  queue = [];  // the next bird depends on this answer
  session.seen++;
  if (result === "right") session.right++;
  if (!st.left.length) {
    const total = eligibleIds().length;
    st.left = [...eligibleIds()];
    st.missed = {};
    logEvent("all_mastered", null, { area: settings.area, family: settings.family, practice: true });
    const what = total === 1 ? nameOf(card.s) : `all ${total} ${familyLabel(settings.family)}`;
    showToast(`Well done! You've named ${what}. Go round again, or go back to ${areaNameOf(settings.area)}.`,
      { action: { label: "Go back", run: () => applyArea(settings.area, settings.near, { family: "" }) }, ms: 10000 });
  }
  saveFamilyRound();
}

/* ---------- Choosing cards ---------- */

// The Dirk Progression picks each bird (Learn.pick); birds hidden for a day ("Seeing this bird too
// often?") are left out, as are birds already waiting in the queue.
const SNOOZE_KEY = "sabirds.snoozed.v1";
const SNOOZE_MS = 24 * 60 * 60 * 1000;
let snoozed = load(SNOOZE_KEY, {}); // { [speciesId]: hidden until (ms) }

// Hidden until a time; an Undo is stored as a later "undo:" time, so the newest of the two wins
// (also when the two come from different phones).
const isSnoozed = (id) => (snoozed[id] || 0) > Date.now() && (snoozed[id] || 0) > (snoozed[`undo:${id}`] || 0);

function pickSpecies(exclude, ahead) {
  if (settings.family && eligibleIds().length) {
    const f = pickFamily(exclude, ahead);
    return { s: speciesById.get(f.id), why: f.why };
  }
  const ids = eligibleIds();
  const skip = new Set([...exclude, ...ids.filter(isSnoozed)]);
  const p = Learn.pick(learn, { ids, skip, ahead, rank: areaInfo().rank })
    || Learn.pick(learn, { ids, skip: new Set(exclude), ahead, rank: areaInfo().rank });
  if (p) return { s: speciesById.get(p.id), why: p.why };
  // Nothing in the pool can be shown (e.g. offline without downloads): any bird that can.
  const any = species.filter((s) => placeOk(s) && !exclude.has(s.id));
  const from = any.length ? any : species.filter((s) => s.photos.length);
  return { s: from[Math.floor(Math.random() * from.length)], why: "any" };
}

// Cards are photos only for now (calls come back to the guessing later, with their own weights);
// the call is still there to hear on the answer screen.
function makeCard(exclude, ahead) {
  const { s, why } = pickSpecies(exclude, ahead);
  // Offline, a card only uses the photos and call that were downloaded.
  const view = typeof offlineView === "function" ? offlineView(s) : null;
  const allPhotos = view ? view.photos : s.photos;
  const { calls } = cardCalls(s, view);
  // Start the carousel at a random photo so repeats look different.
  const start = Math.floor(Math.random() * allPhotos.length);
  const photos = [...allPhotos.slice(start), ...allPhotos.slice(0, start)];
  const c = { s, why, kind: "photo", photos, calls, callIndex: Math.floor(Math.random() * Math.max(1, calls.length)) };
  // Warm the cache: first photo and info of each upcoming card (once the first photo shows).
  whenFirstPhotoShown(() => { warmPhotos(photos.slice(0, 1), "small"); loadInfo(s); loadWiki(s); });
  return c;
}

// The recordings a card can use. Offline, only downloaded ones; while xeno-canto is failing,
// only recordings from other sources (iNaturalist).
function cardCalls(s, view = typeof offlineView === "function" ? offlineView(s) : null) {
  const allCalls = view ? view.calls : s.calls;
  const working = xenoFailing() ? allCalls.filter((c) => !isXeno(c)) : allCalls;
  return { calls: working.length ? working : allCalls, canCall: working.length > 0 };
}

function fillQueue() {
  while (queue.length < PREFETCH) {
    const exclude = new Set([card?.s.id, ...queue.map((c) => c.s.id)].filter(Boolean));
    queue.push(makeCard(exclude, queue.length));
  }
}

/* ---------- Dev: the numbers behind the next bird ---------- */

function devLine() {
  updateMomentum();
  // The Dev line above the photos was taken out on 21 Nov 2026 (Dev looks like the main app now);
  // the numbers are still on the progress screen (devProgress).
  if (!IS_DEV || !species.length || !$("devLine")) return;
  const m = Learn.momentum(learn), parts = areaSplit();
  const w = card ? Learn.bird(learn, card.s.id).w : null;
  $("devLine").hidden = false;
  $("devLine").textContent = [
    `M ${m.toFixed(1)} (band ${Learn.band(m) + 1})`,
    `L ${parts.l.length}/${Learn.targetL(learn)}`,
    `mastered ${parts.mastered.length}`, `resting ${parts.resting.length}`, `new ${parts.unadded.length}`,
    card ? `this: ${lastWhy}, w ${w}${card ? `, ${areaInfo().groupOf[card.s.id] || "?"}` : ""}` : "",
    lastAnswer ? `last: ${lastAnswer.before}→${lastAnswer.after}` : "",
  ].filter(Boolean).join(" · ");
}

// Three look-alikes: known mix-ups first, then same genus, family, order, anything.
function similar(target) {
  const picked = shuffle(target.similar.map((x) => x.s)).slice(0, 3);
  const tiers = [
    (s) => s.genus === target.genus,
    (s) => s.family === target.family,
    (s) => s.order === target.order,
    () => true,
  ];
  for (const inTier of tiers) {
    const options = shuffle(species.filter((s) => s !== target && !picked.includes(s) && inTier(s)));
    picked.push(...options.slice(0, 3 - picked.length));
    if (picked.length === 3) break;
  }
  return picked;
}

/* ---------- Reporting bad photos ---------- */

// The flag asks first (people tapped it not knowing it removes the photo), with why: the photo is
// then hidden at once, with Undo; the report (email to the owner) goes out when the toast goes away.
function askHidePhoto() {
  if (card.photos.length < 2) return;
  openSheet($("hideSheet"));
}
$("hideSheet").querySelectorAll("[data-reason]").forEach((b) => b.addEventListener("click", () => {
  closeSheet($("hideSheet"));
  hidePhoto(b.dataset.reason);
}));

function hidePhoto(reason) {
  const p = card.photos[slideIndex];
  if (!p || card.photos.length < 2) return;
  const c = card, s = card.s;
  const at = { s: s.photos.indexOf(p), card: c.photos.indexOf(p) };
  hiddenPhotos.add(p.id);
  save(HIDDEN_KEY, [...hiddenPhotos]);
  s.photos = s.photos.filter((x) => x.id !== p.id);
  c.photos = c.photos.filter((x) => x.id !== p.id);
  showSlides(Math.min(slideIndex, c.photos.length - 1));
  showToast("Photo hidden and reported. Thank you!", {
    undo: () => {
      hiddenPhotos.delete(p.id);
      save(HIDDEN_KEY, [...hiddenPhotos]);
      s.photos.splice(at.s, 0, p);
      if (card === c) {
        c.photos.splice(at.card, 0, p);
        showSlides(at.card);
      }
    },
    commit: () => { noteHidden(p.id, s.id); reportPhoto(p, s); logEvent("flag_photo", s.id, { reason }); },
  });
}

function showSlides(at) {
  buildCarousel(card.photos);
  carousel.scrollLeft = at * carousel.clientWidth;
  onSlide(at);
}

/* ---------- Photo carousel with pinch zoom ---------- */

const carousel = $("carousel");
let slideIndex = 0;

function buildCarousel(photos) {
  carousel.replaceChildren();
  $("dots").replaceChildren();
  photos.forEach((p, i) => {
    const slide = document.createElement("div");
    slide.className = "slide";
    const img = document.createElement("img");
    img.alt = "Bird photo";
    img.draggable = false;
    img.dataset.i = i;
    // A small, blurred copy shows within a moment while the full photo arrives.
    const preview = document.createElement("div");
    preview.className = "preview";
    img.addEventListener("load", () => {
      slide.classList.add("loaded");
      notePhotoKept(p);
      if (Number(img.dataset.i) === slideIndex) upgrade(img, p);
      if (i === 0) { firstPhotoDone(); loadRest(); }
    });
    slide.append(preview, img);
    carousel.append(slide);
    $("dots").append(document.createElement("span"));
  });
  clearTimeout(slideTargetTimer);  // a new bird: stop any glide through the last one's photos
  slideTarget = null;
  carousel.style.scrollSnapType = "";
  carousel.scrollLeft = 0;
  slideIndex = 0;
  $("dots").hidden = photos.length < 2;
  $("flag").hidden = photos.length < 2;
  // The photo on screen first, with nothing competing; the bird's other photos once it shows,
  // so swiping through them never waits (and the next bird's after that, see nextCard).
  const first = carousel.children[0]?.querySelector("img");
  if (first) first.fetchPriority = "high";
  restLoading = false;
  function loadRest() {
    if (restLoading || carousel.children[0]?.querySelector("img") !== first) return;
    restLoading = true;
    onSlide(slideIndex);
    photos.forEach((_, i) => loadSlide(i));
  }
  setTimeout(loadRest, 2500);  // in case the first photo is slow or fails
  onSlide(0);
}

// Fetch photos into the phone's photo store ahead of time, a few at once.
const warmed = new Set();
let restLoading = false;  // the bird's other photos may load (after the first one shows)
function warmPhotos(photos, size = "medium") {
  for (const p of photos) {
    const url = photoUrl(p, size);
    if (warmed.has(url)) continue;
    warmed.add(url);
    const img = new Image();
    if (size === "medium") img.onload = () => notePhotoKept(p);
    img.src = url;
  }
}

function loadSlide(i) {
  const slide = carousel.children[i];
  const img = slide?.querySelector("img");
  if (!img || img.getAttribute("src")) return;
  const p = card.photos[i];
  const preview = slide.querySelector(".preview");
  if (preview) preview.style.backgroundImage = `url("${photoUrl(p, "small")}")`;
  img.src = photoUrl(p, "medium");
}

// Show the small photo fast, then swap in the sharp one once it has arrived.
function upgrade(img, p) {
  if (img.dataset.large) return;
  img.dataset.large = "1";
  const big = new Image();
  big.onload = () => { img.src = big.src; };
  big.src = photoUrl(p, "large");
}

function onSlide(i) {
  slideIndex = i;
  [...$("dots").children].forEach((d, j) => d.classList.toggle("on", j === i));
  loadSlide(i);
  if (restLoading || i > 0) {
    loadSlide(i + 1);
    loadSlide(i - 1);
    if (card.photos[i + 1]) warmPhotos([card.photos[i + 1]], "large");  // the sharp version of the next photo too
  }
  const img = carousel.children[i]?.querySelector("img");
  if (img?.complete && img.naturalWidth) upgrade(img, card.photos[i]);
  showPhotoArrows(slideTarget ?? i);
}

// On a computer: arrows beside the photo and the ← → keys move between photos.
let slideTarget = null, slideTargetTimer = 0;
function goToSlide(i) {
  const n = carousel.children.length;
  if (n < 2 || i < 0 || i >= n) return;
  resetZoom();
  slideTarget = i;
  // Snapping would stop a quick run of presses part-way, so it's off while the photos glide.
  carousel.style.scrollSnapType = "none";
  clearTimeout(slideTargetTimer);
  slideTargetTimer = setTimeout(endSlideGlide, 900);
  const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  carousel.scrollTo({ left: i * carousel.clientWidth, behavior: smooth ? "smooth" : "auto" });
  showPhotoArrows(i);
}
function endSlideGlide() {
  if (slideTarget === null) return;
  clearTimeout(slideTargetTimer);
  const at = slideTarget;
  carousel.scrollLeft = at * carousel.clientWidth;
  carousel.style.scrollSnapType = "";
  slideTarget = null;
  if (at !== slideIndex) onSlide(at);
}
const shownSlide = () => slideTarget ?? Math.round(carousel.scrollLeft / (carousel.clientWidth || 1));
const stepSlide = (d) => goToSlide(shownSlide() + d);
function showPhotoArrows(at = shownSlide()) {
  const n = carousel.children.length;
  $("photoPrev").hidden = n < 2 || at <= 0;
  $("photoNext").hidden = n < 2 || at >= n - 1;
}
carousel.addEventListener("scrollend", () => {
  if (slideTarget !== null && Math.abs(carousel.scrollLeft - slideTarget * carousel.clientWidth) < 2) endSlideGlide();
});
$("photoPrev").addEventListener("click", (e) => { e.stopPropagation(); stepSlide(-1); });
$("photoNext").addEventListener("click", (e) => { e.stopPropagation(); stepSlide(1); });
document.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
  if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
  if (document.querySelector("dialog[open]") || !$("onboard").hidden) return;
  if (!carousel.offsetParent || carousel.children.length < 2) return;
  e.preventDefault();
  stepSlide(e.key === "ArrowRight" ? 1 : -1);
});

carousel.addEventListener("scroll", () => {
  const i = Math.round(carousel.scrollLeft / carousel.clientWidth);
  if (i !== slideIndex) { resetZoom(); onSlide(i); }
}, { passive: true });

// Pinch and double-tap zoom, for the study card (carousel) and the quiz photos (quiz.js): the strip
// touched last is zoom.host.
const zoom = { scale: 1, x: 0, y: 0, img: null, start: null, lastTap: 0, track: null, host: null };
const zoomHost = () => zoom.host || carousel;
const MAX_ZOOM = 5;

function applyZoom() {
  if (zoom.img) zoom.img.style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`;
  zoomHost().classList.toggle("zoomed", zoom.scale > 1.01 || Boolean(zoom.start?.dist));
}

// Where the photo may sit at a given zoom: edges stay on screen; smaller than the frame = centred.
function zoomBounds(scale) {
  const w = zoomHost().clientWidth, h = zoomHost().clientHeight;
  const bx = w - w * scale, by = h - h * scale;
  return scale >= 1 ? { minX: bx, maxX: 0, minY: by, maxY: 0 } : { minX: bx / 2, maxX: bx / 2, minY: by / 2, maxY: by / 2 };
}

// While a finger is down, going past an edge or past full zoom stretches instead of stopping.
function softZoom() {
  const b = zoomBounds(zoom.scale);
  zoom.x = soften(zoom.x, b.minX, b.maxX, zoomHost().clientWidth);
  zoom.y = soften(zoom.y, b.minY, b.maxY, zoomHost().clientHeight);
}

// Fingers up: spring back inside the limits, carrying a pan's momentum.
function settleZoom(velocity = { x: 0, y: 0 }) {
  const w = zoomHost().clientWidth, h = zoomHost().clientHeight;
  const scale = Math.min(MAX_ZOOM, Math.max(1, zoom.scale));
  const k = scale / zoom.scale;
  let x = w / 2 - (w / 2 - zoom.x) * k + project(velocity.x);
  let y = h / 2 - (h / 2 - zoom.y) * k + project(velocity.y);
  const b = zoomBounds(scale);
  x = Math.min(b.maxX, Math.max(b.minX, x));
  y = Math.min(b.maxY, Math.max(b.minY, y));
  animateZoom({ scale, x, y }, velocity);
}

function animateZoom(to, velocity = {}) {
  const img = zoom.img;
  animate("zoom", { scale: zoom.scale, x: zoom.x, y: zoom.y }, to, {
    velocity, response: 0.4,
    onUpdate: (v) => { if (zoom.img === img) { Object.assign(zoom, v); applyZoom(); } },
    onDone: () => { if (zoom.img === img && zoom.scale <= 1.01) { resetZoom(); zoom.img = img; } },
  });
}

function resetZoom() {
  stopAnim("zoom");
  if (zoom.img) zoom.img.style.transform = "";
  Object.assign(zoom, { scale: 1, x: 0, y: 0, img: null, start: null });
  zoomHost().classList.remove("zoomed");
}

function point(t) {
  const r = zoomHost().getBoundingClientRect();
  return { x: t.clientX - r.left, y: t.clientY - r.top };
}

// shownImg: the photo on screen in that strip.
function enableZoom(host, shownImg) {
  host.addEventListener("touchstart", (e) => {
    const img = shownImg();
    if (!img) return;
    if (zoom.img !== img || zoom.host !== host) { resetZoom(); zoom.host = host; zoom.img = img; }
    stopAnim("zoom");  // catch a settling photo mid-flight
    const ts = [...e.touches].map(point);
    if (ts.length === 2) {
      const mid = { x: (ts[0].x + ts[1].x) / 2, y: (ts[0].y + ts[1].y) / 2 };
      zoom.start = { dist: Math.hypot(ts[0].x - ts[1].x, ts[0].y - ts[1].y), mid,
                     scale: zoom.scale, x: zoom.x, y: zoom.y };
      host.classList.add("zoomed");
    } else if (ts.length === 1) {
      const now = Date.now();
      if (now - zoom.lastTap < 300) {           // double-tap zooms in on that spot, or back out
        if (zoom.scale > 1.01) animateZoom({ scale: 1, x: 0, y: 0 });
        else {
          const b = zoomBounds(2.5);
          animateZoom({ scale: 2.5,
                        x: Math.min(b.maxX, Math.max(b.minX, ts[0].x - ts[0].x * 2.5)),
                        y: Math.min(b.maxY, Math.max(b.minY, ts[0].y - ts[0].y * 2.5)) });
        }
        host.classList.add("zoomed");
        zoom.lastTap = 0;
        zoom.start = null;
        e.preventDefault();
        return;
      }
      zoom.lastTap = now;
      zoom.start = { pan: ts[0], x: zoom.x, y: zoom.y };
      zoom.track = tracker();
    }
  }, { passive: false });

  host.addEventListener("touchmove", (e) => {
    if (!zoom.start || zoom.host !== host) return;
    const ts = [...e.touches].map(point);
    if (ts.length === 2 && zoom.start.dist) {
      e.preventDefault();
      const dist = Math.hypot(ts[0].x - ts[1].x, ts[0].y - ts[1].y);
      const mid = { x: (ts[0].x + ts[1].x) / 2, y: (ts[0].y + ts[1].y) / 2 };
      const st = zoom.start;
      const raw = st.scale * dist / st.dist;
      zoom.scale = raw > MAX_ZOOM ? MAX_ZOOM + rubberband(raw - MAX_ZOOM, 2)
        : raw < 1 ? 1 - rubberband(1 - raw, 0.6) : raw;
      const k = zoom.scale / st.scale;
      zoom.x = mid.x - (st.mid.x - st.x) * k;
      zoom.y = mid.y - (st.mid.y - st.y) * k;
      softZoom();
      applyZoom();
    } else if (ts.length === 1 && zoom.scale > 1.01 && zoom.start.pan) {
      e.preventDefault();
      zoom.x = zoom.start.x + ts[0].x - zoom.start.pan.x;
      zoom.y = zoom.start.y + ts[0].y - zoom.start.pan.y;
      softZoom();
      zoom.track?.add(zoom.x, zoom.y);
      applyZoom();
    }
  }, { passive: false });

  host.addEventListener("touchend", (e) => {
    if (zoom.host !== host) return;
    if (e.touches.length === 1 && (zoom.scale > 1.01 || zoom.start?.dist)) {
      zoom.start = { pan: point(e.touches[0]), x: zoom.x, y: zoom.y };
      zoom.track = tracker();
    } else if (!e.touches.length) {
      const wasPan = zoom.start?.pan;
      zoom.start = null;
      if (!zoom.img) return;
      if (zoom.scale > 1.01 || zoom.scale < 0.99 || zoom.x || zoom.y) settleZoom(wasPan && zoom.track ? zoom.track.velocity() : undefined);
      else resetZoom();
    }
  });
}
enableZoom(carousel, () => carousel.children[slideIndex]?.querySelector("img"));

/* ---------- Call buttons ---------- */
// Every call button shows what its recording is doing: idle, loading, playing (moving bars and
// how far through it is), paused, finished or unavailable. Only one recording plays at a time.
const CALL_TEXT = {
  long: { idle: "Hear call", loading: "Loading call…", playing: "Pause", paused: "Resume", ended: "Play again", failed: "Call unavailable" },
  short: { idle: "Call", loading: "Loading…", playing: "Pause", paused: "Resume", ended: "Again", failed: "Unavailable" },
  round: { idle: "Play call", loading: "Loading call", playing: "Pause call", paused: "Resume call", ended: "Play call again", failed: "Call unavailable" },
};
const callButtons = new Map();  // audio element -> its buttons

function callState(audio) {
  if (audio.dataset.failed) return "failed";
  if (!audio.paused) return audio.dataset.live ? "playing" : "loading";
  if (audio.ended) return "ended";
  return audio.currentTime > 0 ? "paused" : "idle";
}

function drawCallButton(b, state) {
  const kind = b.dataset.kind;
  const mark = state === "loading" ? '<span class="spin" aria-hidden="true"></span>'
    : state === "failed" ? "" : icon(state === "playing" ? "pause" : "play");
  const bars = state === "playing" && kind !== "round"
    ? '<span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>' : "";
  b.innerHTML = kind === "round" ? mark : `${mark}<span>${CALL_TEXT[kind][state]}</span>${bars}`;
  if (kind === "round") b.setAttribute("aria-label", CALL_TEXT.round[state]);
  b.dataset.state = state;
}

function renderCall(audio) {
  const state = callState(audio);
  const buttons = callButtons.get(audio) || new Set();
  for (const b of buttons) {
    if (!b.isConnected) { if (b.dataset.shown) buttons.delete(b); continue; }  // gone from the page
    b.dataset.shown = "1";
    if (b.dataset.state !== state) drawCallButton(b, state);
  }
  showCallProgress(audio);
  // While playing, move the progress every frame (one loop per recording).
  if (state === "playing" && !audio.dataset.ticking) {
    audio.dataset.ticking = "1";
    const tick = () => {
      if (callState(audio) !== "playing") { delete audio.dataset.ticking; return; }
      showCallProgress(audio);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

function showCallProgress(audio) {
  const state = callState(audio);
  const p = state === "idle" || state === "ended" || !audio.duration ? 0 : Math.min(1, audio.currentTime / audio.duration);
  for (const b of callButtons.get(audio) || []) b.style.setProperty("--p", p.toFixed(4));
}

function bindCall(audio, button, kind) {
  button.classList.add("call-btn");
  button.dataset.kind = kind;
  delete button.dataset.state;
  if (!callButtons.has(audio)) {
    callButtons.set(audio, new Set());
    const update = (e) => {
      if (e.type === "playing") audio.dataset.live = "1";
      if (["waiting", "pause", "emptied", "loadstart"].includes(e.type)) delete audio.dataset.live;
      if (e.type === "emptied") delete audio.dataset.failed;
      if (e.type === "play") pauseOtherCalls(audio);
      // Compare's recordings have no fallback; the main player tries the next recording (onCallError).
      if (e.type === "error" && audio.getAttribute("src") && audio !== $("audio")) audio.dataset.failed = "1";
      renderCall(audio);
    };
    for (const type of ["play", "playing", "waiting", "pause", "ended", "emptied", "loadstart", "error"]) {
      audio.addEventListener(type, update);
    }
  }
  callButtons.get(audio).add(button);
  drawCallButton(button, callState(audio));  // may not be on the page yet
  renderCall(audio);
}

function pauseOtherCalls(playing) {
  for (const a of callButtons.keys()) {
    if (a === playing) continue;
    a.pause();
    if (!a.isConnected) callButtons.delete(a);  // a Compare recording no longer on screen
  }
}

// Leaving the app pauses the call; its button says Resume on return.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) for (const a of callButtons.keys()) a.pause();
});

/* ---------- Calls ---------- */

function showCall() {
  const call = card.calls[card.callIndex];
  stopAudio();
  $("sound").hidden = false;
  $("photoCall").hidden = true;  // the call screen has its own big button
  $("soundType").textContent = call.type;
  $("otherCall").hidden = card.calls.length < 2;
  $("audio").src = call.url;
}

// Calls come from xeno-canto and iNaturalist. When a recording won't load (e.g. xeno-canto
// is down), the next one is tried automatically, and xeno-canto is avoided for a while.
const XENO_RETRY_MS = 30 * 60 * 1000;
const XENO_KEY = "sabirds.xenoFailedAt.v1";
let xenoFailedAt = load(XENO_KEY, 0);
const isXeno = (c) => c.url.includes("xeno-canto.org");
const xenoFailing = () => Date.now() - xenoFailedAt < XENO_RETRY_MS;

// Try the next recording of this bird, preferring other sources than the one that failed.
function nextWorkingCall() {
  card.tried ??= new Set();
  card.tried.add(card.callIndex);
  const order = card.calls.map((c, i) => i).filter((i) => !card.tried.has(i));
  order.sort((x, y) => isXeno(card.calls[x]) - isXeno(card.calls[y]));
  return order.length ? order[0] : -1;
}

function onCallError() {
  const failed = card.calls[card.callIndex];
  if (failed && isXeno(failed) && navigator.onLine) {
    xenoFailedAt = Date.now();
    save(XENO_KEY, xenoFailedAt);
  }
  const next = nextWorkingCall();
  if (next < 0) { callFailed(); return; }
  card.callIndex = next;
  const audio = $("audio");
  $("soundType").textContent = card.calls[next].type;
  audio.src = card.calls[next].url;
  if (card.wantPlay) audio.play().catch(() => {});
}

function callFailed() {
  logEvent("call_failed", card.s.id);
  $("soundType").textContent = "None of this bird's recordings will load right now (the sound libraries may be down). Tap Reveal to see the answer.";
  $("audio").dataset.failed = "1";
  renderCall($("audio"));
}

function playCall() {
  const audio = $("audio");
  if (audio.dataset.failed) return;
  const url = card.calls[card.callIndex].url;
  if (audio.getAttribute("src") !== url) audio.src = url;
  card.wantPlay = audio.paused;
  if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
}

function stopAudio() {
  const audio = $("audio");
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
}

/* ---------- Card flow ---------- */

// Skip a bird without scoring it: drag the photo up and let go (or flick it), or tap Skip.
// The card follows the finger; Undo brings the same bird back down from where it went.
let skipped = null;
let toastTimer = null;
let toastActions = null;  // { undo, commit } for the toast on screen
const cardPos = { x: 0, y: 0, r: 0, s: 1, o: 1 };

function placeCard(v = cardPos) {
  Object.assign(cardPos, v);
  const m = $("media");
  m.style.transform = cardPos.x || cardPos.y || cardPos.r || cardPos.s !== 1
    ? `translate(${cardPos.x}px, ${cardPos.y}px) rotate(${cardPos.r}deg) scale(${cardPos.s})` : "";
  m.style.opacity = cardPos.o === 1 ? "" : String(cardPos.o);
}

// How far up the card must go to leave the screen.
const offTop = () => -($("media").getBoundingClientRect().bottom + 40);

function flyAway(velocity = { x: 0, y: -1600 }) {
  logEvent("skip", card.s.id);
  skipped = card;
  const r = cardPos.x / 40;
  const gone = offTop() + 40;  // the card's bottom edge has left the screen
  let arrived = false;
  const next = () => {
    if (arrived) return;
    arrived = true;
    stopAnim("card");
    nextCard();
    showToast("Bird skipped", { undo: undoSkip });
    riseIn();
  };
  animate("card", { ...cardPos }, { x: cardPos.x + project(velocity.x) / 4, y: offTop(), r: r * 2, s: 1, o: 1 }, {
    velocity: { x: velocity.x, y: velocity.y }, response: 0.3,
    onUpdate: (v) => { placeCard(v); if (v.y <= gone) next(); },
    onDone: next,
  });
}

function skipCard() {
  if ($("ask").hidden || anims.has("card")) return;
  flyAway();
}

function showToast(text, actions = {}) {
  hideToast();  // a toast already showing is settled first
  toastActions = actions;
  $("toastText").textContent = text;
  $("undoBtn").hidden = !actions.undo;
  $("toastAction").hidden = !actions.action;
  if (actions.action) $("toastAction").textContent = actions.action.label;
  const t = $("toast");
  t.classList.toggle("long", text.length > 60);  // a longer note wraps instead of running off the screen
  t.hidden = false;
  animate("toast", { y: 24, o: 0 }, { y: 0, o: 1 }, {
    response: 0.35,
    onUpdate: ({ y, o }) => { t.style.transform = `translate(-50%, ${y}px)`; t.style.opacity = String(o); },
  });
  toastTimer = setTimeout(hideToast, actions.ms || 5000);
}

// Hiding the toast without Undo makes its action final.
function hideToast() {
  clearTimeout(toastTimer);
  stopAnim("toast");
  $("toast").hidden = true;
  const a = toastActions;
  toastActions = null;
  a?.commit?.();
}

$("undoBtn").addEventListener("click", () => {
  const a = toastActions;
  toastActions = null;
  hideToast();
  a?.undo?.();
});
$("toastAction").addEventListener("click", () => {
  const a = toastActions;
  hideToast();
  a?.action?.run();
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") hideToast(); });

function undoSkip() {
  if (skipped) logEvent("undo_skip", skipped.s.id);
  if (!skipped) return;
  const back = { ...skipped, tried: undefined, wantPlay: false };
  queue.unshift(back, card);  // the skipped bird again, then the one that replaced it
  skipped = null;
  stopAnim("card");
  nextCard();
  placeCard({ x: 0, y: offTop(), r: 0, s: 1, o: 1 });
  animate("card", { ...cardPos }, { y: 0 }, { damping: 0.85, response: 0.4, onUpdate: placeCard });
}

let swipe = null;
$("media").addEventListener("touchstart", (e) => {
  swipe = null;
  if (e.touches.length !== 1 || zoom.scale > 1.01 || $("ask").hidden || anims.has("card")) return;
  const t = e.touches[0];
  swipe = { x: t.clientX, y: t.clientY, active: false, track: tracker() };
}, { passive: true });
$("media").addEventListener("touchmove", (e) => {
  if (!swipe) return;
  if (e.touches.length !== 1 || zoom.start?.dist) { if (swipe.active) settleCard(); swipe = null; return; }
  const t = e.touches[0];
  const dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
  if (!swipe.active) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
    if (!(dy < 0 && Math.abs(dy) > Math.abs(dx))) { swipe = null; return; }  // sideways = next photo
    swipe.active = true;
    swipe.x = t.clientX;
    swipe.y = t.clientY;
    return;
  }
  e.preventDefault();
  const x = t.clientX - swipe.x, y = t.clientY - swipe.y;
  swipe.track.add(x, y);
  placeCard({ x, y: y < 0 ? y : rubberband(y, $("media").clientHeight), r: x / 40, s: 1, o: 1 });
}, { passive: false });

function settleCard(velocity = { x: 0, y: 0 }) {
  animate("card", { ...cardPos }, { x: 0, y: 0, r: 0 }, { velocity, damping: 0.8, response: 0.35, onUpdate: placeCard });
}

function endSwipe() {
  if (!swipe?.active) { swipe = null; return; }
  const v = swipe.track.velocity();
  swipe = null;
  const h = $("media").clientHeight;
  if (cardPos.y + project(v.y) < -h * 0.5 && v.y < 100) flyAway(v);
  else settleCard(v);
}
$("media").addEventListener("touchend", endSwipe);
$("media").addEventListener("touchcancel", () => { if (swipe?.active) settleCard(); swipe = null; });

/* ---------- Feedback ---------- */

// A badge that pops onto the photo: "✓" for a right answer, a star when a bird becomes mastered.
function popBadge(html, cls) {
  const b = $("badge");
  b.innerHTML = html;
  b.className = `badge ${cls}`;
  b.hidden = false;
  animate("badge", { s: 0.5, o: 0 }, { s: 1, o: 1 }, {
    damping: 0.6, response: 0.35,
    onUpdate: ({ s, o }) => { b.style.transform = `translate(-50%, -50%) scale(${s})`; b.style.opacity = String(Math.min(1, o)); },
  });
}

function hideBadge() {
  stopAnim("badge");
  $("badge").hidden = true;
}

// The first few birds a player masters get a message, so they learn what the star means.
const MASTERED_SHOWN_KEY = "sabirds.masteredShown.v1";
const MASTERED_MESSAGES = [
  () => "Bird mastered! You clearly know this one. It'll only come back now and then.",
  (name) => `Another one mastered! ${name} is yours.`,
  (name) => `Bird mastered! You've got ${name} down.`,
  (name, n) => `Nice! ${name} mastered. That's ${n} so far.`,
  (name) => `Bird mastered! ${name} won't fool you again.`,
  (name) => `Bird mastered! ${name} is locked into memory.`,
  (name) => `Sharp eyes! ${name} mastered.`,
  (name) => `Mastered! You'd spot ${name} anywhere now.`,
  (name) => `Another one for the list: ${name} mastered.`,
  (name) => `${name}: mastered. Next time you see one, you'll know.`,
  (name, n) => `Mastered! That's ${n} birds you know cold.`,
  () => "Bird mastered! Even a field guide would be impressed.",
  (name) => `★ ${name} mastered. Your birding brain is growing.`,
  (name) => `${name} mastered. Keep that momentum going!`,
  (name) => `Bird mastered! ${name} can't hide from you now.`,
];
const MASTERED_FIRST = 5;      // the first five always show, in order (the first explains mastering)
const MASTERED_CHANCE = 0.42;  // after that, a random one now and then
function celebrateMastered(s) {
  const shown = load(MASTERED_SHOWN_KEY, 0);
  if (shown >= MASTERED_FIRST && Math.random() > MASTERED_CHANCE) return;
  if (!$("toast").hidden && $("toastText").textContent.startsWith("Daily goal")) return;  // that one wins
  save(MASTERED_SHOWN_KEY, shown + 1);
  const n = Object.keys(learn.birds).filter(mastered).length;
  const i = shown < MASTERED_FIRST ? shown : 1 + Math.floor(Math.random() * (MASTERED_MESSAGES.length - 1));
  showToast(MASTERED_MESSAGES[i](nameOf(s), n));
}

// A mastered bird answered right again: a gold badge, the same shape as the Mastered one.
const keptBadge = () => `🧠<small>Well remembered</small>`;

// After a miss, now and then: encouragement, a birding tip, or (for a bird with known look-alikes)
// a way to compare it with one of them.
const MISSED_CHANCE = 0.3;
const MISSED_MESSAGES = [
  "No worries. That one will come back in a few cards.",
  "Missing it is how you learn it. It'll be back soon.",
  "Tricky one! You'll get it next time.",
  "Even experienced birders mix that one up.",
  "Every miss teaches you something. Keep going!",
  "Take a good look next time. It's coming back soon.",
  "Tip: start with the bill. Its shape says a lot about a bird.",
  "Tip: check the eye. Eye colour and eye rings set many look-alikes apart.",
  "Tip: look at the legs. Their colour and length are easy clues.",
  "Tip: shape and size first, colours second. Light can change colours.",
  "Tip: where is it? Water, grass, trees or sky narrows it down fast.",
  "Tip: wing bars, tail patterns and face stripes are the classic field marks.",
  "Tip: listen to its call on the answer screen. Calls often split look-alikes.",
  "Tip: little brown birds are hard for everyone. Focus on one mark at a time.",
];
function encourageAfterMiss(s, picked) {
  if (!$("toast").hidden && $("toastText").textContent.startsWith("Daily goal")) return;
  if (picked && Math.random() > 0.6) return;
  const other = picked || (Math.random() < 0.24 ? s.similar?.[0]?.s : null);
  if (other) {
    showToast(picked ? `Mixed up ${nameOf(s)} and ${nameOf(other)}? See them side by side`
      : `${nameOf(s)} is easily confused with ${nameOf(other)}`,
      { action: { label: "Compare", run: () => openCompare(s, other) }, ms: 7000 });
    return;
  }
  if (Math.random() < MISSED_CHANCE) showToast(MISSED_MESSAGES[Math.floor(Math.random() * MISSED_MESSAGES.length)]);
}

// The momentum bird fills from empty (M −20) to full (M +20); gold when momentum is high.
function updateMomentum() {
  if (!learn) return;
  const m = Learn.momentum(learn);
  const f = Math.max(0.04, Math.min(1, (m + 20) / 40));
  const el = $("score");
  el.style.setProperty("--mb-y", `${(1 - f) * 38}px`);
  el.classList.toggle("high", m >= Learn.C.HIGH);
  el.classList.toggle("low", m < -4);
  el.setAttribute("aria-label", `Momentum: ${Math.round(f * 100)}%`);
}
$("score").addEventListener("click", () => showToast(
  "Your momentum bird fills up as you get birds right and drops when you miss. The fuller it is, the faster new birds are added.",
  { ms: 7000 }));

// Got it / Missed it: a moment of feedback, then the next bird rises in.
let grading = false;
function grade(result) {
  if (grading) return;
  record(result);
  const mastered = lastAnswer.mastered;
  pulseScore(result === "right");
  if (result === "right") {
    haptic(mastered ? [12, 60, 12] : 10);
    const kept = !mastered && lastAnswer.before >= Learn.C.MASTERED;
    popBadge(mastered ? `★<small>Mastered</small>` : kept ? keptBadge() : "✓", mastered ? "star" : kept ? "kept" : "good");
    if (mastered) celebrateMastered(card.s);
  } else {
    haptic(10);
    encourageAfterMiss(card.s);
  }
  grading = true;
  $("grade").querySelectorAll("button").forEach((x) => { x.disabled = true; });
  setTimeout(() => {
    grading = false;
    $("grade").querySelectorAll("button").forEach((x) => { x.disabled = false; });
    nextCard();
    riseIn();
  }, result === "right" ? (mastered ? 1000 : 520) : 120);
}

// The next bird comes up gently from behind.
function riseIn() {
  placeCard({ x: 0, y: 0, r: 0, s: 0.94, o: 0 });
  animate("card", { ...cardPos }, { s: 1, o: 1 }, { response: 0.35, onUpdate: placeCard });
}

function pulseScore(good) {
  const el = $("score");
  el.classList.remove("good", "bad");
  void el.offsetWidth;  // restart the colour flash
  el.classList.add(good ? "good" : "bad");
  animate("score", { s: 1.25 }, { s: 1 }, {
    damping: 0.5, response: 0.3,
    onUpdate: ({ s }) => { el.style.transform = s === 1 ? "" : `scale(${s})`; },
  });
}

function setPanels({ ask = false, grade = false, after = false, choices = false }) {
  $("ask").hidden = !ask;
  $("grade").hidden = !grade;
  $("after").hidden = !after;
  $("choices").hidden = !choices;
}

function nextCard() {
  stopAudio();
  resetZoom();
  fillQueue();
  card = queue.shift();
  card.calls ??= card.s.calls;
  // A bird never shown before gets a NEW tag (decided once per card, so Undo keeps it).
  card.isNew ??= !Learn.bird(learn, card.s.id).seen && !seenBirds.has(card.s.id);
  seenBirds.add(card.s.id);
  save(SEEN_KEY, [...seenBirds]);
  if (settings.family) { familyState().n++; saveFamilyRound(); }
  else { Learn.shown(learn, card.s.id, Date.now()); saveLearn(); }
  lastWhy = card.why || "";
  card.hintMiss = false;
  $("newTag").hidden = !card.isNew;
  $("photoCall").hidden = card.calls.length === 0;  // hearing the call while guessing is free
  fillQueue();
  // Once this bird's photos are on their way, fetch the next bird's too.
  const upcoming = queue[0];
  setTimeout(() => warmPhotos(upcoming.photos), 3000);
  stopAnim("reveal");
  stopAnim("card");
  hideBadge();
  document.body.classList.remove("titled");
  $("card").classList.remove("more-below");
  placeCard({ x: 0, y: 0, r: 0, s: 1, o: 1 });
  $("card").classList.remove("revealed");
  // The photo goes back to the top of the card for the next bird.
  if ($("media").parentElement !== $("card")) $("card").prepend($("media"));
  $("media").style.height = "";
  $("media").style.flexBasis = "";
  $("info").style.removeProperty("--rise");
  $("info").style.removeProperty("--fade");
  $("info").hidden = true;
  $("info").scrollTop = 0;
  buildCarousel(card.photos);
  $("sound").hidden = true;
  setPanels({ ask: true });
  devLine();
}

function credit(attr) {
  // "(c) Jane Doe, some rights reserved (CC BY-NC), uploaded by ..." -> "Jane Doe (CC BY-NC)"
  const m = attr.match(/^\(c\)\s*([^,]+).*?\(([^)]+)\)/i);
  return m ? `${m[1].trim()} (${m[2]})` : attr;
}

function showInfo(result) {
  const s = card.s;
  showNames(s);
  $("sci").textContent = s.sci;
  $("family").textContent = s.familyName ? `${s.familyName} (${s.family})` : s.family || "";
  const group = areaInfo().groupOf[s.id];
  const tags = [...(group ? [`<span class="level-${group}">${LEVEL_NAMES[group]} in ${areaName()}</span>`] : []),
    ...s.countries.map((c) => `<span>${COUNTRY_NAMES[c]}</span>`)];
  $("tags").innerHTML = tags.join("");
  $("hearCall").hidden = card.calls.length === 0;
  $("details").replaceChildren();
  // How the guess went, as a banner above the name.
  const res = $("result");
  res.hidden = !result;
  if (result) {
    res.className = `result ${result.ok ? "good" : "bad"}`;
    res.textContent = result.message
      || (result.ok ? "✓ Correct!" : `✗ You picked ${result.picked}`);
  }
  if (window.renderDetails) window.renderDetails(s, $("details"));
  $("snooze").disabled = false;
  $("snooze").innerHTML = "Seeing this bird too often? <b>Hide it for a day</b>";
  const photoCredits = [...new Set(s.photos.map((p) => credit(p.attr)))].join("; ");
  const call = card.calls[card.callIndex];
  $("credits").textContent = `Photos via iNaturalist: ${photoCredits}.`
    + (call ? ` Recording: ${call.attr}.` : "");
  // Learn both ways: call cards now show the photos.
  $("sound").hidden = true;
  resetZoom();
  const media = $("media"), info = $("info"), cardEl = $("card");
  const wasRevealed = cardEl.classList.contains("revealed");
  const from = media.getBoundingClientRect().height;
  const to = Math.round(cardEl.clientHeight * 0.38);
  cardEl.classList.add("revealed");
  info.hidden = false;
  // The photo becomes the top of the scrolling answer, so it scrolls away with the text using
  // the phone's own scrolling (nothing changes size while you scroll).
  if (media.parentElement !== info) info.prepend(media);
  media.style.height = `${to}px`;
  info.scrollTop = 0; // only works once visible: always open at the name
  $("barTitle").textContent = nameOf(s);
  recentre();
  if (wasRevealed) return;
  // The photo shrinks smoothly to make room, and the answer rises in below it.
  animate("reveal", { h: from, y: 40, o: 0 }, { h: to, y: 0, o: 1 }, {
    response: 0.45,
    onUpdate: ({ h, y, o }) => {
      media.style.height = `${h}px`;
      info.style.setProperty("--rise", `${y}px`);
      info.style.setProperty("--fade", String(o));
    },
    onDone: () => { info.style.removeProperty("--rise"); info.style.removeProperty("--fade"); recentre(); scrollEdges(); },
  });
}

// Once the name has scrolled away, it appears small in the header (like iOS titles do), and the
// see-through toolbar gets its edge line only while there is more text underneath it.
$("info").addEventListener("scroll", () => {
  if ($("card").classList.contains("revealed")) scrollEdges();
}, { passive: true });

// The description, range map and Wikipedia text arrive after the answer opens; when they change the
// height, the edge line and the small title are checked again without waiting for a scroll.
if ("ResizeObserver" in window) {
  new ResizeObserver(() => { if ($("card").classList.contains("revealed")) scrollEdges(); }).observe($("details"));
}

function scrollEdges() {
  const info = $("info");
  const revealed = $("card").classList.contains("revealed");
  const titled = revealed && $("name").getBoundingClientRect().bottom < info.getBoundingClientRect().top + 4;
  document.body.classList.toggle("titled", titled);
  $("card").classList.toggle("more-below", revealed && info.scrollHeight - info.scrollTop - info.clientHeight > 2);
}

// The photo area changes size on reveal and on rotation; keep the current photo in view.
function recentre() {
  requestAnimationFrame(() => { carousel.scrollLeft = slideIndex * carousel.clientWidth; });
}
window.addEventListener("resize", () => { resetZoom(); recentre(); });

function reveal() {
  showInfo();
  setPanels({ grade: true });
}

// "What kind of bird": the last word of the English name, so Blacksmith Lapwing -> Lapwing.
// Capitalised compounds use their last part (Fish-Eagle -> Eagle); Bee-eater, White-eye stay whole.
const KIND_ALIASES = {
  "Sugar-bird": "Sugarbird", "Rock-jumper": "Rockjumper", "Widow-bird": "Widowbird",
  Loerie: "Turaco", Lourie: "Turaco", Dikkop: "Thick-knee", Neddicky: "Cisticola", Bokmakierie: "Bushshrike",
  Mallard: "Duck", Shoveler: "Duck", Pochard: "Duck", Shelduck: "Duck", Stonechat: "Chat", Whinchat: "Chat",
  Chaffinch: "Finch", Quailfinch: "Finch", Vleiloerie: "Coucal", Rockjumper: "Rockjumper",
};

function kindOf(s) {
  if (/ Wood Hoopoe$/.test(s.name)) return "Wood Hoopoe";  // not the same family as Common Hoopoe
  const last = s.name.split(" ").pop();
  if (KIND_ALIASES[last]) return KIND_ALIASES[last];
  const tail = last.split("-").pop();
  return /^[A-Z]/.test(tail) ? tail : last;
}

function choiceButtons(prompt, options, label, onPick) {
  const box = $("choices");
  box.replaceChildren();
  const p = document.createElement("p");
  p.className = "prompt";
  p.textContent = prompt;
  box.append(hintTools(), p);
  for (const o of options) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label(o);
    b.addEventListener("click", () => onPick(o, b));
    box.append(b);
  }
  setPanels({ choices: true });
}

// Extra clues while guessing: the call (on photo cards), a photo (on call cards) and the range.
function hintTools() {
  const row = document.createElement("div");
  row.className = "hint-tools";
  const add = (label, onClick) => {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = label;
    b.addEventListener("click", onClick);
    row.append(b);
    return b;
  };
  if (card.kind === "call" && !$("sound").hidden) add(`${icon("camera")} Show photo`, (e) => { $("sound").hidden = true; e.currentTarget.remove(); });
  add(`${icon("map")} Show range`, showRangeHint);
  return row;
}

async function showRangeHint() {
  const [info, map] = await Promise.all([loadInfo(card.s), loadMap()]);
  const body = $("rangeHintBody");
  body.replaceChildren();
  if (info && map && info.cells.length) {
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = "Where this bird has been recorded — brighter means more records.";
    body.append(rangeMap(map, info.cells), note);
    if (info.months.some(Boolean)) body.append(monthChart(info.months));
  } else {
    body.textContent = "No range data for this bird (offline?).";
  }
  openSheet($("rangeHint"));
}

// Step 1: guess the kind of bird until right. Distractors get harder: same family, same order, anything.
function hint() {
  logEvent("hint", card.s.id);
  const kind = kindOf(card.s);
  const others = [];
  const tiers = [(s) => s.family === card.s.family, (s) => s.order === card.s.order, () => true];
  for (const inTier of tiers) {
    const kinds = shuffle([...new Set(species.filter(inTier).map(kindOf))])
      .filter((k) => k !== kind && !others.includes(k));
    if (kinds.length) others.push(kinds[0]);
  }
  while (others.length < 3) {
    const k = kindOf(species[Math.floor(Math.random() * species.length)]);
    if (k !== kind && !others.includes(k)) others.push(k);
  }
  choiceButtons("What kind of bird is it?", shuffle([kind, ...others]), (k) => k, (k, b) => {
    if (k !== kind) { card.hintMiss = true; b.classList.add("wrong"); b.disabled = true; shake(b); haptic(10); return; }
    b.classList.add("correct");
    haptic(10);
    for (const other of $("choices").querySelectorAll("button")) other.disabled = true;
    setTimeout(() => whichOne(kind), 600);
  });
}

// Step 2: which bird of that kind. Fill up with look-alikes if the kind has fewer than four birds.
function whichOne(kind) {
  const same = shuffle(species.filter((s) => s !== card.s && kindOf(s) === kind)).slice(0, 3);
  if (!same.length) { choose(card.s, "✓ Correct!"); return; }
  const fill = similar(card.s).filter((s) => !same.includes(s)).slice(0, 3 - same.length);
  choiceButtons(`Which ${kind}?`, shuffle([card.s, ...same, ...fill]), nameOf, (s, b) => {
    // Show at once whether the pick was right, then the answer.
    const ok = s === card.s;
    b.classList.add(ok ? "correct" : "wrong");
    if (!ok) {
      shake(b);
      [...$("choices").querySelectorAll("button")].find((x) => x.textContent === nameOf(card.s))?.classList.add("correct");
    }
    haptic(10);
    for (const other of $("choices").querySelectorAll("button")) other.disabled = true;
    setTimeout(() => choose(s), ok ? 450 : 900);
  });
}

// After a hint: right only if there was no mistake anywhere in the hint (Dirk Progression, Q32).
function choose(chosen, message) {
  const ok = chosen === card.s;
  record(ok && !card.hintMiss ? "hintRight" : "hintWrong", ok ? null : chosen);
  showInfo({ ok, picked: nameOf(chosen), message });
  if (lastAnswer.mastered) { popBadge(`★<small>Mastered</small>`, "star"); celebrateMastered(card.s); }
  else if (ok && !card.hintMiss && lastAnswer.before >= Learn.C.MASTERED) popBadge(keptBadge(), "kept");
  if (!ok) encourageAfterMiss(card.s, chosen);
  setPanels({ after: true });
}

// result: "right" | "wrong" | "hintRight" | "hintWrong". The Dirk Progression changes the bird's
// weight and the momentum (learn.js); the old right / wrong counts are kept too (synced as before).
function record(result, picked) {
  if (settings.family) { familyAnswer(result); devLine(); return; }
  const st = stats[card.s.id] || { right: 0, wrong: 0, hint: 0, streak: 0 };
  const right = result === "right";
  st[right ? "right" : "wrong"] = (st[right ? "right" : "wrong"] || 0) + 1;
  if (result.startsWith("hint")) st.hint = (st.hint || 0) + 1;
  st.streak = right ? (st.streak || 0) + 1 : 0;
  st.seen = st.updated = new Date().toISOString();
  stats[card.s.id] = st;
  save(STATS_KEY, stats);
  if (picked) noteMixup(card.s.id, picked.id);
  markDirty(card.s.id);

  lastAnswer = Learn.answer(learn, card.s.id, result, Date.now(), areaSplit().l.length);
  logEvent("answer", card.s.id, { r: result, kind: "photo", w: lastAnswer.after, m: lastAnswer.m, why: card.why });
  if (lastAnswer.mastered) logEvent("mastered", card.s.id, { w: lastAnswer.after });
  const goalNow = typeof noteDay === "function" && noteDay(right, lastAnswer.mastered);
  const stickerNow = typeof earnSticker === "function" ? earnSticker() : null;
  const added = topUp();
  saveLearn();
  queue = [];  // the next bird depends on this answer
  session.seen++;
  if (right) session.right++;
  updateMomentum();
  // While signed out, each new batch also offers to sign in, so the new birds aren't lost.
  const keep = signedOut() ? { action: { label: "Sign in", run: () => signInFrom("batch") }, ms: 7000 } : {};
  if (added.length) {
    const birds = `${added.length} new bird${added.length === 1 ? "" : "s"}`;
    showToast(signedOut() ? `${birds} added! Sign in to keep them`
      : `${birds} added — ${PRAISE[Math.floor(Math.random() * PRAISE.length)]}`, keep);
    if (goalNow) setTimeout(celebrateGoal, 2600);
  } else if (goalNow) {
    celebrateGoal();
  } else {
    nudgeSignIn();
  }
  if (stickerNow) setTimeout(() => showSticker(stickerNow, { earned: true }), added.length ? 2600 : 1100);
  allKnownMessage();
  devLine();
}

// Every bird in the area (or family) is mastered: say so, with a way to the settings, so nobody is
// left practising birds they already know. Once, until something here needs learning again.
function allKnownMessage() {
  if (settings.family) return;  // practising a family has its own "well done" (familyAnswer)
  const parts = areaSplit();
  const key = settings.family ? `family:${settings.family}` : settings.area;
  if (parts.l.length || parts.unadded.length) {
    if (learn.allKnown[key]) { delete learn.allKnown[key]; saveLearn(); }
    return;
  }
  if (learn.allKnown[key] || !(parts.mastered.length + parts.resting.length)) return;
  learn.allKnown[key] = true;
  saveLearn();
  logEvent("all_mastered", null, { area: settings.area, family: settings.family || undefined });
  showToast("Well done! All birds in this section are mastered. Select a new area or family in settings",
    { action: { label: "Settings", run: openSettings }, ms: 10000 });
}

// Reminders to sign in, so progress isn't lost: once after the first 10 answers on this phone,
// with every batch of new birds (above), and once a day when the app is opened.
const NUDGE_KEY = "sabirds.signInNudged.v1";
const DAILY_NUDGE_KEY = "sabirds.signInDaily.v1";
const signedOut = () => typeof authClient !== "undefined" && Boolean(authClient) && !account;
const answerCount = () => Object.values(stats).reduce((n, st) => n + (st.right || 0) + (st.wrong || 0), 0);

function signInFrom(from) {
  save("sabirds.signInFrom.v1", from);  // which reminder worked, for the dashboard
  signIn();
}

function nudgeSignIn() {
  if (!signedOut() || load(NUDGE_KEY, false) || answerCount() < 10) return;
  save(NUDGE_KEY, true);
  save(DAILY_NUDGE_KEY, new Date().toDateString());  // that's today's reminder
  showToast("Sign in to keep your progress safe", { action: { label: "Sign in", run: () => signInFrom("first") }, ms: 8000 });
}

function dailySignInNudge() {
  if (!signedOut() || answerCount() < 10) return;  // brand-new players get the 10-answer one first
  const today = new Date().toDateString();
  if (load(DAILY_NUDGE_KEY, "") === today) return;
  save(DAILY_NUDGE_KEY, today);
  const n = Object.keys(stats).filter(mastered).length;
  showToast(n ? `Welcome back! Sign in to save your ${n} mastered bird${n === 1 ? "" : "s"}`
    : "Welcome back! Sign in to keep your progress safe",
  { action: { label: "Sign in", run: () => signInFrom("daily") }, ms: 8000 });
}
// Coming back to the app (it often resumes rather than restarts) counts as opening it.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  setTimeout(dailySignInNudge, 1500);
  if (learn && species.length) { wakeLearn(); devLine(); }  // a new session or a new day
});

/* ---------- Info: description, range map, months ---------- */

const infoCache = new Map();
let mapData = null;

function loadInfo(s) {
  if (!infoCache.has(s.id)) {
    infoCache.set(s.id, fetch(`data/info/${s.id}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  }
  return infoCache.get(s.id);
}

function loadMap() {
  mapData ??= fetch("data/map.json").then((r) => r.json()).catch(() => null);
  return mapData;
}

const SVG = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

function rangeMap(map, cells) {
  const { west, east, south, north } = map.bounds;
  const k = Math.cos((25 * Math.PI) / 180); // squash longitude so the region keeps its shape
  const px = (lng) => (lng - west) * k * 10;
  const py = (lat) => (north - lat) * 10;
  const svg = svgEl("svg", { viewBox: `0 0 ${px(east)} ${py(south)}`, class: "range", role: "img",
                              "aria-label": "Range map: shaded where the bird has been recorded" });
  for (const rings of Object.values(map.countries)) {
    for (const ring of rings) {
      const d = ring.map(([lng, lat], i) => `${i ? "L" : "M"}${px(lng).toFixed(1)},${py(lat).toFixed(1)}`).join("") + "Z";
      svg.append(svgEl("path", { d, class: "land" }));
    }
  }
  const size = 6.2; // ~0.6 degree cells
  for (const [lat, lng, level] of cells) {
    svg.append(svgEl("rect", { x: px(lng) - size * k / 2, y: py(lat) - size / 2, width: size * k, height: size,
                               class: `cell c${level}` }));
  }
  return svg;
}

function monthChart(months) {
  const max = Math.max(...months, 1);
  const wrap = document.createElement("div");
  wrap.className = "months";
  "JFMAMJJASOND".split("").forEach((m, i) => {
    const col = document.createElement("div");
    if (i === new Date().getMonth()) { col.className = "now"; col.title = "This month"; }
    col.innerHTML = `<span style="height:${Math.max(3, (months[i] / max) * 100)}%"></span><b>${m}</b>`;
    wrap.append(col);
  });
  return wrap;
}

function section(title, ...children) {
  const h = document.createElement("h3");
  h.textContent = title;
  return [h, ...children];
}

const wikiCache = new Map();

// The phone asks Wikipedia directly (the service worker keeps each answer).
function loadWiki(s) {
  if (!wikiCache.has(s.id)) wikiCache.set(s.id, liveWiki(s).catch(() => null));
  return wikiCache.get(s.id);
}

const WIKI_SECTIONS = [
  ["Description", ["description", "identification", "appearance", "plumage"]],
  ["Distribution & habitat", ["distribution", "habitat", "range"]],
  ["Behaviour", ["behaviour", "behavior", "ecology"]],
  ["Diet", ["diet", "feeding", "food"]],
  ["Breeding", ["breeding", "nesting", "reproduction"]],
  ["Voice", ["voice", "call", "vocal"]],
];

// Cut at the last full sentence before `limit` characters.
function trimText(text, limit) {
  text = text.replace(/\s+/g, " ").trim();
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > limit / 3 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(" ")) + "…";
}

async function wikiExtract(title) {
  const params = new URLSearchParams({
    action: "query", format: "json", formatversion: "2", redirects: "1", prop: "extracts",
    explaintext: "1", exsectionformat: "wiki", titles: title, origin: "*",
  });
  const r = await fetch(`https://en.wikipedia.org/w/api.php?${params}`);
  const page = (await r.json()).query?.pages?.[0];
  return page && !page.missing && page.extract ? page : null;
}

async function liveWiki(s) {
  const title = decodeURIComponent((s.wiki || "").split("/wiki/").pop() || "").replace(/_/g, " ");
  const page = (title && await wikiExtract(title)) || await wikiExtract(s.name);
  if (!page) return null;
  const parts = ("\n" + page.extract).split(/\n==\s*([^=\n]+?)\s*==\n/);
  const found = [];
  for (let i = 1; i < parts.length; i += 2) {
    found.push([parts[i], parts[i + 1].replace(/\n=+\s*[^=\n]+?\s*=+\n/g, "\n")]);
  }
  const used = new Set();
  const sections = [];
  for (const [ours, words] of WIKI_SECTIONS) {
    const hit = found.find(([h, body]) => !used.has(h) && body.trim() && words.some((w) => h.toLowerCase().includes(w)));
    if (hit) { used.add(hit[0]); sections.push({ h: ours, text: trimText(hit[1], 900) }); }
  }
  return {
    title: page.title,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`,
    intro: trimText(parts[0], 700),
    sections,
  };
}

const para = (text) => {
  const p = document.createElement("p");
  p.textContent = text;
  return p;
};

window.renderDetails = async (s, el) => {
  const [info, wiki, map] = await Promise.all([loadInfo(s), loadWiki(s), loadMap()]);
  if (card?.s !== s) return;
  const wikiSection = (h) => wiki?.sections.find((x) => x.h === h);
  const about = wiki?.intro || info?.summary;
  if (about) el.append(...section("About", para(about)));
  if (wikiSection("Description")) el.append(...section("Description", para(wikiSection("Description").text)));
  if (s.similar.length || Object.keys(mixups[s.id] || {}).length) {
    el.append(...section("Easily confused with", ...lookalikes(s)));
  }
  if (map && info?.cells.length) {
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = "Shaded where it has been recorded — brighter means more records.";
    el.append(...section("Range in Southern Africa", rangeMap(map, info.cells), note));
  }
  if (wikiSection("Distribution & habitat")) {
    el.append(...section("Distribution & habitat", para(wikiSection("Distribution & habitat").text)));
  }
  if (info?.months.some(Boolean)) el.append(...section("Records by month", monthChart(info.months)));
  for (const h of ["Behaviour", "Diet", "Breeding", "Voice"]) {
    if (wikiSection(h)) el.append(...section(h, para(wikiSection(h).text)));
  }
  const url = wiki?.url || info?.wiki;
  if (url) {
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = "Read more on Wikipedia →";
    a.className = "wiki";
    el.append(a);
  }
  if (wiki) $("credits").textContent += " Text: Wikipedia (CC BY-SA 4.0).";
};

/* ---------- Easily confused with ---------- */

function lookalikes(s) {
  const grid = document.createElement("div");
  grid.className = "lookalikes";
  // Birds you picked by mistake for this one come first, then the known look-alikes.
  const mine = Object.entries((typeof mixups !== "undefined" && mixups[s.id]) || {})
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => ({ s: species.find((x) => x.id === Number(id)), why: "mine", n }))
    .filter((x) => x.s);
  const list = [...mine, ...s.similar.filter((x) => !mine.some((m) => m.s === x.s))];
  for (const { s: other, why, n } of list) {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = `<img alt="" loading="lazy"><span></span><small></small>`;
    b.querySelector("img").src = photoUrl(other.photos[0], "square");
    b.querySelector("span").textContent = nameOf(other);
    b.querySelector("small").textContent = why === "mine" ? `You mixed these up ${n}×`
      : why === "mixup" ? "Often mixed up" : "Close relative";
    b.addEventListener("click", () => openCompare(s, other));
    grid.append(b);
  }
  const note = document.createElement("p");
  note.className = "note";
  note.textContent = "Tap one to compare side by side.";
  return [grid, note];
}

// A bird's photos side by side: swipe through them, or tap for the next one.
function comparePhotos(s) {
  const wrap = document.createElement("div");
  wrap.className = "cmp-photos";
  const strip = document.createElement("div");
  strip.className = "cmp-strip";
  s.photos.forEach((p, i) => {
    const img = document.createElement("img");
    img.alt = `${nameOf(s)}, photo ${i + 1}`;
    img.draggable = false;
    if (i > 0) img.loading = "lazy";
    img.src = photoUrl(p, "medium");
    strip.append(img);
  });
  const count = document.createElement("span");
  count.className = "cmp-count";
  const at = () => Math.round(strip.scrollLeft / (strip.clientWidth || 1));
  const show = () => { count.textContent = `${at() + 1} / ${s.photos.length}`; };
  strip.addEventListener("scroll", show, { passive: true });
  strip.addEventListener("click", () => {
    const next = (at() + 1) % s.photos.length;
    strip.scrollTo({ left: next * strip.clientWidth, behavior: reducedMotion() ? "auto" : "smooth" });
  });
  count.hidden = s.photos.length < 2;
  show();
  wrap.append(strip, count);
  return wrap;
}

function compareColumn(s) {
  const col = document.createElement("div");
  col.className = "col";
  const photos = comparePhotos(s);
  const name = document.createElement("h3");
  name.textContent = nameOf(s);
  const alt = document.createElement("p");
  alt.className = "alt-name";
  setAltName(alt, s);
  const was = document.createElement("p");
  was.className = "was-name";
  was.textContent = s.was ? `Formerly ${s.was}` : "";
  was.hidden = !s.was;
  const sci = document.createElement("p");
  sci.className = "sci";
  sci.textContent = s.sci;
  const text = document.createElement("p");
  text.className = "desc";
  text.textContent = "…";
  loadWiki(s).then((w) => {
    const d = w?.sections.find((x) => x.h === "Description")?.text || w?.intro || "";
    text.textContent = trimText(d, 420);
  });
  col.append(photos, name, alt, was, sci);
  if (s.calls.length) {
    const audio = new Audio();
    audio.preload = "none";
    const play = document.createElement("button");
    play.type = "button";
    play.className = "btn ghost small";
    play.addEventListener("click", () => {
      if (audio.dataset.failed) return;
      if (!audio.getAttribute("src")) audio.src = s.calls[0].url;
      audio.paused ? audio.play().catch(() => {}) : audio.pause();
    });
    col.append(audio, play);
    bindCall(audio, play, "short");
  }
  // Where each bird has been recorded, side by side with the other's.
  const range = document.createElement("div");
  range.className = "cmp-range";
  Promise.all([loadInfo(s), loadMap()]).then(([info, map]) => {
    if (info && map && info.cells.length) range.append(rangeMap(map, info.cells));
    else range.textContent = "No range data";
  });
  col.append(range, text);
  return col;
}

function openCompare(a, b) {
  logEvent("compare", a.id, { with: b.id });
  $("audio").pause();
  const body = $("compareBody");
  stopCompareCalls(body);
  body.replaceChildren(compareColumn(a), compareColumn(b));
  openSheet($("compare"));
}

// One bird on its own (from the bird lists on the progress screen): photos, names, how it's going,
// its call, range map and description, like one side of Compare.
function openBird(s) {
  logEvent("bird_info", s.id);
  $("audio").pause();
  stopCompareCalls($("birdInfoBody"));
  const col = compareColumn(s);
  const meta = document.createElement("p");
  meta.className = "bird-meta";
  const group = areaInfo().groupOf[s.id];
  const state = { mastered: "Mastered", learning: "Learning", new: "To be seen" }[Learn.status(learn, s.id)];
  meta.textContent = [state, group && `${LEVEL_NAMES[group]} in ${areaName()}`, familyName(s)].filter(Boolean).join(" · ");
  col.querySelector(".sci").after(meta);
  $("birdInfoTitle").textContent = nameOf(s);
  $("birdInfoBody").replaceChildren(col);
  openSheet($("birdInfo"));
}

// Recordings in Compare (or the one-bird sheet) stop when it closes or shows other birds.
function stopCompareCalls(body = $("compareBody")) {
  for (const a of body.querySelectorAll("audio")) {
    a.pause();
    a.removeAttribute("src");
    a.load();
    callButtons.delete(a);
  }
}
$("compare").addEventListener("close", () => stopCompareCalls());
$("birdInfo").addEventListener("close", () => stopCompareCalls($("birdInfoBody")));

/* ---------- Where: named areas and near me ---------- */

const NEAR_KM = 50;
let nearData = null;

function km(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2
    + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

// Birds whose range cells (~0.6 degree squares) lie within NEAR_KM of the point.
async function computeNear(near) {
  nearData ??= fetch("data/near.json").then((r) => r.json());
  const { ids, cells } = await nearData;
  const found = new Set();
  for (const [key, list] of Object.entries(cells)) {
    const [lat, lng] = key.split(",").map(Number);
    if (km(near.lat, near.lng, lat, lng) <= NEAR_KM + 35) list.forEach((i) => found.add(ids[i]));
  }
  return found;
}

function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("no geolocation")); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      reject,
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 3600000 },
    );
  });
}

// One list: Everywhere, Near me, each country, then each country's regions.
function fillAreaSelect() {
  const sel = $("areaSelect");
  sel.innerHTML = `<option value="all">Everywhere</option><option value="near">Near me (within ${NEAR_KM} km)</option>`;
  const countries = document.createElement("optgroup");
  countries.label = "Countries";
  for (const [code, name] of Object.entries(COUNTRY_NAMES)) countries.append(new Option(name, `c:${code}`));
  sel.append(countries);
  for (const [code, name] of Object.entries(COUNTRY_NAMES)) {
    const list = areas.areas.filter((a) => a.country === code);
    if (!list.length) continue;
    const group = document.createElement("optgroup");
    group.label = `Regions: ${name}`;
    for (const a of list) group.append(new Option(`${a.name} (${areas.birds[a.id].length})`, a.id));
    sel.append(group);
  }
}

$("areaSelect").addEventListener("change", async () => {
  if ($("areaSelect").value !== "near") return;
  $("setCount").textContent = "Finding your location…";
  nearPending = (async () => {
    pendingNear = await locate();
    nearSet = await computeNear(pendingNear);
  })();
  try {
    await nearPending;
  } catch {
    pendingNear = null;
    $("areaSelect").value = settings.area;
    alert("Couldn't get your location. Allow location access for this app in Settings → Privacy → Location Services → Safari Websites.");
  }
  nearPending = null;
  updateCount();
});

let pendingNear = null;

/* ---------- Settings sheet ---------- */

function openSettings() {
  const form = $("settings").querySelector("form");
  for (const el of form.elements) {
    if (el.name === "names") el.checked = el.value === (afFirst ? "af" : "en");
  }
  $("areaSelect").value = settings.area;
  $("familyNow").hidden = !settings.family;
  $("familyNowName").textContent = settings.family ? familyLabel(settings.family) : "";
  familyStop = false;
  pendingNear = settings.near;
  updateCount();
  openSheet($("settings"));
}

function readSettings() {
  const area = $("areaSelect").value || "all";
  // A family is chosen from its bird list; picking an area (or "go back") stops it.
  const family = familyStop || area !== settings.area ? "" : settings.family || "";
  return { v: 2, area, near: area === "near" ? pendingNear : null, family, u: settings.u };
}

function updateCount() {
  const prev = settings;
  settings = readSettings();
  const ids = areaInfo().ids;
  const pool = ids.filter((id) => Learn.bird(learn, id).added).length;
  const known = ids.filter(mastered).length;
  settings = prev;
  $("setCount").textContent = !ids.length ? "No birds here — try another area"
    : `${ids.length} birds here · ${pool} in your pool · ${known} mastered`;
}

$("settings").addEventListener("change", (e) => {
  if (e.target.name !== "names") { updateCount(); return; }
  // Takes effect straight away, without changing the study set or the card.
  afFirst = e.target.value === "af";
  save(NAMES_KEY, afFirst ? "af" : "en");
  save(NAMES_U_KEY, new Date().toISOString());
  profileChanged();
  logEvent("names", null, { first: afFirst ? "af" : "en" });
  if (card && $("card").classList.contains("revealed")) {
    showNames(card.s);
    $("barTitle").textContent = nameOf(card.s);
  }
});
let nearPending = null;  // location lookup still running when the sheet closes
let familyStop = false;  // "go back to the area" tapped in the settings

$("familyStop").addEventListener("click", () => {
  familyStop = true;
  closeSheet($("settings"));
});

$("settings").addEventListener("close", async () => {
  if (nearPending) await nearPending.catch(() => {});
  const next = readSettings();
  if (next.area === settings.area && JSON.stringify(next.near) === JSON.stringify(settings.near)
      && next.family === (settings.family || "")) return;
  if (next.area === "near" && !next.near) return;  // location was refused: keep the area
  applyArea(next.area, next.near, { family: next.family });
});

// A new area or family: the birds already learned keep their weights everywhere; new birds come
// from this area's own groups (Beginner first). A family is practice only (familyAnswer).
function applyArea(area, near, { family = "", fromSync = false } = {}) {
  settings = { v: 2, area, near, family, u: fromSync ? settings.u : new Date().toISOString() };
  save(SETTINGS_KEY, settings);
  if (!fromSync) logEvent(family ? "family" : "area", null, { area, family: family || undefined });
  $("filterSummary").textContent = summary();
  topUp();
  const ids = areaInfo().ids;
  const known = ids.filter(mastered).length;
  if (family && !fromSync) { familyRound = null; saveFamilyRound(); }
  if (!fromSync) showToast(family ? `${areaName()}: ${ids.length} bird${ids.length === 1 ? "" : "s"} to practise. Practice doesn't change your progress.`
    : `${areaName()}: you've mastered ${known} of its ${ids.length} birds`);
  queue = [];
  nextCard();
  allKnownMessage();
  if (!fromSync && typeof syncSoon === "function") syncSoon();
}

// Study one family across all areas (from its bird list), or go back to the whole area.
function studyFamily(family) {
  applyArea(settings.area, settings.near, { family });
}
/* ---------- Suggest a better Afrikaans name ---------- */

let nameFor = null;
function openNameSheet(s) {
  nameFor = s;
  $("nameNow").textContent = s.af;
  $("nameBird").textContent = s.name;
  $("nameSuggest").value = "";
  $("nameNote").value = "";
  $("nameSend").disabled = true;
  openSheet($("nameSheet"));
}
$("nameSheet").addEventListener("input", () => {
  $("nameSend").disabled = !$("nameSuggest").value.trim() && !$("nameNote").value.trim();
});
$("nameSuggest").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();  // Enter sends instead of closing the sheet
  if (!$("nameSend").disabled) $("nameSend").click();
});
$("nameSend").addEventListener("click", () => {
  reportName(nameFor, $("nameSuggest").value.trim(), $("nameNote").value.trim());
  logEvent("name_report", nameFor.id);
  haptic(10);
  closeSheet($("nameSheet"));
  showToast("Thanks! We'll take a look.");
});

$("openSettings").addEventListener("click", openSettings);
$("setLine").addEventListener("click", openSettings);

/* ---------- Wiring ---------- */

$("audio").addEventListener("error", () => {
  if ($("audio").getAttribute("src")) onCallError();
});
bindCall($("audio"), $("play"), "round");
bindCall($("audio"), $("hearCall"), "long");
bindCall($("audio"), $("photoCall"), "short");
$("play").addEventListener("click", playCall);
$("photoCall").addEventListener("click", (e) => { e.stopPropagation(); playCall(); });
$("hearCall").addEventListener("click", playCall);
$("otherCall").addEventListener("click", () => {
  card.callIndex = (card.callIndex + 1) % card.calls.length;
  showCall();
});
$("reveal").addEventListener("click", reveal);
$("hint").addEventListener("click", hint);
$("gotIt").addEventListener("click", () => grade("right"));
$("missed").addEventListener("click", () => grade("wrong"));
$("next").addEventListener("click", nextCard);
$("skip").addEventListener("click", skipCard);
for (const id of ["reveal", "hint"]) $(id).addEventListener("click", hideToast);
$("flag").addEventListener("click", askHidePhoto);

// "Seeing this bird too often?": keep it out of the cards for a day (with Undo).
$("snooze").addEventListener("click", () => {
  const s = card.s;
  snoozed = Object.fromEntries(Object.entries(snoozed).filter(([, until]) => until > Date.now()));
  snoozed[s.id] = Date.now() + SNOOZE_MS;
  logEvent("snooze", s.id);
  save(SNOOZE_KEY, snoozed);
  profileChanged();
  queue = queue.filter((c) => c.s.id !== s.id);
  $("snooze").disabled = true;
  $("snooze").textContent = `${nameOf(s)} is hidden until tomorrow`;
  showToast(`${nameOf(s)} hidden for a day`, {
    undo: () => {
      delete snoozed[s.id];
      snoozed[`undo:${s.id}`] = Date.now() + SNOOZE_MS;  // so another phone's copy doesn't bring it back
      save(SNOOZE_KEY, snoozed);
      profileChanged();
      if (card.s === s) {
        $("snooze").disabled = false;
        $("snooze").innerHTML = "Seeing this bird too often? <b>Hide it for a day</b>";
      }
    },
  });
});

// Keep the page itself from zooming or rubber-banding; only the carousel, the info panel, the
// sheets and the quiz photos (.qp-photo, quiz.js) may move.
// iOS only shows :active (pressed) styles when the page listens for touches.
document.addEventListener("touchstart", () => {}, { passive: true });
document.addEventListener("gesturestart", (e) => e.preventDefault());
document.addEventListener("touchmove", (e) => {
  if (!e.target.closest(".carousel, .info, .sheet, .qp-photo")) e.preventDefault();
}, { passive: false });

// The app opens from the copy on the phone (sw.js), so it asks for a new version itself rather than
// leaving that to the browser, which iPhones (above all Home Screen apps) don't always do. It asks
// each time the app opens, and when it comes back to the screen after an hour or more away. A new
// version downloads in the background and shows the next time the app opens.
if ("serviceWorker" in navigator) {
  whenFirstPhotoShown(() => navigator.serviceWorker.register("sw.js").then((reg) => {
    let lastCheck = Date.now();
    reg.update().catch(() => {});
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible" || Date.now() - lastCheck < 60 * 60 * 1000) return;
      lastCheck = Date.now();
      reg.update().catch(() => {});
    });
  }).catch(() => {}));
}

$("filterSummary").textContent = summary();
// The call list isn't needed for the first card: the first bird shows without waiting for it,
// and the recordings are added when they arrive.
const callsLoaded = fetch("data/calls.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
// The bird list is the one file the app can't start without, so a failed try (a moment without
// signal, or the server briefly answering with an error) is tried twice more before giving up.
// The first try is a plain fetch, so it picks up the download index.html already started.
async function loadSpecies() {
  for (const wait of [0, 1000, 3000]) {
    if (wait) await new Promise((done) => setTimeout(done, wait));
    try {
      const r = await fetch("data/species.json", wait ? { cache: "no-cache" } : undefined);
      if (r.ok) return await r.json();
    } catch { /* try again */ }
  }
  throw new Error("bird list unavailable");
}
Promise.all([
  loadSpecies(),
  {},  // recordings: added once they arrive, so the first bird never waits for them
  fetch("data/similar.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  fetch("data/areas.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  fetch("data/spread.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
])
  .then(async ([data, calls, similarData, areaData, spreadData]) => {
    spread = spreadData;
    if (areaData) {
      areas = areaData;
      areaSets = Object.fromEntries(Object.entries(areas.birds).map(([id, list]) => [id, new Set(list)]));
    }
    if (settings.area === "near" && settings.near) nearSet = await computeNear(settings.near).catch(() => null);
    fillAreaSelect();
    species = data.map((s) => {
      const removed = new Set(photoDecisions.removed);
      const kept = new Set(photoDecisions.kept);
      const photos = s.photos.filter((p) => removed.has(p.id) ? false : kept.has(p.id) || !hiddenPhotos.has(p.id));
      return { ...s, photos: photos.length ? photos : s.photos, calls: calls[s.id] || [] };
    });
    const byId = new Map(species.map((s) => [s.id, s]));
    for (const s of species) {
      s.similar = (similarData[s.id] || [])
        .filter(([id]) => byId.has(id))
        .map(([id, why]) => ({ s: byId.get(id), why }));
    }
    speciesById = new Map(species.map((s) => [s.id, s]));
    // First load after the Dirk Progression arrived: today's progress becomes weights.
    if (!learn) { learn = Learn.migrate(stats, [...seenBirds], Date.now()); saveLearn(); }
    wakeLearn();
    topUp();
    $("filterSummary").textContent = summary();
    nextCard();
    // The recordings arrive after the first bird is showing (see callsLoaded above).
    callsLoaded.then((all) => {
      for (const s of species) s.calls = all[s.id] || [];
      for (const c of [card, ...queue]) c.calls = cardCalls(c.s).calls;
      if (!$("info").hidden) $("hearCall").hidden = card.calls.length === 0;
      if ($("sound").hidden) $("photoCall").hidden = card.calls.length === 0;
    });
    devLine();
    logEvent("open", null, { area: settings.area, offline: !navigator.onLine, ...VISIT_SOURCE });
    moveHome(startSync());
    if (typeof startWalkthrough === "function") startWalkthrough();
  })
  .catch(() => {
    const box = document.createElement("div");
    box.className = "load-error";
    const retry = document.createElement("button");
    retry.className = "btn primary";
    retry.textContent = "Try again";
    retry.addEventListener("click", () => location.reload());
    box.append("Could not load bird data. Check your connection.", retry);
    $("carousel").replaceChildren(box);
  });

// luister. v0.13 — optionele cloud-sync met individuele Supabase-login.
// Dit bestand bevat geen privé-sleutels. De gebruiker voert zelf de publieke projectconfiguratie in.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.10/+esm";

const $ = id => document.getElementById(id);
const CONFIG_KEY = "luister-cloud-config-v1";
const DIRTY = "luister-cloud-unsynced-v1";
const PLAYLISTS = "luister-playlists-v1";
const CHAPTERS = "luister-spotify-chapters-v1";
const ACTIVE = "luister-active-playlist";
let client = null, user = null, timer = null, busy = false;

function say(message) {
  const output = $("cloudStatus");
  if (output) output.textContent = message;
}
function json(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; }
  catch { return fallback; }
}
function config() {
  const raw = json(CONFIG_KEY, null);
  if (!raw || typeof raw.url !== "string" || typeof raw.key !== "string") return null;
  try {
    const u = new URL(raw.url);
    if (u.protocol !== "https:" || !/^[a-z0-9-]+\.supabase\.co$/.test(u.hostname) || u.pathname !== "/") return null;
    if (!/^(sb_publishable_|eyJ)[A-Za-z0-9_.-]+$/.test(raw.key)) return null;
    return { url: u.origin, key: raw.key };
  } catch { return null; }
}
function readLocal() {
  const ps = json(PLAYLISTS, []);
  const cs = json(CHAPTERS, {});
  return {
    version: 1,
    playlists: Array.isArray(ps) ? ps.filter(p => p && typeof p.name === "string" && typeof p.url === "string").slice(0, 100).map(p => ({name: p.name.slice(0, 80), url: p.url})) : [],
    chapters: cs && typeof cs === "object" && !Array.isArray(cs) ? cs : {},
    active: localStorage.getItem(ACTIVE) || ""
  };
}
function equal(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function writeLocal(data) {
  if (!data || data.version !== 1 || !Array.isArray(data.playlists)) throw Error("Onbekend cloudgegevensformaat");
  const valid = data.playlists.filter(p => p && typeof p.name === "string" && typeof p.url === "string" && /^https:\/\/open\.spotify\.com\/playlist\/[a-zA-Z0-9]{22}$/.test(p.url)).slice(0, 100);
  const chapters = data.chapters && typeof data.chapters === "object" && !Array.isArray(data.chapters) ? data.chapters : {};
  localStorage.setItem(PLAYLISTS, JSON.stringify(valid));
  localStorage.setItem(CHAPTERS, JSON.stringify(chapters));
  const active = valid.some(p => p.url === data.active) ? data.active : (valid[0]?.url || "");
  localStorage.setItem(ACTIVE, active);
  if (active) localStorage.setItem("luister-playlist-url", active);
  else localStorage.removeItem("luister-playlist-url");
}
function setButtons(loggedIn) {
  for (const id of ["cloudSync", "cloudSignOut"]) $(id).disabled = !loggedIn;
  $("cloudLogin").disabled = loggedIn;
  $("cloudRegister").disabled = loggedIn;
}
async function initialize() {
  const cfg = config();
  if (!cfg) { say("Cloud nog niet ingesteld."); setButtons(false); return; }
  try {
    client = createClient(cfg.url, cfg.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: "implicit" }
    });
    const { data: { user: u }, error } = await client.auth.getUser();
    if (error && !/missing|session/i.test(error.message)) throw error;
    user = u;
    setButtons(!!user);
    if (user) {
      say("Ingelogd. Gegevens synchroniseren…");
      await reconcile();
    } else say("Cloud ingesteld. Log in om je gegevens te synchroniseren.");
  } catch (error) { say("Cloudverbinding mislukt: " + error.message); setButtons(false); }
}
async function saveCloud() {
  if (!client || !user || busy) return;
  busy = true;
  try {
    const payload = readLocal();
    const { error } = await client.from("luister_profiles").upsert({
      user_id: user.id, data: payload, updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    if (error) throw error;
    localStorage.removeItem(DIRTY);
    say("Opgeslagen in de cloud.");
  } catch (error) {
    localStorage.setItem(DIRTY, "1");
    say("Cloudopslag mislukt: " + error.message);
  } finally { busy = false; }
}
async function reconcile() {
  if (!client || !user || busy) return;
  busy = true;
  try {
    const { data, error } = await client.from("luister_profiles").select("data").eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!data) {
      busy = false;
      await saveCloud();
      return;
    }
    const local = readLocal(), remote = data.data;
    if (localStorage.getItem(DIRTY) === "1") {
      busy = false;
      await saveCloud();
      return;
    }
    if (!equal(local, remote)) {
      writeLocal(remote);
      say("Cloudgegevens opgehaald. App verversen…");
      window.location.reload();
      return;
    }
    say("Alles is gesynchroniseerd.");
  } catch (error) {
    say("Synchroniseren mislukt: " + error.message);
  } finally { busy = false; }
}
function validInputs() {
  const rawUrl = $("cloudUrl").value.trim().replace(/\/+$/, "");
  const rawKey = $("cloudKey").value.trim();
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:" || !/^[a-z0-9-]+\.supabase\.co$/.test(u.hostname) || u.pathname !== "/") throw Error("url");
    if (!/^(sb_publishable_|eyJ)[A-Za-z0-9_.-]+$/.test(rawKey)) throw Error("key");
    return { url: u.origin, key: rawKey };
  } catch { throw Error("Controleer de Supabase Project URL en publishable key."); }
}
$("cloudSaveConfig").addEventListener("click", async () => {
  try {
    const cfg = validInputs();
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
    if (client && user) await client.auth.signOut();
    client = null; user = null;
    await initialize();
    say("Cloudconfiguratie opgeslagen. Log in om te synchroniseren.");
  } catch (error) { say(error.message); }
});
async function auth(method) {
  if (!client) { say("Sla eerst de Supabase-instellingen op."); return; }
  const email = $("cloudEmail").value.trim();
  const password = $("cloudPassword").value;
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 8) { say("Vul je e-mailadres en een wachtwoord van minimaal 8 tekens in."); return; }
  say("Bezig…");
  try {
    if (method === "register") {
      const { error } = await client.auth.signUp({ email, password });
      if (error) throw error;
      say("Account aangevraagd. Bevestig zo nodig de e-mail en log daarna in.");
    } else {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      user = data.user;
      setButtons(true);
      $("cloudPassword").value = "";
      await reconcile();
    }
  } catch (error) { say("Inloggen mislukt: " + error.message); }
}
$("cloudRegister").addEventListener("click", () => auth("register"));
$("cloudLogin").addEventListener("click", () => auth("login"));
$("cloudSync").addEventListener("click", reconcile);
$("cloudSignOut").addEventListener("click", async () => {
  if (!client) return;
  await client.auth.signOut();
  user = null;
  setButtons(false);
  say("Uitgelogd. Lokale gegevens blijven op dit apparaat staan.");
});
window.addEventListener("luister:data-change", () => {
  localStorage.setItem(DIRTY, "1");
  if (!user || !client) return;
  clearTimeout(timer);
  timer = setTimeout(saveCloud, 1100);
});
const cfg = config();
if (cfg) { $("cloudUrl").value = cfg.url; $("cloudKey").value = cfg.key; }
initialize();

// ==================== 1. CONFIG & DICTIONARY ====================
// Вставьте свой Google OAuth Client ID для реального входа через Google на вашем домене (например, GitHub Pages)
const GOOGLE_CLIENT_ID = "";
// Вставьте @username вашего нового Telegram-бота (без @) — и оплата заработает сразу!
const TG_BOT_USERNAME = "LexiChainPayBot";
// Секрет подписи кодов — должен совпадать с CODE_SECRET в tg_bot/bot.py!
const CODE_SECRET = "LEXICHAIN_PRIME_2026";

const INITIAL_FREE_HINTS = 3;
const STUDY_PAGE_SIZE = 48;

const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];

// Decompress 62,000+ words into a Set & Letter Index in ~15ms
const ALPH = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const BASE_DICT_SET = new Set();
const WORDS_BY_LETTER = {};
for (let i = 97; i <= 122; i++) WORDS_BY_LETTER[String.fromCharCode(i)] = [];

(function decompressDict() {
  const tokens = COMPRESSED_DICT.split(" ");
  let prev = "";
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!t) continue;
    const prefixLen = ALPH.indexOf(t[0]);
    const word = prev.slice(0, prefixLen) + t.slice(1);
    BASE_DICT_SET.add(word);
    const first = word[0];
    if (WORDS_BY_LETTER[first]) WORDS_BY_LETTER[first].push(word);
    prev = word;
  }
})();

// Fast lookup map for EN -> { en, pos, ru, tj, level, ex }
const TRANSLATION_MAP = new Map();
const STUDY_SINGLE_WORDS = [];
BUILTIN_STUDY_VOCAB.forEach(([en, pos, ru, tj, level, ex]) => {
  const key = en.trim().toLowerCase();
  const entry = { en: en.trim(), key, pos: pos || "", ru: ru || "", tj: tj || "", level: level || "A1", ex: ex || "" };
  if (!TRANSLATION_MAP.has(key)) TRANSLATION_MAP.set(key, entry);
  // Also map single clean tokens inside entries like "a, an" or "color / colour"
  if (/^[a-z]{2,24}$/.test(key)) {
    STUDY_SINGLE_WORDS.push(entry);
  }
});

// ==================== 2. MULTI-ACCOUNT PERSISTENT STATE ====================
const STORAGE_KEYS = {
  activeUser: "lexichain_active_user_v2",
  profiles: "lexichain_profiles_v2",
  prefs: "lexichain_prefs_v2",
  // Legacy v1 keys for smooth migration
  oldCustom: "lexichain_custom_words_v1",
  oldLearned: "lexichain_learned_v1",
  oldStats: "lexichain_stats_v1"
};

function safeReadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}
function safeWriteJSON(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (e) {}
}

function makeDefaultProfile(id, name, email, provider, picture) {
  return {
    id,
    name: name || "Гость",
    email: email || "",
    provider: provider || "local", // 'guest' | 'local' | 'google'
    picture: picture || "",
    bestScore: 0,
    bestStreak: 0,
    hintsBalance: INITIAL_FREE_HINTS,
    learned: [],
    customWords: [],
    redeemedCodes: []
  };
}

let prefs = safeReadJSON(STORAGE_KEYS.prefs, { sound: true, autoSpeak: false, theme: "dark", langMode: "both" });
let profilesMap = safeReadJSON(STORAGE_KEYS.profiles, null);

if (!profilesMap || typeof profilesMap !== "object") {
  const guest = makeDefaultProfile("guest", "Гость", "", "guest", "");
  // Migrate v1 progress if present
  const oldCustom = safeReadJSON(STORAGE_KEYS.oldCustom, []);
  const oldLearned = safeReadJSON(STORAGE_KEYS.oldLearned, []);
  const oldStats = safeReadJSON(STORAGE_KEYS.oldStats, { bestScore: 0, bestStreak: 0 });
  if (Array.isArray(oldCustom)) guest.customWords = oldCustom;
  if (Array.isArray(oldLearned)) guest.learned = oldLearned;
  guest.bestScore = Number(oldStats.bestScore) || 0;
  guest.bestStreak = Number(oldStats.bestStreak) || 0;
  profilesMap = { guest };
  safeWriteJSON(STORAGE_KEYS.profiles, profilesMap);
}

let activeUserId = safeReadJSON(STORAGE_KEYS.activeUser, "guest");
if (!profilesMap[activeUserId]) {
  activeUserId = profilesMap.guest ? "guest" : Object.keys(profilesMap)[0];
}

function getProfile() {
  if (!profilesMap[activeUserId]) {
    profilesMap[activeUserId] = makeDefaultProfile("guest", "Гость", "", "guest", "");
    activeUserId = "guest";
  }
  const p = profilesMap[activeUserId];
  if (typeof p.hintsBalance !== "number" || Number.isNaN(p.hintsBalance)) {
    p.hintsBalance = INITIAL_FREE_HINTS;
  }
  if (!Array.isArray(p.learned)) p.learned = [];
  if (!Array.isArray(p.customWords)) p.customWords = [];
  if (!Array.isArray(p.redeemedCodes)) p.redeemedCodes = [];
  return p;
}

function saveProfiles() {
  safeWriteJSON(STORAGE_KEYS.profiles, profilesMap);
  safeWriteJSON(STORAGE_KEYS.activeUser, activeUserId);
}

let customWords = [];
let learnedWords = new Set();
const CUSTOM_DICT_SET = new Set();

function loadActiveProfileData() {
  const p = getProfile();
  customWords = p.customWords;
  learnedWords = new Set(p.learned);
  syncCustomIndex();
  updateAuthUI();
  updateHintsUI();
}

function syncCustomIndex() {
  CUSTOM_DICT_SET.clear();
  customWords.forEach(item => {
    const w = (item.en || "").toLowerCase().trim();
    if (!w) return;
    CUSTOM_DICT_SET.add(w);
    if (item.ru || item.tj) {
      TRANSLATION_MAP.set(w, {
        en: w,
        key: w,
        pos: "ваше",
        ru: item.ru || "",
        tj: item.tj || "",
        level: "custom",
        ex: "Добавлено вами в базу LEXICHAIN."
      });
    }
  });
}

function updateHintsUI() {
  const bal = getProfile().hintsBalance;
  const ids = ["hintCountLabel", "headerHintCount", "sidebarHintCount", "shopCurrentHints", "profHints"];
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = bal;
  });
}

function updateAuthUI() {
  const p = getProfile();
  const initial = (p.name || "Г").trim().charAt(0).toUpperCase();
  const dot = document.getElementById("authAvatarDot");
  const nameEl = document.getElementById("authDisplayName");
  const modalAvatar = document.getElementById("authModalAvatar");
  const modalName = document.getElementById("authModalName");
  const modalSub = document.getElementById("authModalSub");
  const logoutBtn = document.getElementById("btnLogout");

  if (dot) dot.textContent = initial;
  if (nameEl) nameEl.textContent = p.id === "guest" ? "Войти" : p.name;
  if (modalAvatar) modalAvatar.textContent = initial;
  if (modalName) modalName.textContent = p.name;
  if (modalSub) {
    modalSub.textContent = p.provider === "google"
      ? `Google: ${p.email || "подключён"}`
      : p.id === "guest"
        ? "Гостевой режим (локально в браузере)"
        : "Локальный профиль (прогресс сохранён)";
  }
  if (logoutBtn) logoutBtn.classList.toggle("hidden", p.id === "guest");

  const ps = document.getElementById("profBestScore");
  const pl = document.getElementById("profLearned");
  if (ps) ps.textContent = p.bestScore;
  if (pl) pl.textContent = learnedWords.size;

  renderSavedProfilesList();
}

function renderSavedProfilesList() {
  const wrap = document.getElementById("savedProfilesList");
  if (!wrap) return;
  const entries = Object.values(profilesMap);
  wrap.innerHTML = entries.map(p => {
    const active = p.id === activeUserId;
    return `<button type="button" data-switch-user="${escapeAttr(p.id)}" class="switch-user-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold transition border ${active ? 'bg-indigo-600 text-white border-indigo-400' : 'glass-panel text-slate-300 border-slate-500/20 hover:border-indigo-400/50'}">${escapeHtml(p.name)}</button>`;
  }).join("");
}

function switchProfile(id) {
  if (!profilesMap[id]) return;
  activeUserId = id;
  saveProfiles();
  loadActiveProfileData();
  updateDbCounts();
  renderCustomWordsList();
  renderStudyView();
  renderGameUI();
  showToast(`Активный профиль: ${getProfile().name}`, "success");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, "&#39;");
}

// ==================== 3. AUDIO SYNTH & 3-TIER TTS ====================
let audioCtx = null;
function playTone(type) {
  if (!prefs.sound) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    const now = audioCtx.currentTime;
    if (type === "success") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.12);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now);
      osc.stop(now + 0.19);
    } else if (type === "bot") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(380, now);
      osc.frequency.exponentialRampToValueAtTime(480, now + 0.1);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (type === "error") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.linearRampToValueAtTime(140, now + 0.18);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.21);
    } else if (type === "add" || type === "coin") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(660, now + 0.08);
      osc.frequency.setValueAtTime(880, now + 0.16);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc.start(now);
      osc.stop(now + 0.34);
    }
  } catch (e) {}
}

let currentAudioEl = null;
let cachedVoices = [];
const dictAudioCache = new Map();

function loadSpeechVoices() {
  try {
    if ("speechSynthesis" in window) {
      cachedVoices = window.speechSynthesis.getVoices() || [];
    }
  } catch (e) {}
}
if ("speechSynthesis" in window) {
  loadSpeechVoices();
  window.speechSynthesis.onvoiceschanged = loadSpeechVoices;
}

function speakViaWebSpeech(cleanWord) {
  return new Promise((resolve) => {
    try {
      if (!("speechSynthesis" in window)) return resolve(false);
      loadSpeechVoices();
      const synth = window.speechSynthesis;
      const runSpeak = () => {
        const utter = new SpeechSynthesisUtterance(cleanWord);
        utter.lang = "en-US";
        utter.rate = 0.92;
        utter.volume = 1;
        const enVoice =
          cachedVoices.find(v => /^en[-_]US/i.test(v.lang)) ||
          cachedVoices.find(v => /^en[-_]GB/i.test(v.lang)) ||
          cachedVoices.find(v => /^en/i.test(v.lang));
        if (enVoice) utter.voice = enVoice;
        let settled = false;
        const finish = (ok) => {
          if (!settled) { settled = true; resolve(ok); }
        };
        utter.onstart = () => finish(true);
        utter.onend = () => finish(true);
        utter.onerror = () => finish(false);
        synth.speak(utter);
        setTimeout(() => finish(synth.speaking || synth.pending), 900);
      };
      if (synth.speaking || synth.pending) {
        synth.cancel();
        setTimeout(runSpeak, 50);
      } else {
        runSpeak();
      }
    } catch (e) {
      resolve(false);
    }
  });
}

function playAudioUrl(url) {
  return new Promise((resolve) => {
    try {
      if (currentAudioEl) {
        currentAudioEl.pause();
        currentAudioEl.src = "";
      }
      const audio = new Audio();
      audio.preload = "auto";
      currentAudioEl = audio;
      let settled = false;
      const finish = (ok) => {
        if (!settled) { settled = true; resolve(ok); }
      };
      const timer = setTimeout(() => finish(false), 3500);
      audio.onplaying = () => { clearTimeout(timer); finish(true); };
      audio.onerror = () => { clearTimeout(timer); finish(false); };
      audio.src = url;
      const p = audio.play();
      if (p && typeof p.then === "function") {
        p.then(() => { clearTimeout(timer); finish(true); }).catch(() => { clearTimeout(timer); finish(false); });
      }
    } catch (e) {
      resolve(false);
    }
  });
}

async function fetchDictionaryAudioUrl(cleanWord) {
  if (dictAudioCache.has(cleanWord)) return dictAudioCache.get(cleanWord);
  try {
    const resp = await fetch("https://api.dictionaryapi.dev/api/v2/entries/en/" + encodeURIComponent(cleanWord));
    if (!resp.ok) { dictAudioCache.set(cleanWord, null); return null; }
    const data = await resp.json();
    if (Array.isArray(data)) {
      for (const entry of data) {
        if (Array.isArray(entry.phonetics)) {
          const found = entry.phonetics.find(p => p.audio && p.audio.startsWith("http"));
          if (found) {
            dictAudioCache.set(cleanWord, found.audio);
            return found.audio;
          }
        }
      }
    }
  } catch (e) {}
  dictAudioCache.set(cleanWord, null);
  return null;
}

async function speakWord(word, triggerBtn = null) {
  // For compound entries like "a, an" or "be able to", speak cleanly
  const clean = String(word || "").split(",")[0].trim().toLowerCase();
  if (!clean) return;

  if (triggerBtn) {
    triggerBtn.classList.add("ring-2", "ring-cyan-400", "scale-105");
    setTimeout(() => triggerBtn.classList.remove("ring-2", "ring-cyan-400", "scale-105"), 700);
  }

  // Tier 1: Direct native US English MP3 audio
  const directUrl = "https://dict.youdao.com/dictvoice?audio=" + encodeURIComponent(clean) + "&type=2";
  const okDirect = await playAudioUrl(directUrl);
  if (okDirect) return;

  // Tier 2: Free Dictionary API real studio MP3 fallback
  const firstToken = clean.split(/\s+/)[0];
  const apiUrl = await fetchDictionaryAudioUrl(firstToken);
  if (apiUrl) {
    const okApi = await playAudioUrl(apiUrl);
    if (okApi) return;
  }

  // Tier 3: Browser Web Speech API (offline fallback)
  const okSpeech = await speakViaWebSpeech(clean);
  if (!okSpeech) {
    showToast("Озвучка недоступна без интернета или голосов TTS в браузере.", "warn");
  }
}

function showToast(msg, tone = "info") {
  const container = document.getElementById("toastContainer");
  const el = document.createElement("div");
  const colors = {
    info: "border-indigo-500/40 bg-slate-900/95 text-slate-100",
    success: "border-emerald-500/45 bg-emerald-950/95 text-emerald-200",
    error: "border-rose-500/45 bg-rose-950/95 text-rose-200",
    warn: "border-amber-500/45 bg-amber-950/95 text-amber-200"
  };
  el.className = `pointer-events-auto px-4 py-2.5 rounded-xl border text-xs font-semibold shadow-xl animate-pop ${colors[tone] || colors.info}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 0.25s ease";
    setTimeout(() => el.remove(), 260);
  }, 2900);
}

// ==================== 4. SMART ENGLISH DICTIONARY VALIDATION ====================
function isKnownWord(rawWord) {
  const w = rawWord.toLowerCase().trim();
  if (BASE_DICT_SET.has(w) || CUSTOM_DICT_SET.has(w)) return true;
  if (w.length >= 4) {
    if (w.endsWith("s") && BASE_DICT_SET.has(w.slice(0, -1))) return true;
    if (w.endsWith("es") && BASE_DICT_SET.has(w.slice(0, -2))) return true;
    if (w.endsWith("ies") && BASE_DICT_SET.has(w.slice(0, -3) + "y")) return true;
    if (w.endsWith("ed") && (BASE_DICT_SET.has(w.slice(0, -2)) || BASE_DICT_SET.has(w.slice(0, -1)))) return true;
    if (w.endsWith("ied") && BASE_DICT_SET.has(w.slice(0, -3) + "y")) return true;
    if (w.endsWith("ing") && (BASE_DICT_SET.has(w.slice(0, -3)) || BASE_DICT_SET.has(w.slice(0, -3) + "e"))) return true;
    if (w.endsWith("ing") && w.length >= 6 && w[w.length - 4] === w[w.length - 5] && BASE_DICT_SET.has(w.slice(0, -4))) return true;
    if (w.endsWith("er") && (BASE_DICT_SET.has(w.slice(0, -2)) || BASE_DICT_SET.has(w.slice(0, -1)))) return true;
    if (w.endsWith("est") && (BASE_DICT_SET.has(w.slice(0, -3)) || BASE_DICT_SET.has(w.slice(0, -2)))) return true;
    if (w.endsWith("ly") && BASE_DICT_SET.has(w.slice(0, -2))) return true;
  }
  return false;
}

// ==================== 5. GAME ENGINE ====================
const game = {
  mode: "bot-easy",
  chain: [],
  usedSet: new Set(),
  requiredLetter: null,
  turn: "player",
  score: 0,
  streak: 0,
  isOver: false,
  blitzSeconds: 15,
  blitzInterval: null,
  pendingUnknownWord: null
};

function clearBlitzTimer() {
  if (game.blitzInterval) {
    clearInterval(game.blitzInterval);
    game.blitzInterval = null;
  }
}

function startBlitzTimer() {
  clearBlitzTimer();
  if (game.mode !== "blitz" || game.isOver) return;
  game.blitzSeconds = 15;
  updateBlitzUI();
  game.blitzInterval = setInterval(() => {
    game.blitzSeconds--;
    updateBlitzUI();
    if (game.blitzSeconds <= 0) {
      clearBlitzTimer();
      endGame("Время вышло!", `Вы собрали цепочку из ${game.chain.length} слов и набрали ${game.score} очков.`);
    }
  }, 1000);
}

function updateBlitzUI() {
  const wrap = document.getElementById("blitzTimerWrap");
  const track = document.getElementById("blitzBarTrack");
  if (game.mode === "blitz") {
    wrap.classList.remove("hidden");
    wrap.classList.add("flex");
    track.classList.remove("hidden");
    document.getElementById("blitzTimeText").textContent = `${Math.max(0, game.blitzSeconds)}s`;
    const pct = Math.max(0, Math.min(100, (game.blitzSeconds / 15) * 100));
    document.getElementById("blitzBarFill").style.width = `${pct}%`;
  } else {
    wrap.classList.add("hidden");
    wrap.classList.remove("flex");
    track.classList.add("hidden");
  }
}

function endGame(title, desc) {
  game.isOver = true;
  clearBlitzTimer();
  playTone("error");
  document.getElementById("gameOverTitle").textContent = title;
  document.getElementById("gameOverDesc").textContent = desc;
  document.getElementById("gameOverBanner").classList.remove("hidden");
  document.getElementById("wordInput").disabled = true;
  document.getElementById("btnSubmitWord").disabled = true;
}

function resetGame(newMode = game.mode) {
  clearBlitzTimer();
  game.mode = newMode;
  game.chain = [];
  game.usedSet.clear();
  game.requiredLetter = null;
  game.turn = "player";
  game.score = 0;
  game.streak = 0;
  game.isOver = false;
  game.pendingUnknownWord = null;

  document.getElementById("gameOverBanner").classList.add("hidden");
  document.getElementById("feedbackBox").classList.add("hidden");
  const inp = document.getElementById("wordInput");
  inp.disabled = false;
  inp.value = "";
  document.getElementById("btnSubmitWord").disabled = false;

  document.querySelectorAll(".mode-btn").forEach(btn => {
    const active = btn.dataset.mode === game.mode;
    btn.className = active
      ? "mode-btn px-3 py-1.5 rounded-xl text-xs font-semibold transition border bg-indigo-500/20 text-indigo-300 border-indigo-400/45"
      : "mode-btn px-3 py-1.5 rounded-xl text-xs font-semibold transition border border-transparent text-slate-400 hover:bg-slate-500/10";
  });

  updateBlitzUI();
  updateInputMatchIndicator();
  renderGameUI();
  inp.focus();
}

function pickBotWord(letter) {
  const studyCandidates = STUDY_SINGLE_WORDS
    .map(v => v.key)
    .filter(w => w[0] === letter && !game.usedSet.has(w));
  const customCandidates = customWords
    .map(c => c.en.toLowerCase())
    .filter(w => w[0] === letter && !game.usedSet.has(w));
  const allLetterWords = (WORDS_BY_LETTER[letter] || []).filter(w => !game.usedSet.has(w));

  if (game.mode === "bot-easy") {
    const easyPool = studyCandidates.filter(w => {
      const tr = TRANSLATION_MAP.get(w);
      return tr && (tr.level === "A1" || tr.level === "A2");
    });
    const pool = [...easyPool, ...customCandidates];
    if (pool.length > 0) return pool[Math.floor(Math.random() * pool.length)];
    if (studyCandidates.length > 0) return studyCandidates[Math.floor(Math.random() * studyCandidates.length)];
    const shortPool = allLetterWords.filter(w => w.length >= 3 && w.length <= 6);
    if (shortPool.length > 0) return shortPool[Math.floor(Math.random() * shortPool.length)];
  } else if (game.mode === "bot-medium" || game.mode === "blitz") {
    if (studyCandidates.length > 0 && Math.random() < 0.55) {
      return studyCandidates[Math.floor(Math.random() * studyCandidates.length)];
    }
    const medPool = allLetterWords.filter(w => w.length >= 4 && w.length <= 9);
    if (medPool.length > 0) return medPool[Math.floor(Math.random() * medPool.length)];
  } else if (game.mode === "bot-hard") {
    const trickyEnds = new Set(["x", "y", "k", "z", "v", "w", "q", "e", "t"]);
    const hardPool = allLetterWords.filter(w => w.length >= 6 && trickyEnds.has(w[w.length - 1]));
    if (hardPool.length > 0) return hardPool[Math.floor(Math.random() * hardPool.length)];
    const longPool = allLetterWords.filter(w => w.length >= 7);
    if (longPool.length > 0) return longPool[Math.floor(Math.random() * longPool.length)];
  }

  if (allLetterWords.length > 0) return allLetterWords[Math.floor(Math.random() * allLetterWords.length)];
  return null;
}

function commitWord(word, owner) {
  const clean = word.toLowerCase().trim();
  const pts = owner === "bot" ? 0 : (10 + Math.max(0, clean.length - 3) * 3 + (game.streak >= 5 ? 5 : 0));
  game.usedSet.add(clean);
  game.chain.push({ word: clean, owner, points: pts });
  game.requiredLetter = clean[clean.length - 1];

  if (owner !== "bot") {
    game.score += pts;
    game.streak += 1;
    const p = getProfile();
    if (game.score > p.bestScore) p.bestScore = game.score;
    if (game.streak > p.bestStreak) p.bestStreak = game.streak;
    saveProfiles();
    updateAuthUI();
    playTone("success");
    if (game.streak > 0 && game.streak % 10 === 0 && typeof confetti === "function") {
      confetti({ particleCount: 55, spread: 60, origin: { y: 0.7 } });
      showToast(`🔥 Невероятная серия: ${game.streak} слов подряд!`, "success");
    }
  } else {
    playTone("bot");
    if (prefs.autoSpeak) speakWord(clean);
  }

  hideFeedback();

  if (game.mode === "pvp") {
    game.turn = owner === "player" ? "p2" : "player";
    renderGameUI();
  } else if (owner === "player") {
    game.turn = "bot";
    clearBlitzTimer();
    renderGameUI();
    setTimeout(() => {
      if (game.isOver) return;
      const botWord = pickBotWord(game.requiredLetter);
      if (!botWord) {
        if (typeof confetti === "function") confetti({ particleCount: 90, spread: 75 });
        endGame("Вы победили бота! 🏆", `У бота закончились слова на букву «${game.requiredLetter.toUpperCase()}»! Ваш счёт: ${game.score}.`);
        return;
      }
      commitWord(botWord, "bot");
      game.turn = "player";
      renderGameUI();
      if (game.mode === "blitz") startBlitzTimer();
      document.getElementById("wordInput").focus();
    }, 420);
  }
}

function showFeedback(html, variant = "error") {
  const box = document.getElementById("feedbackBox");
  const styles = {
    error: "bg-rose-500/12 border border-rose-500/35 text-rose-300",
    unknown: "bg-amber-500/12 border border-amber-500/40 text-amber-200",
    hint: "bg-cyan-500/12 border border-cyan-500/35 text-cyan-200"
  };
  box.className = `mt-3 rounded-xl p-3 text-xs sm:text-sm animate-pop ${styles[variant] || styles.error}`;
  box.innerHTML = html;
  box.classList.remove("hidden");
}

function hideFeedback() {
  document.getElementById("feedbackBox").classList.add("hidden");
}

function handleWordSubmit(e) {
  e.preventDefault();
  if (game.isOver || game.turn === "bot") return;

  const inp = document.getElementById("wordInput");
  const raw = inp.value.trim().toLowerCase();
  if (!raw) return;

  if (!/^[a-z]+$/.test(raw)) {
    playTone("error");
    inp.classList.add("animate-shake");
    setTimeout(() => inp.classList.remove("animate-shake"), 350);
    showFeedback("Используйте только английские буквы <strong>A–Z</strong> без пробелов, цифр и кириллицы.", "error");
    return;
  }
  if (raw.length < 2) {
    playTone("error");
    showFeedback("Слово должно состоять минимум из <strong>2 букв</strong>.", "error");
    return;
  }
  if (game.requiredLetter && raw[0] !== game.requiredLetter) {
    playTone("error");
    inp.classList.add("animate-shake");
    setTimeout(() => inp.classList.remove("animate-shake"), 350);
    showFeedback(`Слово должно начинаться на букву <strong class="font-mono text-base uppercase text-amber-300">${game.requiredLetter.toUpperCase()}</strong>! Вы ввели на «${raw[0].toUpperCase()}».`, "error");
    return;
  }
  if (game.usedSet.has(raw)) {
    playTone("error");
    inp.classList.add("animate-shake");
    setTimeout(() => inp.classList.remove("animate-shake"), 350);
    showFeedback(`Слово <strong class="font-mono uppercase">${raw}</strong> уже было использовано в этой игре!`, "error");
    return;
  }
  if (!isKnownWord(raw)) {
    playTone("error");
    game.pendingUnknownWord = raw;
    showFeedback(`
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <div class="font-bold">Слово <span class="font-mono uppercase text-amber-300">«${escapeHtml(raw)}»</span> не найдено в базе программы.</div>
          <div class="text-[11px] opacity-85 mt-0.5">Если это реальное английское слово, добавьте его в базу данных сайта!</div>
        </div>
        <button type="button" id="btnOpenAddModalInline" class="shrink-0 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow transition">
          + Добавить в базу
        </button>
      </div>
    `, "unknown");
    const inlineBtn = document.getElementById("btnOpenAddModalInline");
    if (inlineBtn) inlineBtn.addEventListener("click", () => openAddWordModal(raw));
    return;
  }

  inp.value = "";
  updateInputMatchIndicator();
  const owner = game.mode === "pvp" ? game.turn : "player";
  commitWord(raw, owner);
}

function openAddWordModal(word) {
  game.pendingUnknownWord = word;
  document.getElementById("modalWordEn").value = word;
  document.getElementById("modalWordRu").value = "";
  document.getElementById("modalWordTj").value = "";
  const modal = document.getElementById("addWordModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
  document.getElementById("modalWordRu").focus();
}

function closeAddWordModal() {
  const modal = document.getElementById("addWordModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

function addWordToCustomDB(enRaw, ruRaw, tjRaw) {
  const en = enRaw.trim().toLowerCase();
  const ru = (ruRaw || "").trim();
  const tj = (tjRaw || "").trim();
  if (!/^[a-z]{2,24}$/.test(en)) return { ok: false, reason: "Только английские буквы (2–24 символа)." };
  const p = getProfile();
  const existingIdx = p.customWords.findIndex(c => c.en === en);
  if (existingIdx >= 0) {
    if (ru) p.customWords[existingIdx].ru = ru;
    if (tj) p.customWords[existingIdx].tj = tj;
  } else {
    p.customWords.unshift({ en, ru, tj, addedAt: new Date().toLocaleDateString("ru-RU") });
  }
  saveProfiles();
  customWords = p.customWords;
  syncCustomIndex();
  updateDbCounts();
  renderCustomWordsList();
  renderStudyView();
  playTone("add");
  return { ok: true };
}

function formatWordHighlight(word) {
  if (word.length <= 1) return `<span class="text-amber-300 font-black">${word}</span>`;
  return `<span class="text-cyan-400 font-black">${word[0]}</span><span>${word.slice(1, -1)}</span><span class="text-amber-400 font-black underline decoration-amber-400/50 underline-offset-4">${word[word.length - 1]}</span>`;
}

function renderGameUI() {
  const p = getProfile();
  const letterDisp = document.getElementById("targetLetterDisplay");
  const ownerBadge = document.getElementById("turnOwnerBadge");
  const headline = document.getElementById("turnHeadline");
  const subtext = document.getElementById("turnSubtext");

  document.getElementById("chainCountBadge").textContent = `Цепочка: ${game.chain.length}`;
  document.getElementById("statScore").textContent = game.score;
  document.getElementById("statBestScore").textContent = p.bestScore;
  document.getElementById("statStreak").textContent = game.streak;
  document.getElementById("statBestStreak").textContent = p.bestStreak;
  updateHintsUI();

  if (!game.requiredLetter) {
    letterDisp.textContent = "A-Z";
    ownerBadge.textContent = game.mode === "pvp" ? "Ход Игрока 1" : "Ваш ход";
    headline.textContent = "Напишите любое английское слово, чтобы начать!";
    subtext.innerHTML = `Например: <button type="button" class="quick-start-word underline decoration-dotted text-cyan-400 hover:text-cyan-300 font-mono">cat</button>, <button type="button" class="quick-start-word underline decoration-dotted text-cyan-400 hover:text-cyan-300 font-mono">apple</button> или <button type="button" class="quick-start-word underline decoration-dotted text-cyan-400 hover:text-cyan-300 font-mono">dragon</button>`;
    subtext.querySelectorAll(".quick-start-word").forEach(btn => {
      btn.addEventListener("click", () => {
        document.getElementById("wordInput").value = btn.textContent;
        document.getElementById("wordForm").requestSubmit();
      });
    });
  } else {
    const L = game.requiredLetter.toUpperCase();
    letterDisp.textContent = L;
    if (game.turn === "bot") {
      ownerBadge.textContent = "🤖 Бот думает...";
      headline.textContent = `Бот подбирает слово на букву «${L}»...`;
      subtext.textContent = "Секунду...";
    } else if (game.mode === "pvp") {
      ownerBadge.textContent = game.turn === "player" ? "👤 Ход Игрока 1" : "👤 Ход Игрока 2";
      headline.textContent = `Введите слово на букву «${L}»`;
      subtext.textContent = `Последнее слово: ${game.chain[game.chain.length - 1].word}`;
    } else {
      ownerBadge.textContent = "Ваш ход";
      headline.textContent = `Введите английское слово на букву «${L}»`;
      subtext.textContent = `Предыдущее слово: ${game.chain[game.chain.length - 1].word}`;
    }
  }

  const stream = document.getElementById("chainStream");
  if (game.chain.length === 0) {
    stream.innerHTML = `
      <div class="m-auto text-center py-10 px-4 max-w-sm">
        <div class="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/15 border border-indigo-400/25 flex items-center justify-center mb-3">
          <i data-lucide="sparkles" class="w-7 h-7 text-indigo-400"></i>
        </div>
        <div class="font-bold text-sm">Арена готова к игре!</div>
        <p class="text-xs text-slate-400 mt-1.5 leading-relaxed">Напишите первое слово — например, <span class="font-mono text-cyan-400">cat</span>. Бот ответит словом на <span class="font-mono text-amber-400">T</span> и цепочка пойдёт дальше!</p>
      </div>
    `;
  } else {
    stream.innerHTML = game.chain.map((item, idx) => {
      const isBot = item.owner === "bot";
      const isP2 = item.owner === "p2";
      const alignClass = isBot || isP2 ? "self-start" : "self-end";
      const bubbleStyle = isBot
        ? "bg-emerald-500/12 border-emerald-500/30"
        : isP2
          ? "bg-cyan-500/12 border-cyan-500/30"
          : "bg-indigo-500/15 border-indigo-500/35";
      const label = isBot ? "🤖 AI Бот" : isP2 ? "👤 Игрок 2" : "⚡ Вы";
      const tr = TRANSLATION_MAP.get(item.word);
      const lvlBadge = tr && CEFR_LEVELS.includes(tr.level)
        ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-black cefr-${tr.level}">${tr.level}</span>`
        : "";
      const trParts = [];
      if (tr && tr.ru) trParts.push(`🇷🇺 ${escapeHtml(tr.ru)}`);
      if (tr && tr.tj && prefs.langMode !== "ru") trParts.push(`🇹🇯 ${escapeHtml(tr.tj)}`);
      const trHtml = trParts.length ? `<div class="text-[11px] text-slate-400 mt-1">${trParts.join(" · ")}</div>` : "";
      const ptsHtml = item.points > 0 ? `<span class="text-[10px] font-mono font-bold text-emerald-400 bg-emerald-500/15 px-1.5 py-0.5 rounded">+${item.points}</span>` : "";

      return `
        <div class="${alignClass} max-w-[88%] sm:max-w-[78%] rounded-2xl border px-3.5 py-2.5 animate-pop ${bubbleStyle}">
          <div class="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
            <span class="flex items-center gap-1.5">#${idx + 1} · ${label} ${lvlBadge}</span>
            ${ptsHtml}
          </div>
          <div class="flex items-center justify-between gap-3">
            <div class="text-lg sm:text-xl font-mono font-bold tracking-wide">${formatWordHighlight(item.word)}</div>
            <button type="button" data-speak="${escapeAttr(item.word)}" class="speak-word-btn w-7 h-7 rounded-lg bg-slate-500/15 hover:bg-indigo-500/25 flex items-center justify-center text-slate-300 transition shrink-0" title="Произнести слово">
              <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
          ${trHtml}
        </div>
      `;
    }).join("");
    stream.scrollTop = stream.scrollHeight;
  }

  document.getElementById("usedWordsCount").textContent = game.usedSet.size;
  const pillsWrap = document.getElementById("usedWordsPills");
  if (game.chain.length === 0) {
    pillsWrap.innerHTML = `<span class="text-xs text-slate-500 italic">Пока нет сыгранных слов...</span>`;
  } else {
    pillsWrap.innerHTML = [...game.chain].reverse().map(c =>
      `<span class="px-2 py-0.5 rounded-md text-[11px] font-mono bg-slate-500/15 text-slate-300 border border-slate-500/15">${c.word}</span>`
    ).join("");
  }

  if (window.lucide) lucide.createIcons();
}

function updateInputMatchIndicator() {
  const val = document.getElementById("wordInput").value.trim().toLowerCase();
  const pill = document.getElementById("inputMatchPill");
  if (!val) {
    pill.textContent = game.requiredLetter ? game.requiredLetter.toUpperCase() + "..." : "EN";
    pill.className = "absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-500/15 text-slate-400";
    return;
  }
  if (!/^[a-z]+$/.test(val)) {
    pill.textContent = "Только A-Z";
    pill.className = "absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-400";
  } else if (game.requiredLetter && val[0] !== game.requiredLetter) {
    pill.textContent = `Нужно «${game.requiredLetter.toUpperCase()}»`;
    pill.className = "absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-400";
  } else if (game.usedSet.has(val)) {
    pill.textContent = "Было!";
    pill.className = "absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-400";
  } else {
    pill.textContent = "OK ✓";
    pill.className = "absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-400";
  }
}

// ==================== 6. HINTS ECONOMY & SHOP ====================
function openHintShop() {
  updateHintsUI();
  const m = document.getElementById("hintShopModal");
  m.classList.remove("hidden");
  m.classList.add("flex");
  if (window.lucide) lucide.createIcons();
}

function closeHintShop() {
  const m = document.getElementById("hintShopModal");
  m.classList.add("hidden");
  m.classList.remove("flex");
}

function giveHint() {
  if (game.isOver || game.turn === "bot") return;
  const p = getProfile();
  if (p.hintsBalance <= 0) {
    playTone("error");
    showToast("Бесплатные подсказки закончились! Откройте магазин.", "warn");
    openHintShop();
    return;
  }
  const target = game.requiredLetter || "a";
  const studyMatch = STUDY_SINGLE_WORDS.find(v => v.key[0] === target && !game.usedSet.has(v.key));
  let hintWord = studyMatch ? studyMatch.key : null;
  if (!hintWord) {
    hintWord = (WORDS_BY_LETTER[target] || []).find(w => w.length >= 3 && w.length <= 8 && !game.usedSet.has(w));
  }
  if (!hintWord) {
    showToast("Нет доступных подсказок для этой буквы.", "warn");
    return;
  }
  p.hintsBalance--;
  saveProfiles();
  updateHintsUI();

  const tr = TRANSLATION_MAP.get(hintWord);
  const trPart = tr && tr.ru ? ` (${escapeHtml(tr.ru)}${tr.tj ? ` / ${escapeHtml(tr.tj)}` : ""})` : "";
  showFeedback(`💡 Подсказка: попробуйте слово <button type="button" id="btnUseHintWord" class="font-mono font-black underline text-cyan-300 uppercase mx-1">${hintWord}</button>${trPart}`, "hint");
  const btn = document.getElementById("btnUseHintWord");
  if (btn) {
    btn.addEventListener("click", () => {
      document.getElementById("wordInput").value = hintWord;
      updateInputMatchIndicator();
      document.getElementById("wordInput").focus();
    });
  }
}

// ==================== 7. STUDY HUB (OXFORD CEFR A1-C2, EN -> RU/TJ) ====================
let studyMode = "dictionary"; // dictionary | flashcards | quiz
let activeLevelFilter = "all"; // all | A1..C2 | custom | learned
let studyVisibleCount = STUDY_PAGE_SIZE;
let fcIndex = 0;
let quizScore = 0;
let quizStreak = 0;
let currentQuizTarget = null;

function getAllStudyWords() {
  const custom = customWords.map(c => ({
    en: c.en,
    key: c.en.toLowerCase(),
    pos: "ваше",
    ru: c.ru || "(без перевода)",
    tj: c.tj || "",
    level: "custom",
    ex: "Добавлено вами в базу LEXICHAIN."
  }));
  const base = BUILTIN_STUDY_VOCAB.map(([en, pos, ru, tj, level, ex]) => ({
    en,
    key: en.toLowerCase(),
    pos: pos || "",
    ru: ru || "",
    tj: tj || "",
    level: level || "A1",
    ex: ex || ""
  }));
  return [...custom, ...base];
}

function getFilteredStudyWords() {
  const q = document.getElementById("studySearchInput").value.trim().toLowerCase();
  const all = getAllStudyWords();
  return all.filter(item => {
    if (activeLevelFilter === "learned") {
      if (!learnedWords.has(item.key)) return false;
    } else if (activeLevelFilter !== "all" && item.level !== activeLevelFilter) {
      return false;
    }
    if (q) {
      return item.key.includes(q) || item.ru.toLowerCase().includes(q) || item.tj.toLowerCase().includes(q);
    }
    return true;
  });
}

function updateStudyCountsAndProgress() {
  const total = BUILTIN_STUDY_VOCAB.length + customWords.length;
  const learnedCount = learnedWords.size;
  const pct = total ? Math.min(100, Math.round((learnedCount / total) * 100)) : 0;

  document.getElementById("studyTotalBadge").textContent = BUILTIN_STUDY_VOCAB.length.toLocaleString("ru-RU");
  document.getElementById("studyProgressText").textContent = `${learnedCount.toLocaleString("ru-RU")} / ${total.toLocaleString("ru-RU")} (${pct}%)`;
  document.getElementById("studyProgressBar").style.width = `${pct}%`;

  const setCnt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setCnt("cnt-all", total);
  CEFR_LEVELS.forEach(lvl => setCnt(`cnt-${lvl}`, CEFR_COUNTS[lvl] || 0));
  setCnt("cnt-custom", customWords.length);
  setCnt("cnt-learned", learnedCount);
}

function toggleLearned(wordKey) {
  const k = wordKey.toLowerCase();
  if (learnedWords.has(k)) learnedWords.delete(k);
  else learnedWords.add(k);
  const p = getProfile();
  p.learned = [...learnedWords];
  saveProfiles();
  updateAuthUI();
  updateStudyCountsAndProgress();
  renderStudyView();
}

function applyLangModeButtons() {
  document.querySelectorAll(".lang-mode-btn").forEach(btn => {
    const active = btn.dataset.langMode === prefs.langMode;
    btn.className = active
      ? "lang-mode-btn px-2.5 py-1.5 rounded-lg bg-indigo-500/25 text-indigo-300 transition"
      : "lang-mode-btn px-2.5 py-1.5 rounded-lg text-slate-400 hover:text-indigo-300 transition";
  });
}

function renderStudyView() {
  updateStudyCountsAndProgress();
  const list = getFilteredStudyWords();
  const grid = document.getElementById("studyCardsGrid");
  const empty = document.getElementById("studyEmptyState");
  const pagWrap = document.getElementById("studyPaginationWrap");
  const meta = document.getElementById("studyResultMeta");

  if (list.length === 0) {
    grid.innerHTML = "";
    empty.classList.remove("hidden");
    pagWrap.classList.add("hidden");
    meta.textContent = "Найдено 0 слов";
  } else {
    empty.classList.add("hidden");
    const slice = list.slice(0, studyVisibleCount);
    meta.textContent = `Показано ${slice.length.toLocaleString("ru-RU")} из ${list.length.toLocaleString("ru-RU")} слов`;

    const showRu = prefs.langMode === "both" || prefs.langMode === "ru";
    const showTj = prefs.langMode === "both" || prefs.langMode === "tj";

    grid.innerHTML = slice.map(item => {
      const isLearned = learnedWords.has(item.key);
      const lvlClass = `cefr-${item.level}`;
      const ruBlock = showRu && item.ru
        ? `<div class="text-sm font-semibold text-emerald-400 mt-1.5"><span class="text-[11px] opacity-75 mr-1">🇷🇺</span>${escapeHtml(item.ru)}</div>`
        : "";
      const tjBlock = showTj && item.tj
        ? `<div class="text-xs sm:text-sm font-medium text-cyan-300 mt-1"><span class="text-[11px] opacity-75 mr-1">🇹🇯</span>${escapeHtml(item.tj)}</div>`
        : "";
      const exBlock = item.ex
        ? `<p class="text-[11px] text-slate-400 mt-2 leading-relaxed italic">«${escapeHtml(item.ex)}»</p>`
        : "";

      return `
        <div class="glass-panel rounded-2xl p-4 flex flex-col justify-between gap-2 transition hover:border-indigo-400/45 ${isLearned ? 'border-emerald-500/40' : ''}">
          <div>
            <div class="flex items-center justify-between gap-2 mb-2">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="px-2 py-0.5 rounded-md text-[10px] font-black shrink-0 ${lvlClass}">${item.level === "custom" ? "⭐ МОЁ" : item.level}</span>
                ${item.pos ? `<span class="text-[10px] text-slate-400 font-medium truncate">${escapeHtml(item.pos)}</span>` : ""}
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <button type="button" data-speak="${escapeAttr(item.en)}" class="speak-word-btn w-7 h-7 rounded-lg bg-slate-500/15 hover:bg-cyan-500/20 text-cyan-400 flex items-center justify-center transition" title="Произнести">
                  <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>
                </button>
                <button type="button" data-learn="${escapeAttr(item.key)}" class="learn-toggle-btn px-2 h-7 rounded-lg text-[10px] font-bold flex items-center gap-1 transition ${isLearned ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/35' : 'bg-slate-500/15 text-slate-400 hover:text-emerald-400'}">
                  <i data-lucide="check" class="w-3 h-3"></i>
                  <span>${isLearned ? 'Знаю' : 'Учу'}</span>
                </button>
              </div>
            </div>
            <div class="text-lg sm:text-xl font-black font-mono tracking-tight break-words">${escapeHtml(item.en)}</div>
            ${ruBlock}
            ${tjBlock}
            ${exBlock}
          </div>
        </div>
      `;
    }).join("");

    if (list.length > studyVisibleCount) {
      pagWrap.classList.remove("hidden");
      const rem = list.length - studyVisibleCount;
      document.getElementById("btnLoadMoreWords").textContent = `Показать ещё (${Math.min(STUDY_PAGE_SIZE, rem)} из ${rem.toLocaleString("ru-RU")})`;
    } else {
      pagWrap.classList.add("hidden");
    }
  }

  renderFlashcard(list);
  if (window.lucide) lucide.createIcons();
}

function renderFlashcard(list) {
  const inner = document.getElementById("flashcardInner");
  inner.classList.remove("is-flipped");
  if (!list || list.length === 0) {
    document.getElementById("fcCounter").textContent = "0 / 0";
    document.getElementById("fcWordEn").textContent = "—";
    document.getElementById("fcWordRu").textContent = "Нет слов в фильтре";
    document.getElementById("fcWordTj").textContent = "";
    document.getElementById("fcExample").textContent = "";
    return;
  }
  if (fcIndex >= list.length) fcIndex = 0;
  if (fcIndex < 0) fcIndex = list.length - 1;
  const item = list[fcIndex];
  document.getElementById("fcCounter").textContent = `${fcIndex + 1} / ${list.length}`;
  const lvlBadge = document.getElementById("fcLevelBadge");
  lvlBadge.textContent = item.level === "custom" ? "⭐ МОЁ" : item.level;
  lvlBadge.className = `px-2.5 py-0.5 rounded-full text-[11px] font-black cefr-${item.level}`;
  document.getElementById("fcPosBadge").textContent = item.pos || "слово";
  document.getElementById("fcWordEn").textContent = item.en;
  document.getElementById("fcWordRu").textContent = item.ru || "—";
  document.getElementById("fcWordTj").textContent = item.tj || "—";
  document.getElementById("fcRuWrap").classList.toggle("hidden", prefs.langMode === "tj");
  document.getElementById("fcTjWrap").classList.toggle("hidden", prefs.langMode === "ru");
  document.getElementById("fcExample").textContent = item.ex ? `«${item.ex}»` : "";
  const isLearned = learnedWords.has(item.key);
  document.getElementById("fcLearnedBtnText").textContent = isLearned ? "Выучено ✓ (снять)" : "Отметить выученным";
}

function getQuizPool() {
  const all = BUILTIN_STUDY_VOCAB.map(([en, pos, ru, tj, level]) => ({ en, ru, tj, level }));
  if (CEFR_LEVELS.includes(activeLevelFilter)) {
    const filtered = all.filter(w => w.level === activeLevelFilter);
    if (filtered.length >= 4) return filtered;
  }
  return all;
}

function nextQuizQuestion() {
  const pool = getQuizPool();
  if (pool.length < 4) return;
  const lbl = document.getElementById("quizLevelLabel");
  if (lbl) lbl.textContent = CEFR_LEVELS.includes(activeLevelFilter) ? `Квиз: Уровень ${activeLevelFilter}` : "Квиз: Все уровни (A1–C2)";

  const useTj = prefs.langMode === "tj";
  const target = pool[Math.floor(Math.random() * pool.length)];
  const getAns = (item) => useTj ? (item.tj || item.ru) : (item.ru || item.tj);
  currentQuizTarget = { ...target, answerText: getAns(target) };

  const distractors = [];
  let guard = 0;
  while (distractors.length < 3 && guard < 200) {
    guard++;
    const cand = pool[Math.floor(Math.random() * pool.length)];
    const candAns = getAns(cand);
    if (cand.en !== target.en && candAns !== currentQuizTarget.answerText && !distractors.some(d => d.ans === candAns)) {
      distractors.push({ en: cand.en, ans: candAns });
    }
  }
  const options = [{ en: target.en, ans: currentQuizTarget.answerText }, ...distractors].sort(() => Math.random() - 0.5);
  document.getElementById("quizPromptWord").textContent = target.en;
  document.getElementById("quizFeedback").textContent = "";
  document.getElementById("quizOptions").innerHTML = options.map(opt => `
    <button type="button" data-ans="${escapeAttr(opt.en)}" class="quiz-opt-btn p-3.5 rounded-xl glass-panel hover:border-indigo-400/60 text-xs sm:text-sm font-bold transition text-center">
      ${escapeHtml(opt.ans)}
    </button>
  `).join("");
}

// ==================== 8. DATABASE MANAGER ====================
function updateDbCounts() {
  const total = BASE_DICT_SET.size + customWords.length;
  document.getElementById("headerDbCount").textContent = total.toLocaleString("ru-RU");
  document.getElementById("dbBuiltInCount").textContent = BASE_DICT_SET.size.toLocaleString("ru-RU");
  document.getElementById("dbStudyCount").textContent = BUILTIN_STUDY_VOCAB.length.toLocaleString("ru-RU");
  document.getElementById("dbCustomCount").textContent = customWords.length;
}

function renderCustomWordsList() {
  const wrap = document.getElementById("customWordsList");
  if (customWords.length === 0) {
    wrap.innerHTML = `
      <div class="text-center py-10 text-xs text-slate-400">
        <p class="font-semibold text-sm text-slate-300">Вы пока не добавляли свои слова</p>
        <p class="mt-1">Добавьте слово слева или прямо во время игры, если программа его не узнает.</p>
      </div>
    `;
    return;
  }
  wrap.innerHTML = customWords.map(item => `
    <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/10 dark:bg-slate-950/60 border border-slate-500/15">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-mono font-bold text-sm text-indigo-400">${escapeHtml(item.en)}</span>
          ${item.ru ? `<span class="text-xs text-emerald-400">🇷🇺 ${escapeHtml(item.ru)}</span>` : ""}
          ${item.tj ? `<span class="text-xs text-cyan-300">🇹🇯 ${escapeHtml(item.tj)}</span>` : ""}
          ${!item.ru && !item.tj ? `<span class="text-[11px] text-slate-500">(без перевода)</span>` : ""}
        </div>
        <div class="text-[10px] text-slate-500 mt-0.5">Добавлено: ${escapeHtml(item.addedAt || "сегодня")}</div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" data-speak="${escapeAttr(item.en)}" class="speak-word-btn w-8 h-8 rounded-lg bg-slate-500/15 hover:bg-cyan-500/20 text-cyan-400 flex items-center justify-center transition">
          <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>
        </button>
        <button type="button" data-del-custom="${escapeAttr(item.en)}" class="del-custom-btn w-8 h-8 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-400 flex items-center justify-center transition" title="Удалить">
          <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
        </button>
      </div>
    </div>
  `).join("");
  if (window.lucide) lucide.createIcons();
}

// ==================== 9. GOOGLE SIGN-IN (GSI HOOK) ====================
function parseJwtPayload(token) {
  try {
    const base64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(decodeURIComponent(escape(atob(base64))));
  } catch (e) {
    return null;
  }
}

function handleGoogleCredentialResponse(response) {
  const payload = parseJwtPayload(response.credential);
  if (!payload || !payload.sub) {
    showToast("Не удалось прочитать ответ Google.", "error");
    return;
  }
  const uid = "google_" + payload.sub;
  if (!profilesMap[uid]) {
    profilesMap[uid] = makeDefaultProfile(uid, payload.name || payload.email, payload.email || "", "google", payload.picture || "");
  } else {
    profilesMap[uid].name = payload.name || profilesMap[uid].name;
    profilesMap[uid].email = payload.email || profilesMap[uid].email;
  }
  switchProfile(uid);
  closeAuthModal();
  showToast(`Добро пожаловать, ${profilesMap[uid].name}!`, "success");
}

function initGoogleSignIn() {
  if (!GOOGLE_CLIENT_ID) {
    showToast("Укажите GOOGLE_CLIENT_ID в app.js для live входа Google, либо создайте локальный профиль ниже.", "info");
    const inp = document.getElementById("localProfileInput");
    if (inp) inp.focus();
    return;
  }
  if (!window.google || !window.google.accounts || !window.google.accounts.id) {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.defer = true;
    s.onload = () => {
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleGoogleCredentialResponse
      });
      window.google.accounts.id.renderButton(
        document.getElementById("gsiButtonContainer"),
        { theme: "outline", size: "large", width: 280, text: "signin_with" }
      );
      window.google.accounts.id.prompt();
    };
    document.head.appendChild(s);
  } else {
    window.google.accounts.id.prompt();
  }
}

function openAuthModal() {
  updateAuthUI();
  const m = document.getElementById("authModal");
  m.classList.remove("hidden");
  m.classList.add("flex");
  if (window.lucide) lucide.createIcons();
}

function closeAuthModal() {
  const m = document.getElementById("authModal");
  m.classList.add("hidden");
  m.classList.remove("flex");
}

// ==================== 10. EVENT LISTENERS & INIT ====================
function applyPrefsUI() {
  document.documentElement.classList.toggle("dark", prefs.theme === "dark");
  const soundBtn = document.getElementById("btnSoundToggle");
  if (soundBtn) {
    soundBtn.innerHTML = `<i data-lucide="${prefs.sound ? 'volume-2' : 'volume-x'}" class="w-4 h-4"></i>`;
    soundBtn.classList.toggle("text-indigo-400", prefs.sound);
  }
  const speakBtn = document.getElementById("btnAutoSpeak");
  if (speakBtn) {
    speakBtn.classList.toggle("text-cyan-400", prefs.autoSpeak);
    speakBtn.classList.toggle("border-cyan-400/50", prefs.autoSpeak);
  }
  const themeBtn = document.getElementById("btnThemeToggle");
  if (themeBtn) {
    themeBtn.innerHTML = `<i data-lucide="${prefs.theme === 'dark' ? 'sun' : 'moon'}" class="w-4 h-4"></i>`;
  }
  applyLangModeButtons();
  if (window.lucide) lucide.createIcons();
}

window.addEventListener("DOMContentLoaded", () => {
  loadActiveProfileData();
  applyPrefsUI();
  updateDbCounts();
  renderCustomWordsList();
  renderStudyView();
  nextQuizQuestion();
  resetGame("bot-easy");

  // Top nav tab switching
  document.querySelectorAll(".nav-tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      document.querySelectorAll(".tab-view").forEach(sec => sec.classList.add("hidden"));
      document.getElementById(`view-${target}`).classList.remove("hidden");
      document.querySelectorAll(".nav-tab-btn").forEach(b => {
        const active = b.dataset.tab === target;
        b.className = active
          ? "nav-tab-btn px-2.5 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all nav-pill-active"
          : "nav-tab-btn px-2.5 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all text-slate-500 dark:text-slate-300 hover:text-indigo-400";
      });
      if (target === "study") renderStudyView();
      if (target === "database") renderCustomWordsList();
    });
  });

  // Header utility toggles
  document.getElementById("btnSoundToggle").addEventListener("click", () => {
    prefs.sound = !prefs.sound;
    safeWriteJSON(STORAGE_KEYS.prefs, prefs);
    applyPrefsUI();
    showToast(prefs.sound ? "Звуки включены" : "Звуки выключены");
  });
  document.getElementById("btnAutoSpeak").addEventListener("click", () => {
    prefs.autoSpeak = !prefs.autoSpeak;
    safeWriteJSON(STORAGE_KEYS.prefs, prefs);
    applyPrefsUI();
    showToast(prefs.autoSpeak ? "Авто-озвучка слов бота включена" : "Авто-озвучка выключена");
  });
  document.getElementById("btnThemeToggle").addEventListener("click", () => {
    prefs.theme = prefs.theme === "dark" ? "light" : "dark";
    safeWriteJSON(STORAGE_KEYS.prefs, prefs);
    applyPrefsUI();
  });

  // Hint Shop triggers
  document.getElementById("btnHeaderHints").addEventListener("click", openHintShop);
  document.getElementById("btnOpenHintShopCard").addEventListener("click", openHintShop);
  document.getElementById("btnCloseHintShop").addEventListener("click", closeHintShop);
  document.getElementById("hintShopModal").addEventListener("click", (e) => {
    if (e.target.id === "hintShopModal") closeHintShop();
  });
  function djb2Hex6(text) {
    let h = 5381;
    for (let i = 0; i < text.length; i++) {
      h = ((Math.imul(h, 33)) ^ text.charCodeAt(i)) >>> 0;
    }
    return h.toString(16).toUpperCase().padStart(8, "0").slice(-6);
  }

  function verifyHintCode(rawCode) {
    const clean = rawCode.trim().toUpperCase();
    const m = clean.match(/^LXP-(\d{1,3})-([0-9A-F]{4})-([0-9A-F]{6})$/);
    if (!m) return { ok: false, reason: "Неверный формат кода. Пример: LXP-15-A3F9-1C2D3E" };
    const hints = Number(m[1]);
    const nonce = m[2];
    const sig = m[3];
    if (![5, 15, 50].includes(hints)) return { ok: false, reason: "Недопустимый пакет подсказок в коде." };
    const expected = djb2Hex6(`${hints}:${nonce}:${CODE_SECRET}`);
    if (sig !== expected) return { ok: false, reason: "Код недействителен или введён с ошибкой." };
    return { ok: true, code: clean, hints };
  }

  document.querySelectorAll(".tg-pack-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const pack = btn.dataset.tgPack;
      const name = btn.dataset.packName || "Пакет";
      if (TG_BOT_USERNAME && TG_BOT_USERNAME.trim()) {
        const cleanBot = TG_BOT_USERNAME.trim().replace(/^@/, "");
        const url = `https://t.me/${encodeURIComponent(cleanBot)}?start=${encodeURIComponent(pack)}`;
        window.open(url, "_blank", "noopener,noreferrer");
        showToast(`Открываю Telegram-бота для оплаты «${name}»...`, "info");
      } else {
        showToast("Оплата через Telegram скоро будет подключена!", "info");
      }
    });
  });

  document.getElementById("redeemCodeForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const inp = document.getElementById("redeemCodeInput");
    const fb = document.getElementById("redeemFeedback");
    const res = verifyHintCode(inp.value);
    if (!res.ok) {
      playTone("error");
      fb.innerHTML = `<span class="text-rose-400">✗ ${escapeHtml(res.reason)}</span>`;
      return;
    }
    const p = getProfile();
    if (p.redeemedCodes.includes(res.code)) {
      playTone("error");
      fb.innerHTML = `<span class="text-amber-400">Этот код уже был активирован ранее.</span>`;
      return;
    }
    p.redeemedCodes.push(res.code);
    p.hintsBalance += res.hints;
    saveProfiles();
    updateHintsUI();
    updateAuthUI();
    playTone("coin");
    inp.value = "";
    fb.innerHTML = `<span class="text-emerald-400">✓ Код принят! Начислено +${res.hints} подсказок. Баланс: ${p.hintsBalance}.</span>`;
    showToast(`Начислено +${res.hints} подсказок! Баланс: ${p.hintsBalance}.`, "success");
    if (typeof confetti === "function") confetti({ particleCount: 45, spread: 55, origin: { y: 0.65 } });
  });

  // Auth Modal triggers
  document.getElementById("btnOpenAuth").addEventListener("click", openAuthModal);
  document.getElementById("btnCloseAuth").addEventListener("click", closeAuthModal);
  document.getElementById("authModal").addEventListener("click", (e) => {
    if (e.target.id === "authModal") closeAuthModal();
  });
  document.getElementById("btnGoogleSignIn").addEventListener("click", initGoogleSignIn);
  document.getElementById("btnLogout").addEventListener("click", () => switchProfile("guest"));
  document.getElementById("localAuthForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = document.getElementById("localProfileInput").value.trim();
    if (!raw) return;
    const id = "local_" + raw.toLowerCase().replace(/[^a-z0-9а-яё_-]/gi, "_").slice(0, 24);
    if (!profilesMap[id]) {
      profilesMap[id] = makeDefaultProfile(id, raw, raw.includes("@") ? raw : "", "local", "");
    }
    document.getElementById("localProfileInput").value = "";
    switchProfile(id);
    closeAuthModal();
  });

  // Game controls
  document.querySelectorAll(".mode-btn").forEach(btn => {
    btn.addEventListener("click", () => resetGame(btn.dataset.mode));
  });
  document.getElementById("btnNewGame").addEventListener("click", () => resetGame(game.mode));
  document.getElementById("btnPlayAgain").addEventListener("click", () => resetGame(game.mode));
  document.getElementById("btnHint").addEventListener("click", giveHint);
  document.getElementById("wordForm").addEventListener("submit", handleWordSubmit);
  document.getElementById("wordInput").addEventListener("input", updateInputMatchIndicator);

  // Modal Add Word during gameplay
  document.getElementById("btnCloseModal").addEventListener("click", closeAddWordModal);
  document.getElementById("btnCancelModal").addEventListener("click", closeAddWordModal);
  document.getElementById("modalAddForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const en = document.getElementById("modalWordEn").value;
    const ru = document.getElementById("modalWordRu").value;
    const tj = document.getElementById("modalWordTj").value;
    const res = addWordToCustomDB(en, ru, tj);
    if (!res.ok) {
      showToast(res.reason, "error");
      return;
    }
    closeAddWordModal();
    showToast(`Слово «${en}» добавлено в базу данных!`, "success");
    document.getElementById("wordInput").value = "";
    updateInputMatchIndicator();
    const owner = game.mode === "pvp" ? game.turn : "player";
    commitWord(en, owner);
  });

  // Study sub-mode switcher
  document.querySelectorAll(".study-mode-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      studyMode = btn.dataset.studyMode;
      document.querySelectorAll(".study-panel").forEach(p => p.classList.add("hidden"));
      document.getElementById(`study-panel-${studyMode}`).classList.remove("hidden");
      document.querySelectorAll(".study-mode-btn").forEach(b => {
        const active = b.dataset.studyMode === studyMode;
        b.className = active
          ? "study-mode-btn px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-bold nav-pill-active transition flex items-center gap-1.5"
          : "study-mode-btn px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-bold text-slate-400 hover:text-indigo-400 transition flex items-center gap-1.5";
      });
      document.getElementById("studySearchWrap").classList.toggle("hidden", studyMode === "quiz");
      if (studyMode === "flashcards") renderFlashcard(getFilteredStudyWords());
      if (studyMode === "quiz") nextQuizQuestion();
    });
  });

  // Language mode buttons (RU+TJ / RU / TJ)
  document.querySelectorAll(".lang-mode-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      prefs.langMode = btn.dataset.langMode;
      safeWriteJSON(STORAGE_KEYS.prefs, prefs);
      applyLangModeButtons();
      renderStudyView();
      renderGameUI();
      if (studyMode === "quiz") nextQuizQuestion();
    });
  });

  // CEFR Level Filter Pills
  document.querySelectorAll(".cefr-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      activeLevelFilter = btn.dataset.level;
      studyVisibleCount = STUDY_PAGE_SIZE;
      fcIndex = 0;
      document.querySelectorAll(".cefr-pill").forEach(b => {
        const active = b.dataset.level === activeLevelFilter;
        if (active) {
          b.className = "cefr-pill px-3 py-1.5 rounded-xl text-xs font-bold transition bg-indigo-600 text-white shadow";
        } else {
          const colorMap = {
            all: "text-slate-300",
            A1: "text-emerald-400 hover:border-emerald-400/50",
            A2: "text-teal-400 hover:border-teal-400/50",
            B1: "text-sky-400 hover:border-sky-400/50",
            B2: "text-indigo-400 hover:border-indigo-400/50",
            C1: "text-purple-400 hover:border-purple-400/50",
            C2: "text-rose-400 hover:border-rose-400/50",
            custom: "text-amber-400 hover:border-amber-400/50",
            learned: "text-emerald-300 hover:border-emerald-400/50"
          };
          b.className = `cefr-pill px-3 py-1.5 rounded-xl text-xs font-bold transition glass-panel ${colorMap[b.dataset.level] || "text-slate-300"}`;
        }
      });
      renderStudyView();
      if (studyMode === "quiz") nextQuizQuestion();
    });
  });

  document.getElementById("studySearchInput").addEventListener("input", () => {
    studyVisibleCount = STUDY_PAGE_SIZE;
    fcIndex = 0;
    renderStudyView();
  });

  document.getElementById("btnLoadMoreWords").addEventListener("click", () => {
    studyVisibleCount += STUDY_PAGE_SIZE;
    renderStudyView();
  });

  // Flashcard interactions
  document.getElementById("flashcardBox").addEventListener("click", (e) => {
    if (e.target.closest("#btnFcSpeak")) return;
    document.getElementById("flashcardInner").classList.toggle("is-flipped");
  });
  document.getElementById("btnFcSpeak").addEventListener("click", (e) => {
    e.stopPropagation();
    const w = document.getElementById("fcWordEn").textContent;
    if (w && w !== "—") speakWord(w, e.currentTarget);
  });
  document.getElementById("btnFcPrev").addEventListener("click", () => {
    fcIndex--;
    renderFlashcard(getFilteredStudyWords());
  });
  document.getElementById("btnFcNext").addEventListener("click", () => {
    fcIndex++;
    renderFlashcard(getFilteredStudyWords());
  });
  document.getElementById("btnFcRandom").addEventListener("click", () => {
    const list = getFilteredStudyWords();
    if (list.length > 0) {
      fcIndex = Math.floor(Math.random() * list.length);
      renderFlashcard(list);
    }
  });
  document.getElementById("btnFcToggleLearned").addEventListener("click", () => {
    const list = getFilteredStudyWords();
    if (list[fcIndex]) toggleLearned(list[fcIndex].key);
  });

  // Quiz interactions
  document.getElementById("btnQuizSpeak").addEventListener("click", (e) => {
    if (currentQuizTarget) speakWord(currentQuizTarget.en, e.currentTarget);
  });
  document.getElementById("quizOptions").addEventListener("click", (e) => {
    const btn = e.target.closest(".quiz-opt-btn");
    if (!btn || !currentQuizTarget) return;
    const chosen = btn.dataset.ans;
    const fb = document.getElementById("quizFeedback");
    if (chosen === currentQuizTarget.en) {
      quizScore += 10;
      quizStreak += 1;
      playTone("success");
      btn.classList.add("border-emerald-400", "bg-emerald-500/20", "text-emerald-300");
      fb.innerHTML = `<span class="text-emerald-400">✓ Верно! ${escapeHtml(currentQuizTarget.en)} — ${escapeHtml(currentQuizTarget.answerText)}</span>`;
    } else {
      quizStreak = 0;
      playTone("error");
      btn.classList.add("border-rose-400", "bg-rose-500/20", "text-rose-300");
      fb.innerHTML = `<span class="text-rose-400">✗ Неверно. Правильно: ${escapeHtml(currentQuizTarget.answerText)}</span>`;
    }
    document.getElementById("quizScore").textContent = quizScore;
    document.getElementById("quizStreak").textContent = quizStreak;
    document.querySelectorAll(".quiz-opt-btn").forEach(b => b.disabled = true);
    setTimeout(nextQuizQuestion, 900);
  });

  // Database Checker & Manual Add
  function runDbCheck() {
    const raw = document.getElementById("dbCheckInput").value.trim().toLowerCase();
    const out = document.getElementById("dbCheckResult");
    if (!raw) { out.innerHTML = ""; return; }
    if (!/^[a-z]+$/.test(raw)) {
      out.innerHTML = `<span class="text-rose-400 font-semibold">Введите только английские буквы A–Z.</span>`;
      return;
    }
    if (isKnownWord(raw)) {
      const tr = TRANSLATION_MAP.get(raw);
      const source = CUSTOM_DICT_SET.has(raw) ? "вашей пользовательской базе" : "основной базе (62 000+ слов)";
      const trText = tr ? ` (${tr.level}: ${escapeHtml(tr.ru)}${tr.tj ? ` / ${escapeHtml(tr.tj)}` : ""})` : "";
      out.innerHTML = `<span class="text-emerald-400 font-semibold">✓ Слово «${escapeHtml(raw)}» найдено в ${source}!</span>${trText}`;
    } else {
      out.innerHTML = `<span class="text-amber-400 font-semibold">✗ Слово «${escapeHtml(raw)}» отсутствует в базе. Добавьте его ниже!</span>`;
      document.getElementById("dbNewEn").value = raw;
    }
  }
  document.getElementById("btnDbCheck").addEventListener("click", runDbCheck);
  document.getElementById("dbCheckInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); runDbCheck(); }
  });

  document.getElementById("dbAddForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const enEl = document.getElementById("dbNewEn");
    const ruEl = document.getElementById("dbNewRu");
    const tjEl = document.getElementById("dbNewTj");
    const res = addWordToCustomDB(enEl.value, ruEl.value, tjEl.value);
    if (!res.ok) {
      showToast(res.reason, "error");
      return;
    }
    showToast(`Слово «${enEl.value.trim().toLowerCase()}» сохранено в базу!`, "success");
    enEl.value = "";
    ruEl.value = "";
    tjEl.value = "";
  });

  // Export & Import JSON
  document.getElementById("btnExportDb").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(customWords, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "lexichain_custom_words.json";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Файл lexichain_custom_words.json скачан!", "success");
  });

  document.getElementById("inputImportDb").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!Array.isArray(parsed)) throw new Error("Неверный формат");
        let added = 0;
        parsed.forEach(item => {
          if (item && typeof item.en === "string" && /^[a-z]{2,24}$/i.test(item.en.trim())) {
            addWordToCustomDB(item.en, item.ru || "", item.tj || "");
            added++;
          }
        });
        showToast(`Импортировано слов: ${added}`, "success");
      } catch (err) {
        showToast("Ошибка чтения JSON файла.", "error");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  // Delegated clicks
  document.body.addEventListener("click", (e) => {
    const speakBtn = e.target.closest(".speak-word-btn");
    if (speakBtn && speakBtn.dataset.speak) {
      speakWord(speakBtn.dataset.speak, speakBtn);
      return;
    }
    const learnBtn = e.target.closest(".learn-toggle-btn");
    if (learnBtn && learnBtn.dataset.learn) {
      toggleLearned(learnBtn.dataset.learn);
      return;
    }
    const switchBtn = e.target.closest(".switch-user-btn");
    if (switchBtn && switchBtn.dataset.switchUser) {
      switchProfile(switchBtn.dataset.switchUser);
      return;
    }
    const delBtn = e.target.closest(".del-custom-btn");
    if (delBtn && delBtn.dataset.delCustom) {
      const target = delBtn.dataset.delCustom;
      const p = getProfile();
      p.customWords = p.customWords.filter(c => c.en !== target);
      saveProfiles();
      customWords = p.customWords;
      syncCustomIndex();
      updateDbCounts();
      renderCustomWordsList();
      renderStudyView();
      showToast(`Слово «${target}» удалено из пользовательской базы.`);
    }
  });
});

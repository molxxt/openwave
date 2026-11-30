// ============================================================
//  OpenWave — renderer (the UI logic, plain JS)
//  Talks to yt-dlp through window.api (exposed by preload.js),
//  plays audio from the local proxy in the main process.
// ============================================================

// ---------- DOM shortcuts ----------
const $ = (id) => document.getElementById(id);

const searchForm = $('search-form');
const searchInput = $('search-input');
const searchHistoryBox = $('search-history');
const resultsTitle = $('results-title');
const resultsList = $('results-list');
const resultsSongsHead = $('results-songs-head');
const resultsSongsCount = $('results-songs-count');
const resultsMore = $('results-more');
const resultsMoreBtn = $('results-more-btn');
const artistResults = $('artist-results');
const artistList = $('artist-list');
const artistTitleEl = $('artist-title');
const artistKicker = $('artist-kicker');
const artistSub = $('artist-sub');
const artistAvatar = $('artist-avatar');
const artistNote = $('artist-note');
const artistBack = $('artist-back');
const artistPlayAll = $('artist-playall');
const artistShuffleBtn = $('artist-shuffle');
const statusEl = $('status');
const statusText = $('status-text');
const statusAction = $('status-action');
const tileRecsPills = $('tile-recs-pills');
const tileLikedSub = $('tile-liked-sub');
const tileLikedPills = $('tile-liked-pills');
const tilePlSub = $('tile-pl-sub');
const tilePlPills = $('tile-pl-pills');
const foryouList = $('foryou-list');
const likedList = $('liked-list');
const likedCount = $('liked-count');
const historyList = $('history-list');
const historyCount = $('history-count');
const historyPlayAll = $('history-playall');
const historyBack = $('history-back');
const recentSeeAll = $('recent-see-all');
const playlistsGrid = $('playlists-grid');
const plOverviewCount = $('pl-overview-count');
const plNewBtn = $('pl-new-btn');
const plNewForm = $('pl-new-form');
const plNewName = $('pl-new-name');
const plNewCancel = $('pl-new-cancel');
const queueList = $('queue-list');
const queueCount = $('queue-count');
const clearQueueBtn = $('clear-queue');
const queueSaveBtn = $('queue-save-btn');
const queueSaveForm = $('queue-save-form');
const queueSaveName = $('queue-save-name');
const queueSaveCancel = $('queue-save-cancel');
const plTitle = $('pl-title');
const plCount = $('pl-count');
const playlistViewList = $('playlist-view-list');
const plEditBtn = $('pl-edit-btn');
const plEditOverlay = $('pl-edit-overlay');
const plEditName = $('pl-edit-name');
const plEditCoverImg = $('pl-edit-cover-img');
const plEditCoverPh = $('pl-edit-cover-ph');
const plEditCoverBtn = $('pl-edit-cover-btn');
const plEditCoverRemove = $('pl-edit-cover-remove');
const plEditFile = $('pl-edit-file');
const plEditSave = $('pl-edit-save');
const plEditCancel = $('pl-edit-cancel');
const npThumb = $('np-thumb');
const npTitle = $('np-title');
const npChannel = $('np-channel');
const btnLike = $('btn-like');
const btnShuffle = $('btn-shuffle');
const btnRepeat = $('btn-repeat');
const btnMute = $('btn-mute');
const btnSleep = $('btn-sleep');
const btnUpNext = $('btn-upnext');
const btnPrev = $('btn-prev');
const btnPlay = $('btn-play');
const btnNext = $('btn-next');
const seek = $('seek');
const timeCurrent = $('time-current');
const timeTotal = $('time-total');
const volume = $('volume');
const ctxmenu = $('ctxmenu');
const railIndicator = $('rail-indicator');
const railTip = $('rail-tip');
const railPlCount = $('rail-pl-count');
const railPlAdd = $('rail-pl-add');

// mini player
const btnMini = $('btn-mini');
const miniPlayer = $('mini-player');
const miniThumb = $('mini-thumb');
const miniTitle = $('mini-title');
const miniChannel = $('mini-channel');
const npxChannel = $('npx-channel');
const miniCurrent = $('mini-current');
const miniTotal = $('mini-total');
const miniSeek = $('mini-seek');
const miniPlay = $('mini-play');
const miniPrev = $('mini-prev');
const miniNext = $('mini-next');
const miniLike = $('mini-like');
const miniExpand = $('mini-expand');

// local library
const localCount = $('local-count');
const localFoldersEl = $('local-folders');
const localList = $('local-list');
const localAdd = $('local-add');
const localRescan = $('local-rescan');
const localPlayall = $('local-playall');

// settings extras
const crossfadeSeg = $('crossfade-seg');
const ytdlpStatus = $('ytdlp-status');
const ytdlpProgress = $('ytdlp-progress');
const ytdlpUpdateBtn = $('btn-ytdlp-update');

const LIKED = 'Liked Songs';

// ---------- state ----------
let queue = [];            // [{id, title, channel, duration, thumb, url}]
let current = -1;
let isSeeking = false;
let pendingSeek = null; // position to jump to once audio metadata loads
let lastResumeSave = 0;
let playlists = [];        // [{name, tracks: [...]}]  (Liked Songs is virtual)
let likedSongs = [];       // full track objects, most recent first
let recentlyPlayed = [];   // full track objects, most recent first
let searchResults = [];    // last search result list
let localFolders = [];     // user-picked music folders
let localTracks = [];      // scanned local files
let localScanning = false;
let view = { type: 'home', name: null };
let artistState = {
  name: '', source: 'youtube', url: null, avatar: null,
  tracks: [], known: [], loading: false, error: '', note: '',
  returnView: 'home',
};
let artistSeq = 0;
let artistResultsExpanded = false;

// two audio decks let us prepare the next track invisibly and swap/crossfade
// between them without re-resolving a stream at the exact moment a song ends
const deckA = new Audio();
const deckB = new Audio();
for (const deck of [deckA, deckB]) {
  deck.crossOrigin = 'anonymous'; // lets the Web Audio analyser tap the proxy stream
  deck.preload = 'auto';
}
let audio = deckA;
let masterVolume = Math.min(1, Math.max(0, (Number(localStorage.getItem('openwave:volume')) || 80) / 100));

// bind once to both decks, but only let the active deck drive the UI
function onAudio(type, fn) {
  for (const deck of [deckA, deckB]) {
    deck.addEventListener(type, (...args) => {
      if (deck === audio) fn(...args);
    });
  }
}

// ---------- monochrome SVG icons ----------
const ICONS = {
  play: '<path d="M8.2 5.6v12.8c0 .9 1 1.45 1.77.97l10.13-6.4a1.15 1.15 0 0 0 0-1.94L9.97 4.63C9.2 4.15 8.2 4.7 8.2 5.6z"/>',
  pause: '<rect x="6.2" y="4.8" width="4" height="14.4" rx="1.7"/><rect x="13.8" y="4.8" width="4" height="14.4" rx="1.7"/>',
  heart: '<path d="M12 21.1l-1.6-1.44C5.2 14.9 2 12 2 8.5 2 5.4 4.4 3 7.5 3c1.9 0 3.6 1 4.5 2.5C12.9 4 14.6 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.5-3.2 6.4-8.4 11.16L12 21.1z"/>',
  heartO: '<path fill="none" stroke="currentColor" stroke-width="2" d="M12 19.6l-1.15-1.04C6.1 14.2 3.4 11.7 3.4 8.7c0-2.4 1.9-4.3 4.3-4.3 1.6 0 3.1.85 3.9 2.2l.4.7.4-.7c.8-1.35 2.3-2.2 3.9-2.2 2.4 0 4.3 1.9 4.3 4.3 0 3-2.7 5.5-7.45 9.86L12 19.6z"/>',
  x: '<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  minus: '<path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M5.5 12h13"/>',
  plus: '<path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M12 5.5v13M5.5 12h13"/>',
  note: '<path d="M9.5 18.7a3 3 0 1 1-2-2.83V5.5c0-.5.37-.93.86-1L17.6 3a1 1 0 0 1 1.14.99v10.3a2.9 2.9 0 1 1-2-2.6V8.3l-7.24 1.77v8.63z"/>',
  clock: '<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 7.2v5l3.4 2"/><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="2"/>',
  repeat: '<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M17 2l4 4-4 4"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 11v-1a4 4 0 0 1 4-4h14"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M7 22l-4-4 4-4"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  volume: '<path d="M4 9.8v4.4c0 .55.45 1 1 1h2.6l3.8 3.3c.65.56 1.6.1 1.6-.75V6.25c0-.85-.95-1.31-1.6-.75L7.6 8.8H5c-.55 0-1 .45-1 1z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M15.8 9.2a4 4 0 0 1 0 5.6M18.2 7a7 7 0 0 1 0 10"/>',
  mute: '<path d="M4 9.8v4.4c0 .55.45 1 1 1h2.6l3.8 3.3c.65.56 1.6.1 1.6-.75V6.25c0-.85-.95-1.31-1.6-.75L7.6 8.8H5c-.55 0-1 .45-1 1z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M16 9.5l5 5M21 9.5l-5 5"/>',
  queue: '<rect x="3.5" y="5.4" width="13.5" height="2.5" rx="1.25"/><rect x="3.5" y="10.75" width="13.5" height="2.5" rx="1.25"/><rect x="3.5" y="16.1" width="9" height="2.5" rx="1.25"/><path d="M18.6 12.4v6.7c0 .77.85 1.24 1.5.83l4.5-2.85a.98.98 0 0 0 0-1.66l-4.5-2.85c-.65-.41-1.5.06-1.5.83z"/>',
  playlist: '<rect x="3.5" y="5.4" width="13.5" height="2.5" rx="1.25"/><rect x="3.5" y="10.75" width="13.5" height="2.5" rx="1.25"/><rect x="3.5" y="16.1" width="9" height="2.5" rx="1.25"/><path d="M18.6 12.4v6.7c0 .77.85 1.24 1.5.83l4.5-2.85a.98.98 0 0 0 0-1.66l-4.5-2.85c-.65-.41-1.5.06-1.5.83z"/>',
  youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10.2 9.2v5.6l4.9-2.8z"/>',
  soundcloud: '<path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="M7.2 17.2h10a3.1 3.1 0 0 0 .1-6.2 4.5 4.5 0 0 0-8.5-1.2 3.7 3.7 0 0 0-1.6 7.4z"/><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" d="M6.2 15.2v3.4M3.9 14.1v4.5"/>',
  chevronLeft: '<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M15 6l-6 6 6 6"/>',
  chevronRight: '<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/>',
};
function icon(name) {
  return `<svg class="ic" viewBox="0 0 24 24">${ICONS[name]}</svg>`;
}

// ---------- persistence ----------
function saveState() {
  localStorage.setItem('openwave:state', JSON.stringify({ queue, current }));
  updateRailBadges();
}
function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem('openwave:state'));
    if (saved && Array.isArray(saved.queue)) {
      queue = saved.queue;
      current = saved.current ?? -1;
    }
  } catch { /* corrupted state — start fresh */ }
}
function savePlaylists() {
  localStorage.setItem('openwave:playlists', JSON.stringify(playlists));
  renderRailPlaylists();
}
function loadPlaylists() {
  try {
    const saved = JSON.parse(localStorage.getItem('openwave:playlists'));
    if (Array.isArray(saved)) playlists = saved.filter(p => p.name !== LIKED);
  } catch { playlists = []; }
}
function saveLiked() {
  localStorage.setItem('openwave:liked', JSON.stringify(likedSongs));
  updateRailBadges();
}
function loadLiked() {
  try {
    const saved = JSON.parse(localStorage.getItem('openwave:liked'));
    if (Array.isArray(saved)) likedSongs = saved;
  } catch { likedSongs = []; }
}
function saveRecent() {
  localStorage.setItem('openwave:recent', JSON.stringify(recentlyPlayed));
}
function loadRecent() {
  try {
    const saved = JSON.parse(localStorage.getItem('openwave:recent'));
    if (Array.isArray(saved)) recentlyPlayed = saved;
  } catch { recentlyPlayed = []; }
}
function saveLocal() {
  localStorage.setItem('openwave:localfolders', JSON.stringify(localFolders));
  localStorage.setItem('openwave:localtracks', JSON.stringify(localTracks));
}
function loadLocal() {
  try {
    const folders = JSON.parse(localStorage.getItem('openwave:localfolders'));
    if (Array.isArray(folders)) localFolders = folders.filter((f) => typeof f === 'string');
  } catch { localFolders = []; }
  try {
    const tracks = JSON.parse(localStorage.getItem('openwave:localtracks'));
    if (Array.isArray(tracks)) localTracks = tracks.filter((t) => t && t.source === 'local' && t.url);
  } catch { localTracks = []; }
}

// ---------- settings ----------
const ACCENT_PRESETS = ['#a5a6f6', '#8fd3f6', '#8fe3b0', '#f6a5c0', '#f6c46b', '#f68c6b'];
// ---------- search ----------
const SETTINGS_DEFAULTS = { accent: '#a5a6f6', autoplayNext: true, theme: 'dark', roundness: 'default', scale: 1, crossfade: 0, ambient: true, discord: false, discordClientId: '' };
let settings = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem('openwave:settings'));
    return { ...SETTINGS_DEFAULTS, ...(saved && typeof saved === 'object' ? saved : {}) };
  } catch { return { ...SETTINGS_DEFAULTS }; }
})();

function saveSettings() {
  localStorage.setItem('openwave:settings', JSON.stringify(settings));
}

function hexToRgb(hex) {
  const m = String(hex).replace('#', '').match(/^([0-9a-f]{6})$/i);
  if (!m) return [165, 166, 246];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function lighten(hex, amt = 0.16) {
  const [r, g, b] = hexToRgb(hex);
  const f = (v) => Math.min(255, Math.round(v + (255 - v) * amt));
  return `rgb(${f(r)}, ${f(g)}, ${f(b)})`;
}
function accentInk(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 0.18 ? '#121212' : '#ffffff';
}

function applySettings() {
  const root = document.documentElement;
  root.style.setProperty('--accent', settings.accent);
  root.style.setProperty('--accent-strong', lighten(settings.accent));
  root.style.setProperty('--on-accent', accentInk(settings.accent));
  const [r, g, b] = hexToRgb(settings.accent);
  root.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, 0.12)`);
  const theme = settings.theme || 'dark';
  root.dataset.theme = theme;
  root.classList.toggle('r-sharp', settings.roundness === 'sharp');
  root.classList.toggle('r-round', settings.roundness === 'round');
  const scale = Math.min(1.5, Math.max(0.8, Number(settings.scale) || 1));
  settings.scale = scale;
  settings.crossfade = [0, 3, 6, 9].includes(Number(settings.crossfade)) ? Number(settings.crossfade) : 0;
  settings.ambient = settings.ambient !== false;
  settings.discord = !!settings.discord;
  settings.discordClientId = typeof settings.discordClientId === 'string' ? settings.discordClientId.trim() : '';
  document.body.classList.toggle('ambient-art', settings.ambient);
  if (!settings.ambient) currentArtTintUrl = '';
  if (settings.ambient && queue[current]) updateArtTint(queue[current]);
  if (window.api.setZoom) window.api.setZoom(scale);
  window.api.setBackground(theme);
}

// ---------- search history ----------
let searchHistory = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem('openwave:searchhistory'));
    if (!Array.isArray(saved)) return [];
    return saved.map((item) => {
      const raw = typeof item === 'string' ? item : item?.query;
      const query = String(raw || '').trim();
      if (!query) return null;
      const source = typeof item === 'string'
        ? (/soundcloud\.com/i.test(query) ? 'soundcloud' : 'youtube')
        : (item.source === 'soundcloud' ? 'soundcloud' : 'youtube');
      return { query, source };
    }).filter(Boolean).slice(0, 10);
  } catch { return []; }
})();
function saveSearchHistory() {
  localStorage.setItem('openwave:searchhistory', JSON.stringify(searchHistory));
}
function historySourceFor(query, fallback = 'youtube') {
  if (/soundcloud\.com/i.test(query)) return 'soundcloud';
  if (/(youtube\.com|youtu\.be)/i.test(query)) return 'youtube';
  return fallback;
}
function pushSearchHistory(q, source = historySourceFor(q, musicSource)) {
  const query = String(q || '').trim();
  if (!query) return;
  const kind = source === 'soundcloud' ? 'soundcloud' : 'youtube';
  searchHistory = [{ query, source: kind }, ...searchHistory.filter(h => h.query !== query)].slice(0, 10);
  saveSearchHistory();
}

// ---------- helpers ----------
const LOCAL_ART = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">' +
  '<rect width="300" height="300" fill="#232326"/>' +
  '<path d="M118 213a28 28 0 1 1-18-26V93c0-5 3-9 8-10l87-18a10 10 0 0 1 12 10v109a27 27 0 1 1-18-25V99l-71 15v99z" fill="#6f7078"/>' +
  '</svg>'
);
function artFor(track) {
  if (!track) return LOCAL_ART;
  if (track.thumb) return track.thumb;
  if (track.source === 'local' || track.source === 'soundcloud') return LOCAL_ART;
  return `https://i.ytimg.com/vi/${track.id}/hqdefault.jpg`;
}

// ---------- ambient artwork tint ----------
// Pull a small palette out of the current cover and expose it as CSS variables.
// Everything is local: the image is drawn to a tiny canvas, no uploads.
const DEFAULT_ART_TINT = [165, 166, 246];
const artTintCache = new Map();
let currentArtTintUrl = '';
let artTintToken = 0;

function setArtTint(rgb) {
  const [r, g, b] = rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))));
  const root = document.documentElement;
  root.style.setProperty('--art-a', `${r}, ${g}, ${b}`);
  root.style.setProperty('--art-b', `${Math.round(r * 0.72)}, ${Math.round(g * 0.72)}, ${Math.round(b * 0.72)}`);
}

function resetArtTint() {
  artTintToken++;
  currentArtTintUrl = '';
  setArtTint(DEFAULT_ART_TINT);
}

function extractArtTint(url) {
  if (artTintCache.has(url)) return Promise.resolve(artTintCache.get(url));
  const pending = new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 32;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, size, size);
        const pixels = ctx.getImageData(0, 0, size, size).data;
        let r = 0, g = 0, b = 0, weight = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] < 200) continue;
          const pr = pixels[i], pg = pixels[i + 1], pb = pixels[i + 2];
          const max = Math.max(pr, pg, pb);
          const min = Math.min(pr, pg, pb);
          const lum = (max + min) / 510;
          if (lum < 0.07 || lum > 0.94) continue;
          const sat = (max - min) / 255;
          const w = 0.35 + sat * 2.4;
          r += pr * w;
          g += pg * w;
          b += pb * w;
          weight += w;
        }
        if (!weight) { resolve(DEFAULT_ART_TINT); return; }
        r /= weight;
        g /= weight;
        b /= weight;
        const max = Math.max(r, g, b);
        if (max < 8) { resolve(DEFAULT_ART_TINT); return; }
        // Keep the tint readable on both dark and light surfaces without
        // turning a nearly grey cover into an accidental colour cast.
        const spread = max - Math.min(r, g, b);
        if (spread < 14) { resolve(DEFAULT_ART_TINT); return; }
        const lift = Math.max(1, 165 / max);
        resolve([r * lift, g * lift, b * lift]);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = reject;
    img.src = url;
  });
  artTintCache.set(url, pending);
  if (artTintCache.size > 24) {
    const oldest = artTintCache.keys().next().value;
    if (oldest !== url) artTintCache.delete(oldest);
  }
  pending.catch(() => artTintCache.delete(url));
  return pending;
}

function updateArtTint(track) {
  if (!settings.ambient) return;
  const url = artFor(track);
  if (!url || url === currentArtTintUrl) return;
  currentArtTintUrl = url;
  const token = ++artTintToken;
  if (url === LOCAL_ART) { setArtTint(DEFAULT_ART_TINT); return; }
  extractArtTint(url).then((rgb) => {
    if (token === artTintToken && settings.ambient) setArtTint(rgb);
  }).catch(() => {
    if (token === artTintToken && settings.ambient) setArtTint(DEFAULT_ART_TINT);
  });
}

function fmtTime(sec) {
  if (sec == null || !isFinite(sec)) return '--:--';
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

let statusTimer = 0;
let statusOutTimer = 0;
let statusSticky = false;
let statusActionRun = null;

function hideStatus(immediate = false) {
  clearTimeout(statusTimer);
  statusTimer = 0;
  statusActionRun = null;
  if (statusEl.hidden) return;
  if (immediate) {
    statusEl.hidden = true;
    statusEl.classList.remove('out');
    return;
  }
  statusEl.classList.add('out');
  clearTimeout(statusOutTimer);
  statusOutTimer = setTimeout(() => {
    statusEl.hidden = true;
    statusEl.classList.remove('out');
  }, 170);
}

function statusKind(msg, sticky) {
  if (sticky && /…$/.test(msg)) return 'busy';
  if (/error|fail|couldn['’]?t|could not|unavailable|denied|refused/i.test(msg)) return 'error';
  return sticky ? 'note' : 'ok';
}

function setStatus(msg, sticky = false, action = null) {
  clearTimeout(statusTimer);
  clearTimeout(statusOutTimer);
  statusTimer = 0;
  if (!msg) { hideStatus(true); return; }
  statusSticky = sticky;
  statusText.textContent = msg;
  statusActionRun = action?.run || null;
  statusAction.hidden = !action;
  if (action) statusAction.textContent = action.label;
  statusEl.dataset.kind = statusKind(msg, sticky);
  statusEl.hidden = false;
  statusEl.classList.remove('out');
  // replay the entrance when a new message replaces the previous one
  statusEl.style.animation = 'none';
  void statusEl.offsetWidth;
  statusEl.style.animation = '';
  if (!sticky) statusTimer = setTimeout(hideStatus, 2600);
}

statusEl.addEventListener('click', () => hideStatus());
statusAction?.addEventListener('click', (e) => {
  e.stopPropagation();
  const run = statusActionRun;
  hideStatus(true);
  run?.();
});
statusEl.addEventListener('mouseenter', () => {
  if (statusSticky) return;
  clearTimeout(statusTimer);
  statusTimer = 0;
});
statusEl.addEventListener('mouseleave', () => {
  if (statusSticky || statusEl.hidden) return;
  statusTimer = setTimeout(hideStatus, 1400);
});

function pushRecent(track) {
  recentlyPlayed = recentlyPlayed.filter(t => t.id !== track.id);
  recentlyPlayed.unshift({ ...track });
  if (recentlyPlayed.length > 30) recentlyPlayed.length = 30;
  saveRecent();
  if (view.type === 'home') renderHomeTiles();
}

// ---------- likes ----------
function isLiked(id) {
  return likedSongs.some(t => t.id === id);
}

function toggleLike(track) {
  if (!track) return;
  if (isLiked(track.id)) {
    likedSongs = likedSongs.filter(t => t.id !== track.id);
    setStatus(`Removed “${track.title}” from ${LIKED}.`);
  } else {
    likedSongs.unshift({ ...track });
    setStatus(`Added “${track.title}” to ${LIKED}.`);
  }
  saveLiked();
  refreshHearts();
  refreshNpLike();
  if (view.type === 'liked' || view.type === 'home') renderView();
  // little heart-beat animation
  btnLike.classList.remove('pop');
  void btnLike.offsetWidth;
  btnLike.classList.add('pop');
}

function refreshHearts() {
  for (const btn of document.querySelectorAll('.t-like')) {
    const l = isLiked(btn.dataset.id);
    const name = btn.closest('.track')?.querySelector('.t-title')?.textContent || 'song';
    btn.classList.toggle('liked', l);
    btn.setAttribute('aria-label', l ? `Remove ${name} from liked songs` : `Like ${name}`);
    btn.innerHTML = icon(l ? 'heart' : 'heartO');
  }
}

function refreshNpLike() {
  const track = queue[current];
  const liked = track ? isLiked(track.id) : false;
  const label = liked ? 'Remove current song from liked songs' : 'Like current song';
  btnLike.classList.toggle('liked', liked);
  btnLike.setAttribute('aria-label', label);
  btnLike.title = liked ? 'Unlike (L)' : 'Like (L)';
  btnLike.innerHTML = icon(liked ? 'heart' : 'heartO');
  const npxLike = $('npx-like');
  if (npxLike) {
    npxLike.classList.toggle('liked', liked);
    npxLike.setAttribute('aria-label', label);
    npxLike.title = liked ? 'Unlike (L)' : 'Like (L)';
    npxLike.innerHTML = icon(liked ? 'heart' : 'heartO');
  }
  if (miniLike) {
    miniLike.classList.toggle('liked', liked);
    miniLike.setAttribute('aria-label', label);
    miniLike.title = liked ? 'Unlike (L)' : 'Like (L)';
    miniLike.innerHTML = icon(liked ? 'heart' : 'heartO');
  }
}

// ---------- artist helpers ----------
function cleanArtistName(name) {
  return String(name || '')
    .replace(/\s*-\s*topic\s*$/i, '')
    .replace(/\s*vevo\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function artistNameFor(track) {
  const name = String(track?.artist || track?.channel || '').trim();
  if (!name || name === 'Unknown channel' || name === 'Local file') return '';
  return cleanArtistName(name) || name;
}

function artistLabelFor(track) {
  const label = String(track?.channel || artistNameFor(track) || '').trim();
  return cleanArtistName(label) || label;
}

function artistSourceFor(track) {
  if (track?.source === 'soundcloud') return 'soundcloud';
  if (track?.source === 'local' || String(track?.url || '').startsWith('openwave-local://')) return 'local';
  return 'youtube';
}

function artistSourceLabel(source) {
  return source === 'soundcloud' ? 'SoundCloud' : source === 'local' ? 'Local library' : 'YouTube';
}

function setPlayerArtist(el, track) {
  if (!el) return;
  const name = artistNameFor(track);
  el.textContent = track ? (artistLabelFor(track) || name) : '';
  el.disabled = !name;
  el.title = name ? `View artist ${name}` : '';
  el.setAttribute('aria-label', name ? `View artist ${name}` : '');
}

function artistLink(track, className) {
  const name = artistNameFor(track);
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `artist-link ${className}`;
  b.textContent = artistLabelFor(track) || name;
  b.title = `View artist ${name}`;
  b.setAttribute('aria-label', `View artist ${name}`);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    openArtistForTrack(track);
  });
  return b;
}

// ---------- generic track row builder ----------
function trackEl(track, onClick, { removable = false, removeTitle = 'Remove from queue', removeIcon = 'x', onRemove = null, reorderable = false, index = 0, onReorder = null } = {}) {
  const li = document.createElement('li');
  li.className = 'track' + (queue[current]?.id === track.id ? ' playing' : '');
  li.dataset.id = track.id;
  li.tabIndex = 0;
  li.setAttribute('aria-label', `Play ${track.title}${track.channel ? ` by ${track.channel}` : ''}`);

  const img = document.createElement('img');
  img.src = artFor(track);
  img.loading = 'lazy';

  const meta = document.createElement('div');
  meta.className = 'meta';
  const t = document.createElement('div');
  t.className = 't-title';
  t.textContent = track.title;
  let c;
  if (artistNameFor(track)) {
    c = artistLink(track, 't-channel');
  } else {
    c = document.createElement('div');
    c.className = 't-channel';
    c.textContent = track.channel;
  }
  meta.append(t, c);

  li.append(img, meta);

  // animated equalizer shown on whichever track is playing
  const eq = document.createElement('div');
  eq.className = 'eq';
  eq.innerHTML = '<i></i><i></i><i></i>';
  li.append(eq);

  const like = document.createElement('button');
  like.className = 't-like';
  like.dataset.id = track.id;
  like.title = 'Like / Unlike';
  like.setAttribute('aria-label', isLiked(track.id) ? `Remove ${track.title} from liked songs` : `Like ${track.title}`);
  like.innerHTML = icon(isLiked(track.id) ? 'heart' : 'heartO');
  like.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleLike(track);
  });
  li.append(like);

  if (track.duration != null) {
    const d = document.createElement('div');
    d.className = 't-duration';
    d.textContent = fmtTime(track.duration);
    li.append(d);
  }
  if (removable) {
    const x = document.createElement('button');
    x.className = 't-remove';
    x.title = removeTitle;
    x.setAttribute('aria-label', removeTitle);
    x.innerHTML = icon(removeIcon);
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      if (onRemove) onRemove(track);
      else removeAt(queue.indexOf(track));
    });
    li.append(x);
  }
  if (reorderable) {
    const grip = document.createElement('span');
    grip.className = 't-grip';
    grip.title = 'Drag to reorder';
    grip.innerHTML = '<i></i><i></i><i></i><i></i><i></i><i></i>';
    li.append(grip);
  }
  li.addEventListener('click', onClick);
  li.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openCtxMenu(e.clientX, e.clientY, track);
  });
  li.addEventListener('keydown', (e) => {
    if (e.target !== li) return; // let the like/remove buttons handle their own keys
    if (e.key === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      onClick();
      return;
    }
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault();
      const box = li.getBoundingClientRect();
      openCtxMenu(box.left + 24, box.top + 24, track);
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    const rows = [...(li.parentElement?.querySelectorAll('.track') || [])];
    if (!rows.length) return;
    e.preventDefault();
    e.stopPropagation();
    const at = rows.indexOf(li);
    const next = e.key === 'Home' ? rows[0]
      : e.key === 'End' ? rows[rows.length - 1]
      : rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
    next?.focus();
  });

  // every row is a drag source: drop it on a playlist card (or the Liked rail
  // icon) to add it. Queue rows additionally carry their index for reordering.
  li.draggable = true;
  li.addEventListener('dragstart', (e) => {
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/openwave-track', JSON.stringify(track));
    if (reorderable) e.dataTransfer.setData('text/openwave-index', String(index));
    li.classList.add('dragging');
  });
  if (reorderable) {
    li.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      li.classList.add('drag-over');
    });
    li.addEventListener('dragleave', () => li.classList.remove('drag-over'));
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      li.classList.remove('drag-over');
      const from = parseInt(e.dataTransfer.getData('text/openwave-index'), 10);
      if (!isNaN(from) && from !== index) (onReorder || moveInQueue)(from, index);
    });
  }
  li.addEventListener('dragend', () => {
    li.classList.remove('dragging');
    document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
  });
  return li;
}

// move a queue entry, keeping the playing track's identity intact
function moveInQueue(from, to) {
  if (from < 0 || from >= queue.length || to < 0 || to >= queue.length) return;
  const [moved] = queue.splice(from, 1);
  queue.splice(to, 0, moved);
  if (current === from) current = to;
  else if (from < current && to >= current) current--;
  else if (from > current && to <= current) current++;
  saveState();
  renderQueueView();
  highlightPlaying();
  refreshUpNext();
}

function renderTrackList(container, tracks, opts) {
  container.textContent = '';
  const stagger = staggerNextList; // only on view switches, not every state change
  staggerNextList = false;
  tracks.forEach((track, i) => {
    const onPlay = typeof opts.onPlay === 'function' ? () => opts.onPlay(track, i) : () => playTrack(track);
    const el = trackEl(track, onPlay, { ...opts, index: i });
    if (stagger) el.style.setProperty('--d', Math.min(i * 0.03, 0.3) + 's');
    container.append(el);
  });
}

// shimmer placeholder rows shown while a search is running
function showSkeletons(container, count = 6) {
  container.textContent = '';
  for (let i = 0; i < count; i++) {
    const li = document.createElement('li');
    li.className = 'skeleton-row';
    li.innerHTML = '<div class="sk-thumb"></div><div class="sk-lines"><div class="sk-line w60"></div><div class="sk-line w35"></div></div>';
    container.append(li);
  }
}

// “continue where you left off” hero card on home
function renderResumeHero() {
  const hero = $('resume-hero');
  const r = getResume();
  let track = null;
  if (r && r.id) {
    track = queue.find(t => t.id === r.id)
      || recentlyPlayed.find(t => t.id === r.id)
      || likedSongs.find(t => t.id === r.id);
  }
  // hide while that very track is actively playing (you haven't “left off”)
  if (!track || (queue[current]?.id === track.id && !audio.paused)) {
    hero.hidden = true;
    return;
  }
  hero.hidden = false;
  hero.textContent = '';

  const img = document.createElement('img');
  img.src = artFor(track);
  img.alt = '';

  const info = document.createElement('div');
  info.className = 'rh-info';
  const label = document.createElement('div');
  label.className = 'rh-label';
  label.textContent = 'Continue where you left off';
  const title = document.createElement('div');
  title.className = 'rh-title';
  title.textContent = trunc(track.title, 60);
  const sub = document.createElement('div');
  sub.className = 'rh-sub';
  sub.textContent = `${trunc(track.channel, 40)} · paused at ${fmtTime(r.position || 0)}`;
  info.append(label, title, sub);

  const btn = document.createElement('button');
  btn.className = 'btn-accent';
  btn.innerHTML = `${icon('play')}Resume`;
  btn.addEventListener('click', () => {
    let i = queue.findIndex(t => t.id === track.id);
    if (i === -1) { queue.push({ ...track }); i = queue.length - 1; saveState(); }
    playIndex(i, { startAt: r.position || 0 });
    hero.hidden = true;
    setView('queue');
  });

  hero.append(img, info, btn);
}

// re-render the hero when playback state changes (it reacts to pause/play)
onAudio('pause', () => { if (view.type === 'home') renderHomeTiles(); });
onAudio('play', () => { if (view.type === 'home') renderHomeTiles(); });

// friendly empty state instead of a blank list
function emptyState(container, message, opts = {}) {
  const el = document.createElement(container.tagName === 'UL' ? 'li' : 'div');
  el.className = 'empty-state';
  const ic = document.createElement('div');
  ic.className = 'es-icon';
  ic.innerHTML = icon(opts.icon || 'note');
  el.append(ic);
  if (opts.title) {
    const h = document.createElement('div');
    h.className = 'es-title';
    h.textContent = opts.title;
    el.append(h);
  }
  const p = document.createElement('p');
  p.textContent = message;
  el.append(p);
  if (opts.action && opts.onAction) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'es-action';
    b.textContent = opts.action;
    b.addEventListener('click', opts.onAction);
    el.append(b);
  }
  container.append(el);
  return el;
}

// the window surface is only rounded on Linux, where it is transparent
if (window.api.platform !== 'linux') document.body.classList.add('no-round');

function focusSearch() {
  searchInput.focus({ preventScroll: true });
  searchInput.select();
  renderSearchHistory();
}

// ---------- dialog focus ----------
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function dialogFocusables(overlay) {
  return [...overlay.querySelectorAll(FOCUSABLE)].filter((el) => !el.hidden && el.getClientRects().length);
}

function rememberDialogFocus(overlay) {
  if (!overlay._returnFocus) overlay._returnFocus = document.activeElement;
}

function restoreDialogFocus(overlay) {
  const target = overlay._returnFocus;
  overlay._returnFocus = null;
  if (target && document.contains(target)) target.focus({ preventScroll: true });
}

function focusDialog(overlay, initial = null) {
  requestAnimationFrame(() => {
    const target = initial || dialogFocusables(overlay)[0] || overlay;
    target.focus({ preventScroll: true });
  });
}

function activeDialog() {
  return [plEditOverlay, $('kbd-overlay'), $('np-expand')]
    .find((el) => el && !el.hidden);
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return;
  const overlay = activeDialog();
  if (!overlay) return;
  const items = dialogFocusables(overlay);
  if (!items.length) { e.preventDefault(); overlay.focus(); return; }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || !items.includes(active))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (active === last || !items.includes(active))) {
    e.preventDefault();
    first.focus();
  }
});

// ---------- views ----------
// which rail button lights up for each view
let staggerNextList = false;
const NAV_MAP = {
  home: 'home', results: 'home', artist: 'home', history: 'home', foryou: 'home', playlist: 'playlists',
  playlists: 'playlists', liked: 'liked', queue: 'queue', local: 'local', settings: 'settings',
};

function setView(type, name = null) {
  view = { type, name };
  document.body.classList.toggle('welcome-mode', type === 'welcome');
  staggerNextList = true;
  for (const el of document.querySelectorAll('.view')) el.hidden = true;
  $(`view-${type}`).hidden = false;
  $('content').scrollTop = 0;
  syncScrollFade();
  for (const el of document.querySelectorAll('.rail-btn[data-view], #rail-settings')) {
    const key = el.dataset.view || 'settings';
    const on = NAV_MAP[type] === key;
    el.classList.toggle('active', on);
    if (on) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  }
  renderView();
  syncRailIndicator();
}

function syncRailIndicator() {
  if (!railIndicator) return;
  const active = document.querySelector('#rail .rail-btn.active');
  if (!active) {
    railIndicator.classList.remove('on');
    return;
  }
  const y = active.offsetTop + (active.offsetHeight - 20) / 2;
  railIndicator.style.setProperty('--rail-y', `${y}px`);
  railIndicator.classList.add('on');
}
window.addEventListener('resize', syncRailIndicator, { passive: true });

// fade content into the glass top bar once it scrolls under it
function syncScrollFade() {
  const fade = $('scrollfade');
  const box = $('content');
  if (fade && box) fade.classList.toggle('on', box.scrollTop > 6);
}
$('content').addEventListener('scroll', syncScrollFade, { passive: true });

function renderView() {
  renderRailPlaylists();
  if (view.type === 'welcome') renderOnboarding();
  else if (view.type === 'home') renderHomeTiles();
  else if (view.type === 'results') renderResultsView();
  else if (view.type === 'artist') renderArtistView();
  else if (view.type === 'foryou') renderForYouView();
  else if (view.type === 'liked') renderLikedView();
  else if (view.type === 'history') renderHistoryView();
  else if (view.type === 'playlists') renderPlaylistsGrid();
  else if (view.type === 'queue') renderQueueView();
  else if (view.type === 'playlist') renderPlaylistView();
  else if (view.type === 'local') renderLocalView();
  else if (view.type === 'settings') renderSettings();
  highlightPlaying();
}

function highlightPlaying() {
  const id = queue[current]?.id;
  for (const li of document.querySelectorAll('.track')) {
    li.classList.toggle('playing', li.dataset.id === id);
  }
}

// ---------- home dashboard ----------
// hard character caps — guaranteed truncation, immune to layout quirks
function trunc(text, max = 26) {
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
}

function pillRow(textOrTrack, dim = false) {
  const div = document.createElement('div');
  div.className = 'tile-pill' + (dim ? ' dim' : '');
  if (typeof textOrTrack === 'string') {
    div.textContent = trunc(textOrTrack, 34);
  } else {
    // media pill: mini thumbnail + truncated title
    const img = document.createElement('img');
    img.src = artFor(textOrTrack);
    img.loading = 'lazy';
    const span = document.createElement('span');
    span.textContent = trunc(textOrTrack.title, 26);
    span.title = textOrTrack.title; // full name on hover
    div.append(img, span);
  }
  return div;
}

function recTracks() {
  // recent plays first, then liked songs not already included — a simple honest "for you"
  const seen = new Set();
  const out = [];
  for (const t of [...recentlyPlayed, ...likedSongs]) {
    if (!seen.has(t.id)) { seen.add(t.id); out.push(t); }
  }
  return out;
}

function hasLibraryData() {
  return !!(recentlyPlayed.length || likedSongs.length || playlists.length
    || localTracks.length || localFolders.length || queue.length);
}

const ONBOARD_STEP_COUNT = 3;
let onboardStep = 0;
let onboardingFinishing = false;
let onboardTransitionSeq = 0;

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function syncOnboardSource() {
  for (const b of document.querySelectorAll('[data-onboard-source]')) {
    const on = b.dataset.onboardSource === musicSource;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  }
}

function syncOnboardTheme() {
  for (const b of document.querySelectorAll('[data-onboard-theme]')) {
    const on = b.dataset.onboardTheme === (settings.theme || 'dark');
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  }
}

function renderOnboardAccents(focusColor = '') {
  const wrap = $('onboard-accent-swatches');
  if (!wrap) return;
  wrap.textContent = '';
  const current = String(settings.accent || '').toLowerCase();
  for (const c of ACCENT_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'onboard-swatch' + (current === c.toLowerCase() ? ' active' : '');
    b.dataset.accent = c;
    b.style.background = c;
    b.title = c;
    b.setAttribute('aria-label', `Use accent color ${c}`);
    b.setAttribute('aria-pressed', String(current === c.toLowerCase()));
    b.addEventListener('click', () => {
      settings.accent = c;
      saveSettings();
      applySettings();
      renderOnboardAccents(c);
    });
    wrap.append(b);
  }
  const custom = $('onboard-accent-custom');
  if (custom && document.activeElement !== custom) {
    custom.value = /^#[0-9a-f]{6}$/i.test(settings.accent) ? settings.accent : '#a5a6f6';
  }
  if (focusColor) {
    requestAnimationFrame(() => {
      const target = [...wrap.children].find((b) => b.dataset.accent === focusColor);
      target?.focus({ preventScroll: true });
    });
  }
}

function renderOnboardingFolder() {
  const label = $('onboard-folder-label');
  const note = $('onboard-folder-note');
  const action = $('onboard-folder-action');
  if (!label || !note) return;
  if (!localFolders.length) {
    label.textContent = 'Choose a folder';
    note.textContent = 'FLAC, MP3, M4A, OGG, OPUS or WAV';
    if (action) action.textContent = 'Browse';
    return;
  }
  const first = folderLabel(localFolders[0]);
  label.textContent = localFolders.length > 1 ? `${first} +${localFolders.length - 1}` : first;
  if (localScanning) {
    note.textContent = 'Scanning for audio files…';
  } else if (localTracks.length) {
    note.textContent = `${localTracks.length} track${localTracks.length === 1 ? '' : 's'} ready · add another folder`;
  } else {
    note.textContent = 'No supported audio found · choose another folder';
  }
  if (action) action.textContent = 'Add another';
}

function setOnboardStep(step, { focus = true, animate = true } = {}) {
  const target = Math.max(0, Math.min(ONBOARD_STEP_COUNT - 1, Number(step) || 0));
  const previous = onboardStep;
  const changed = target !== previous;
  const direction = target >= previous ? 'forward' : 'back';
  let applied = false;

  const apply = () => {
    applied = true;
    onboardStep = target;
    for (const b of document.querySelectorAll('[data-onboard-step]')) {
      const idx = Number(b.dataset.onboardStep);
      const active = idx === onboardStep;
      b.classList.toggle('active', active);
      b.classList.toggle('done', idx < onboardStep);
      if (active) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    }
    for (const p of document.querySelectorAll('[data-onboard-panel]')) {
      p.hidden = Number(p.dataset.onboardPanel) !== onboardStep;
      p.classList.remove('step-in-forward', 'step-in-back');
    }
    const back = $('onboard-back');
    if (back) back.disabled = onboardStep === 0;
    const next = $('onboard-next');
    if (next) {
      const last = onboardStep === ONBOARD_STEP_COUNT - 1;
      next.textContent = last ? 'Start listening' : 'Next';
      next.classList.toggle('is-last', last);
    }
    const count = $('onboard-step-count');
    if (count) count.textContent = `Step ${onboardStep + 1} of ${ONBOARD_STEP_COUNT}`;
    if (focus) {
      const panel = document.querySelector(`[data-onboard-panel="${onboardStep}"]`);
      requestAnimationFrame(() => {
        panel?.querySelector('.onboard-panel-title')?.focus({ preventScroll: true });
      });
    }
  };

  if (!animate || !changed || prefersReducedMotion()) {
    apply();
    return;
  }

  const root = document.documentElement;
  if (typeof document.startViewTransition !== 'function') {
    apply();
    const panel = document.querySelector(`[data-onboard-panel="${target}"]`);
    if (panel) {
      const cls = `step-in-${direction}`;
      panel.classList.add(cls);
      panel.addEventListener('animationend', () => panel.classList.remove(cls), { once: true });
    }
    return;
  }

  const seq = ++onboardTransitionSeq;
  root.classList.remove('step-forward', 'step-back');
  root.classList.add(direction === 'forward' ? 'step-forward' : 'step-back');
  const cleanup = () => {
    if (seq !== onboardTransitionSeq) return;
    root.classList.remove('step-forward', 'step-back');
  };
  try {
    const transition = document.startViewTransition(apply);
    transition.finished.then(cleanup, cleanup);
  } catch {
    if (!applied) apply();
    cleanup();
  }
}

function renderOnboarding() {
  syncOnboardSource();
  syncOnboardTheme();
  renderOnboardingFolder();
  renderOnboardAccents();
  setOnboardStep(onboardStep, { focus: false });
}

async function finishOnboarding({ search = false } = {}) {
  if (onboardingFinishing) return;
  onboardingFinishing = true;
  localStorage.setItem('openwave:onboarded', '1');
  localStorage.removeItem('openwave:onboarding');
  const animate = !prefersReducedMotion();
  document.body.classList.add('onboard-finishing');
  const expanding = window.api?.windowControls?.setWelcomeMode?.(false, animate);
  try {
    if (animate) await new Promise((resolve) => setTimeout(resolve, 160));
    setView('home');
    document.body.classList.remove('onboard-finishing');
    if (search) focusSearch();
    else requestAnimationFrame(() => document.querySelector('.rail-btn[data-view="home"]')?.focus({ preventScroll: true }));
    await expanding;
  } catch {
    // The window transition is a nicety; never trap the user on the welcome screen.
    document.body.classList.remove('onboard-finishing');
    if (view.type !== 'home') setView('home');
  } finally {
    onboardingFinishing = false;
  }
}

function showOnboarding() {
  localStorage.setItem('openwave:onboarding', '1');
  onboardStep = 0;
  setView('welcome');
  const animate = !prefersReducedMotion();
  window.api?.windowControls?.setWelcomeMode?.(true, animate);
  requestAnimationFrame(() => $('onboard-title')?.focus({ preventScroll: true }));
}
function renderHomeTiles() {
  renderResumeHero();

  // greeting header
  const h = new Date().getHours();
  $('greet-hi').textContent = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  $('greet-sub').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  // recommendations pills
  tileRecsPills.textContent = '';
  const recs = recTracks();
  if (recs.length) {
    for (const t of recs.slice(0, 2)) tileRecsPills.append(pillRow(t));
  } else {
    tileRecsPills.append(pillRow('Play something to get recommendations', true));
  }

  // liked pills
  tileLikedSub.textContent = likedSongs.length ? `${likedSongs.length} song${likedSongs.length === 1 ? '' : 's'}` : 'Your favorites';
  tileLikedPills.textContent = '';
  if (likedSongs.length) {
    for (const t of likedSongs.slice(0, 2)) tileLikedPills.append(pillRow(t));
  } else {
    tileLikedPills.append(pillRow('Nothing liked yet', true));
  }

  // playlists pills
  tilePlSub.textContent = playlists.length ? `${playlists.length} playlist${playlists.length === 1 ? '' : 's'}` : 'Your collections';
  tilePlPills.textContent = '';
  if (playlists.length) {
    for (const p of playlists.slice(0, 2)) {
      tilePlPills.append(pillRow(`${p.name} · ${p.tracks.length}`));
    }
  } else {
    tilePlPills.append(pillRow('Right-click any song to create one', true));
  }

  renderRecentCards();
  ensureTrending();
}

// small wide cards for horizontal home rows
function mediaCard(track, index = 0) {
  const card = document.createElement('div');
  card.className = 'media-card';
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `Play ${track.title} by ${track.channel}`);
  card.style.setProperty('--d', Math.min(index * 0.04, 0.36) + 's');
  card.draggable = true;
  card.addEventListener('dragstart', (e) => {
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('text/openwave-track', JSON.stringify(track));
  });
  const img = document.createElement('img');
  img.src = artFor(track);
  img.loading = 'lazy';
  const title = document.createElement('div');
  title.className = 'm-title';
  title.textContent = trunc(track.title, 60);
  let ch;
  if (artistNameFor(track)) {
    ch = artistLink(track, 'm-channel');
    ch.textContent = trunc(artistLabelFor(track), 40);
  } else {
    ch = document.createElement('div');
    ch.className = 'm-channel';
    ch.textContent = trunc(track.channel, 40);
  }
  card.append(img, title, ch);
  card.addEventListener('click', () => playTrack(track));
  card.addEventListener('keydown', (e) => {
    if (e.target !== card) return;
    if (e.key === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      playTrack(track);
    }
  });
  card.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openCtxMenu(e.clientX, e.clientY, track);
  });
  return card;
}

const CAROUSEL_ROWS = [
  ['recent-cards', 'recent-nav'],
  ['trending-cards', 'trending-nav'],
];

function syncCarousel(rowId, navId) {
  const row = $(rowId);
  const nav = $(navId);
  if (!row || !nav) return;
  const max = row.scrollWidth - row.clientWidth;
  nav.hidden = max <= 4;
  const prev = nav.querySelector('[data-dir="-1"]');
  const next = nav.querySelector('[data-dir="1"]');
  if (prev) prev.disabled = row.scrollLeft <= 2;
  if (next) next.disabled = row.scrollLeft >= max - 2;
}

function syncCarousels() {
  for (const [rowId, navId] of CAROUSEL_ROWS) syncCarousel(rowId, navId);
}

for (const [rowId, navId] of CAROUSEL_ROWS) {
  const row = $(rowId);
  const nav = $(navId);
  row?.addEventListener('scroll', () => syncCarousel(rowId, navId), { passive: true });
  nav?.addEventListener('click', (e) => {
    const btn = e.target.closest('.row-nav-btn');
    if (!btn) return;
    const card = row?.querySelector('.media-card');
    const amount = card ? card.getBoundingClientRect().width + 12 : Math.max(180, row.clientWidth * 0.8);
    row.scrollBy({
      left: Number(btn.dataset.dir) * amount,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  });
}
window.addEventListener('resize', syncCarousels, { passive: true });

function renderRecentCards() {
  const row = $('recent-cards');
  row.textContent = '';
  recentSeeAll.hidden = recentlyPlayed.length <= 10;
  if (!recentlyPlayed.length) {
    const div = document.createElement('div');
    div.className = 'row-empty';
    div.innerHTML = icon('clock') + '<span>Songs you play show up here — start with a search, or pick something from Trending.</span>';
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Search';
    b.addEventListener('click', focusSearch);
    div.append(b);
    row.append(div);
    requestAnimationFrame(syncCarousels);
    return;
  }
  recentlyPlayed.slice(0, 10).forEach((t, i) => row.append(mediaCard(t, i)));
  requestAnimationFrame(syncCarousels);
}

let trendingState = 'idle'; // idle | loading | done | failed
let trendingRetryAt = 0;    // don't hammer yt-dlp after a failure
async function ensureTrending() {
  if (trendingState === 'loading' || trendingState === 'done') return;
  if (trendingState === 'failed' && Date.now() < trendingRetryAt) return;
  trendingRetryAt = Date.now() + 60000;
  const row = $('trending-cards');
  const status = $('trending-status');
  if (musicSource === 'soundcloud') {
    trendingState = 'done';
    status.textContent = 'Trending is a YouTube feature — switch the music source to YouTube to see it.';
    requestAnimationFrame(syncCarousels);
    return;
  }
  trendingState = 'loading';
  status.textContent = 'Loading trending…';
  try {
    const tracks = await window.api.trendingYouTube();
    trendingState = 'done';
    status.textContent = 'YouTube Music · Top 100';
    row.textContent = '';
    tracks.forEach((t, i) => row.append(mediaCard(t, i)));
    requestAnimationFrame(syncCarousels);
  } catch {
    trendingState = 'failed';
    row.textContent = '';
    status.textContent = '';
    const box = document.createElement('div');
    box.className = 'row-empty';
    box.innerHTML = icon('queue') + '<span>YouTube Music charts could not be read right now — yt-dlp may be offline.</span>';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => { trendingState = 'idle'; trendingRetryAt = 0; ensureTrending(); });
    box.append(retry);
    row.append(box);
    requestAnimationFrame(syncCarousels);
  }
}

// tile clicks
for (const tile of document.querySelectorAll('.tile')) {
  tile.addEventListener('click', () => setView(tile.dataset.tile));
}

// rail nav
for (const btn of document.querySelectorAll('.rail-btn[data-view]')) {
  btn.addEventListener('click', () => setView(btn.dataset.view));
}

// ---------- search ----------
function hideSearchHistory() { searchHistoryBox.hidden = true; }

// the dropdown is a body-level fixed element (so its blur isn't clipped by the
// topbar's own backdrop-filter) — place it under the search pill ourselves
function positionSearchHistory() {
  const rect = $('search-wrap').getBoundingClientRect();
  searchHistoryBox.style.left = rect.left + 'px';
  searchHistoryBox.style.top = (rect.bottom + 8) + 'px';
  searchHistoryBox.style.width = rect.width + 'px';
}
window.addEventListener('resize', () => {
  if (!searchHistoryBox.hidden) positionSearchHistory();
});

function renderSearchHistory() {
  if (!searchInput.matches(':focus')) { hideSearchHistory(); return; }
  const q = searchInput.value.trim().toLowerCase();
  const items = q ? searchHistory.filter(h => h.query.toLowerCase().includes(q)) : searchHistory;
  if (!items.length) { hideSearchHistory(); return; }

  searchHistoryBox.textContent = '';
  for (const h of items) {
    const item = document.createElement('div');
    item.className = 'sh-item';
    item.dataset.source = h.source;
    item.title = `${sourceName(h.source)} search`;
    item.innerHTML = icon(h.source);
    const span = document.createElement('span');
    span.textContent = h.query;
    item.append(span);
    item.addEventListener('mousedown', (e) => {
      e.preventDefault(); // keep the input focused
      searchInput.value = h.query;
      hideSearchHistory();
      if (musicSource !== h.source) setSource(h.source);
      doSearch(h.query);
    });
    searchHistoryBox.append(item);
  }
  const clear = document.createElement('div');
  clear.className = 'sh-clear';
  clear.textContent = 'Clear search history';
  clear.addEventListener('mousedown', (e) => {
    e.preventDefault();
    searchHistory = [];
    saveSearchHistory();
    hideSearchHistory();
  });
  searchHistoryBox.append(clear);
  positionSearchHistory();
  searchHistoryBox.hidden = false;
}

searchInput.addEventListener('focus', renderSearchHistory);
searchInput.addEventListener('input', renderSearchHistory);
searchInput.addEventListener('blur', () => setTimeout(hideSearchHistory, 150));

let searchBusy = false;
let searchError = '';
let lastQuery = '';
let lastSearchSource = 'youtube';
let searchSeq = 0;
const SEARCH_PAGE_SIZE = 15;
const SEARCH_MAX_RESULTS = 50;
let searchLimit = SEARCH_PAGE_SIZE;
let searchMoreBusy = false;
let searchMoreDone = false;

function looksLikeMediaUrl(value) {
  const q = String(value || '').trim();
  return /^(https?:\/\/)?(www\.|m\.|music\.|on\.)?(youtube\.com|youtu\.be|soundcloud\.com|on\.soundcloud\.com)\//i.test(q);
}

function normalizeMediaUrl(value) {
  const q = String(value || '').trim();
  return /^https?:\/\//i.test(q) ? q : `https://${q}`;
}

async function openMediaUrl(value) {
  const url = normalizeMediaUrl(value);
  lastQuery = url;
  searchBusy = true;
  searchError = '';
  searchResults = [];
  artistResultsExpanded = false;
  searchLimit = SEARCH_PAGE_SIZE;
  searchMoreBusy = false;
  searchMoreDone = true;
  resultsTitle.textContent = 'Opening link…';
  setView('results');
  pushSearchHistory(value.trim());
  const seq = ++searchSeq;
  try {
    const res = await window.api.resolveUrl(url);
    if (seq !== searchSeq) return;
    searchBusy = false;
    if (res.type === 'playlist') {
      if (!res.tracks.length) throw new Error('That playlist has no playable tracks.');
      queue = res.tracks.map(t => ({ ...t }));
      current = -1;
      saveState();
      setView('queue');
      playIndex(0);
      setStatus(`Loaded “${res.name}” — ${res.tracks.length} tracks.`);
    } else {
      searchResults = [res.track];
      resultsTitle.textContent = `Link · ${res.track.source === 'soundcloud' ? 'SoundCloud' : 'YouTube'}`;
      renderResultsView();
      highlightPlaying();
      playTrack(res.track);
      setStatus(`Playing “${res.track.title}”.`);
    }
  } catch (err) {
    if (seq !== searchSeq) return;
    searchBusy = false;
    searchError = err.message || 'Could not read that link.';
    resultsTitle.textContent = 'Link';
    renderResultsView();
    setStatus(`Couldn't open link: ${searchError}`, true, { label: 'Try again', run: () => openMediaUrl(value) });
  }
}

async function doSearch(q) {
  q = q.trim();
  if (!q) return;
  if (looksLikeMediaUrl(q)) { openMediaUrl(q); return; }

  lastQuery = q;
  lastSearchSource = musicSource;
  searchBusy = true;
  searchError = '';
  searchResults = [];
  artistResultsExpanded = false;
  searchLimit = SEARCH_PAGE_SIZE;
  searchMoreBusy = false;
  searchMoreDone = false;
  resultsTitle.textContent = `Results for “${q}” (${musicSource === 'soundcloud' ? 'SoundCloud' : 'YouTube'})`;
  setView('results'); // the skeleton list renders before the request goes out
  pushSearchHistory(q);

  const seq = ++searchSeq;
  try {
    const found = await window.api.searchTracks(q, lastSearchSource, SEARCH_PAGE_SIZE);
    if (seq !== searchSeq) return;
    searchResults = found;
  } catch (err) {
    if (seq !== searchSeq) return;
    searchResults = [];
    searchError = err.message || 'the request failed';
    setStatus(`Search failed: ${searchError}`, true, { label: 'Retry', run: () => doSearch(lastQuery) });
  }
  searchBusy = false;
  renderResultsView();
  highlightPlaying();
  if (!searchResults.length && !searchError) setStatus('No results found.');
}

function searchResultKey(track) {
  return `${track?.source || lastSearchSource}:${track?.id || track?.url || `${track?.title || ''}|${track?.channel || ''}`}`;
}

function syncResultsMore() {
  const canLoad = !searchBusy && !searchMoreDone
    && searchResults.length > 0
    && searchResults.length >= searchLimit
    && searchLimit < SEARCH_MAX_RESULTS;
  resultsMore.hidden = !canLoad;
  resultsMoreBtn.disabled = searchMoreBusy;
  resultsMoreBtn.textContent = searchMoreBusy ? 'Loading…' : 'Load more songs';
}

async function loadMoreResults() {
  if (searchBusy || searchMoreBusy || searchMoreDone) return;
  const nextLimit = Math.min(SEARCH_MAX_RESULTS, searchLimit + SEARCH_PAGE_SIZE);
  if (nextLimit <= searchLimit) {
    searchMoreDone = true;
    renderResultsView();
    return;
  }

  const seq = searchSeq;
  searchMoreBusy = true;
  renderResultsView();
  try {
    const found = await window.api.searchTracks(lastQuery, lastSearchSource, nextLimit);
    if (seq !== searchSeq) return;
    const seen = new Set(searchResults.map(searchResultKey));
    const added = (Array.isArray(found) ? found : []).filter((track) => {
      const key = searchResultKey(track);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const room = Math.max(0, SEARCH_MAX_RESULTS - searchResults.length);
    if (added.length && room) searchResults = [...searchResults, ...added.slice(0, room)];
    searchLimit = nextLimit;
    searchMoreDone = added.length === 0 || searchResults.length >= SEARCH_MAX_RESULTS;
    searchMoreBusy = false;
    renderResultsView();
    highlightPlaying();
    if (searchMoreDone) {
      setStatus(added.length ? 'All available results loaded.' : `No more results for “${lastQuery}”.`);
    }
  } catch (err) {
    if (seq !== searchSeq) return;
    searchMoreBusy = false;
    renderResultsView();
    setStatus(`Couldn't load more: ${err?.message || 'the request failed'}`, true, {
      label: 'Retry',
      run: loadMoreResults,
    });
  }
}

searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  doSearch(searchInput.value);
  searchInput.blur();
});

resultsMoreBtn.addEventListener('click', loadMoreResults);

function renderResultsView() {
  renderArtistResults();
  const base = resultsTitle.textContent.replace(/\s·\s\d+$/, '');
  if (searchBusy) {
    resultsTitle.textContent = base;
    resultsSongsHead.hidden = true;
    resultsSongsCount.textContent = '';
    resultsMore.hidden = true;
    showSkeletons(resultsList, 7);
    return;
  }
  resultsTitle.textContent = base + (searchResults.length ? ` · ${searchResults.length}` : '');
  resultsSongsHead.hidden = !searchResults.length;
  resultsSongsCount.textContent = searchResults.length ? String(searchResults.length) : '';
  renderTrackList(resultsList, searchResults, {});
  syncResultsMore();
  if (searchResults.length) return;

  if (searchError) {
    emptyState(resultsList, `The search for “${lastQuery}” didn't go through: ${searchError}`, {
      title: 'Search failed',
      action: 'Try again',
      onAction: () => doSearch(lastQuery),
    });
  } else if (lastQuery) {
    emptyState(resultsList, `Nothing came back for “${lastQuery}”. Try fewer words, or a different spelling.`, {
      title: 'No results',
    });
  }
}

// ---------- artists ----------
function knownArtistTracks(name, source) {
  const wanted = name.toLowerCase();
  const seen = new Set();
  const out = [];
  const add = (track) => {
    if (!track || artistNameFor(track).toLowerCase() !== wanted) return;
    const trackSource = artistSourceFor(track);
    if (trackSource !== source) return;
    const key = `${trackSource}:${track.id || track.title}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...track });
  };
  for (const list of [queue, recentlyPlayed, likedSongs, searchResults, localTracks]) {
    for (const track of list) add(track);
  }
  for (const playlist of playlists) {
    for (const track of playlist.tracks) add(track);
  }
  return out;
}

function mergeArtistTracks(lists) {
  const seen = new Set();
  const out = [];
  for (const track of lists.flat()) {
    if (!track) continue;
    const key = `${artistSourceFor(track)}:${track.id || track.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...track });
  }
  return out;
}

function artistCardsFromResults() {
  const cards = new Map();
  for (const track of searchResults) {
    const name = artistNameFor(track);
    if (!name) continue;
    const source = artistSourceFor(track);
    const key = `${source}:${name.toLowerCase()}`;
    let card = cards.get(key);
    if (!card) {
      card = { name, source, url: track.channelUrl || null, thumb: track.thumb || null, count: 0 };
      cards.set(key, card);
    }
    card.count++;
    if (!card.url && track.channelUrl) card.url = track.channelUrl;
    if (!card.thumb && track.thumb) card.thumb = track.thumb;
  }
  return [...cards.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function renderArtistResults() {
  if (!artistResults) return;
  artistResults.textContent = '';
  if (searchBusy || !searchResults.length) {
    artistResults.hidden = true;
    return;
  }
  const allArtists = artistCardsFromResults();
  if (!allArtists.length) {
    artistResults.hidden = true;
    return;
  }
  if (allArtists.length <= 6) artistResultsExpanded = false;
  const expanded = artistResultsExpanded && allArtists.length > 6;
  const artists = expanded ? allArtists : allArtists.slice(0, 6);
  artistResults.hidden = false;

  const head = document.createElement('div');
  head.className = 'artist-results-head';
  const count = document.createElement('span');
  count.textContent = `${allArtists.length} found`;

  const actions = document.createElement('div');
  actions.className = 'artist-results-actions';
  const nav = document.createElement('div');
  nav.className = 'row-nav artist-nav';
  nav.hidden = true;
  for (const [dir, label, iconName] of [[-1, 'left', 'chevronLeft'], [1, 'right', 'chevronRight']]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'row-nav-btn';
    btn.dataset.dir = String(dir);
    btn.setAttribute('aria-label', `Scroll artists ${label}`);
    btn.innerHTML = icon(iconName);
    nav.append(btn);
  }
  actions.append(nav);

  if (allArtists.length > 6) {
    const seeAll = document.createElement('button');
    seeAll.type = 'button';
    seeAll.className = 'artist-see-all';
    seeAll.textContent = expanded ? 'Show less' : 'See all';
    seeAll.setAttribute('aria-expanded', String(expanded));
    seeAll.addEventListener('click', () => {
      artistResultsExpanded = !expanded;
      renderArtistResults();
      requestAnimationFrame(() => artistResults.querySelector('.artist-see-all')?.focus({ preventScroll: true }));
    });
    actions.append(seeAll);
  }

  head.append(document.createTextNode('Artists'), count, actions);
  artistResults.append(head);

  const strip = document.createElement('div');
  strip.className = `artist-strip${expanded ? ' is-expanded' : ''}`;
  for (const artist of artists) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'artist-card';
    card.title = `Open ${artist.name}`;
    card.setAttribute('aria-label', `Open artist ${artist.name}`);

    const avatar = document.createElement('span');
    avatar.className = 'artist-card-avatar';
    if (artist.thumb) {
      const img = document.createElement('img');
      img.src = artist.thumb;
      img.alt = '';
      img.loading = 'lazy';
      img.addEventListener('error', () => { avatar.innerHTML = icon('note'); });
      avatar.append(img);
    } else {
      avatar.innerHTML = icon('note');
    }

    const copy = document.createElement('span');
    copy.className = 'artist-card-copy';
    const name = document.createElement('span');
    name.className = 'artist-card-name';
    name.textContent = artist.name;
    const meta = document.createElement('span');
    meta.className = 'artist-card-meta';
    meta.textContent = `${artist.count} in results · ${artistSourceLabel(artist.source)}`;
    copy.append(name, meta);
    card.append(avatar, copy);
    card.addEventListener('click', () => openArtist(artist));
    strip.append(card);
  }
  artistResults.append(strip);

  strip.addEventListener('scroll', syncArtistResultsCarousel, { passive: true });
  nav.addEventListener('click', (e) => {
    const btn = e.target.closest('.row-nav-btn');
    if (!btn) return;
    const card = strip.querySelector('.artist-card');
    const amount = card ? card.getBoundingClientRect().width + 10 : Math.max(180, strip.clientWidth * 0.8);
    strip.scrollBy({
      left: Number(btn.dataset.dir) * amount,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  });
  requestAnimationFrame(syncArtistResultsCarousel);
}

function syncArtistResultsCarousel() {
  if (!artistResults) return;
  const strip = artistResults.querySelector('.artist-strip');
  const nav = artistResults.querySelector('.artist-nav');
  if (!strip || !nav) return;
  if (strip.classList.contains('is-expanded')) {
    nav.hidden = true;
    return;
  }
  const max = strip.scrollWidth - strip.clientWidth;
  nav.hidden = max <= 4;
  if (nav.hidden) return;
  const prev = nav.querySelector('[data-dir="-1"]');
  const next = nav.querySelector('[data-dir="1"]');
  if (prev) prev.disabled = strip.scrollLeft <= 2;
  if (next) next.disabled = strip.scrollLeft >= max - 2;
}
window.addEventListener('resize', syncArtistResultsCarousel, { passive: true });

function openArtistForTrack(track) {
  const name = artistNameFor(track);
  if (!name) { setStatus('No artist information for this track.'); return; }
  if (view.type === 'artist' && artistState.source === artistSourceFor(track)
      && artistState.name.toLowerCase() === name.toLowerCase()) return;
  openArtist({
    name,
    source: artistSourceFor(track),
    url: track.channelUrl || null,
    seed: track,
  });
}

function openArtist({ name, source = 'youtube', url = null, seed = null } = {}) {
  name = String(name || '').trim();
  if (!name) return;
  const returnView = view.type === 'artist' ? artistState.returnView : view.type;
  const known = knownArtistTracks(name, source);
  if (seed && !known.some(t => artistSourceFor(t) === artistSourceFor(seed) && t.id === seed.id)) {
    known.unshift({ ...seed });
  }
  artistState = {
    name,
    source,
    url: url || null,
    avatar: seed?.thumb || known.find(t => t.thumb)?.thumb || null,
    tracks: known,
    known,
    loading: source !== 'local',
    error: '',
    note: '',
    returnView: returnView || 'home',
  };
  setView('artist');
  if (source === 'local') {
    artistState.loading = false;
    renderArtistView();
    return;
  }
  loadArtistPage();
}

function loadArtistPage() {
  const { name, source, url } = artistState;
  if (!name || source === 'local') return;
  const seq = ++artistSeq;
  artistState.loading = true;
  artistState.error = '';
  artistState.note = '';
  if (view.type === 'artist') renderArtistView();

  Promise.resolve()
    .then(() => window.api.artistTracks({ name, source, url }))
    .then((res) => {
      if (seq !== artistSeq) return;
      const online = Array.isArray(res?.tracks) ? res.tracks : [];
      const merged = mergeArtistTracks([online, artistState.known]);
      artistState.tracks = merged.length ? merged : artistState.known;
      artistState.avatar = res?.avatar || artistState.avatar || merged.find(t => t.thumb)?.thumb || null;
      if (res?.url) artistState.url = res.url;
      artistState.loading = false;
      artistState.error = '';
      artistState.note = online.length ? '' : (artistState.tracks.length ? 'No more tracks found for this artist.' : 'No tracks found for this artist.');
      if (view.type === 'artist') renderArtistView();
    })
    .catch((err) => {
      if (seq !== artistSeq) return;
      artistState.loading = false;
      artistState.error = err?.message || 'Could not load this artist.';
      if (view.type === 'artist') renderArtistView();
    });
}

function renderArtistView() {
  const state = artistState;
  artistTitleEl.textContent = state.name || 'Artist';
  artistKicker.textContent = state.source === 'local' ? 'Local artist' : 'Artist';
  const count = state.tracks.length;
  const noun = count === 1 ? 'track' : 'tracks';
  artistSub.textContent = state.loading
    ? (count ? `${count} ${noun} · loading more…` : 'Loading tracks…')
    : `${count} ${noun} · ${artistSourceLabel(state.source)}`;

  const avatarSrc = state.avatar || state.tracks.find(t => t.thumb)?.thumb || null;
  artistAvatar.textContent = '';
  if (avatarSrc) {
    const img = document.createElement('img');
    img.src = avatarSrc;
    img.alt = '';
    let triedFallback = false;
    img.addEventListener('error', () => {
      const fallback = state.tracks.find(t => t.thumb && t.thumb !== img.src)?.thumb;
      if (fallback && !triedFallback) {
        triedFallback = true;
        img.src = fallback;
      } else {
        artistAvatar.innerHTML = icon('note');
      }
    });
    artistAvatar.append(img);
  } else {
    artistAvatar.innerHTML = icon('note');
  }

  artistNote.textContent = '';
  artistNote.hidden = true;
  if (state.loading && count) {
    artistNote.hidden = false;
    artistNote.textContent = 'Loading more tracks…';
  } else if (state.error && count) {
    artistNote.hidden = false;
    artistNote.append(document.createTextNode(`Couldn't load more tracks — ${state.error} `));
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Retry';
    retry.addEventListener('click', loadArtistPage);
    artistNote.append(retry);
  } else if (state.note && count) {
    artistNote.hidden = false;
    artistNote.textContent = state.note;
  }

  artistList.textContent = '';
  if (state.loading && !count) {
    showSkeletons(artistList, 7);
  } else {
    renderTrackList(artistList, state.tracks, {});
    if (!count) {
      if (state.error) {
        emptyState(artistList, `Nothing could be loaded for ${state.name}. ${state.error}`, {
          title: 'Could not load artist',
          action: 'Try again',
          onAction: loadArtistPage,
        });
      } else {
        emptyState(artistList, `No tracks were found for ${state.name}.`, {
          title: 'No tracks',
        });
      }
    }
  }

  const disabled = !count;
  artistPlayAll.disabled = disabled;
  artistShuffleBtn.disabled = disabled;
}

function playArtistTracks(shuffle = false) {
  if (!artistState.tracks.length) { setStatus('No tracks to play.'); return; }
  queue = artistState.tracks.map(t => ({ ...t }));
  current = -1;
  if (shuffle) {
    for (let i = queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [queue[i], queue[j]] = [queue[j], queue[i]];
    }
  }
  saveState();
  setView('queue');
  playIndex(0);
}

artistBack.addEventListener('click', () => {
  setView(artistState.returnView === 'artist' ? 'home' : (artistState.returnView || 'home'));
});
artistPlayAll.addEventListener('click', () => playArtistTracks(false));
artistShuffleBtn.addEventListener('click', () => playArtistTracks(true));
for (const el of [npChannel, miniChannel, npxChannel]) {
  el.addEventListener('click', () => {
    const track = queue[current];
    if (!track) return;
    if (isMini) setMini(false);
    if (!npExpand.hidden) closeNpExpand();
    openArtistForTrack(track);
  });
}

// ---------- recommendations / liked / playlists views ----------
$('foryou-playall').addEventListener('click', () => {
  const recs = recTracks();
  if (!recs.length) { setStatus('Nothing to recommend yet — play something first.'); return; }
  queue = recs.map(t => ({ ...t }));
  current = -1;
  saveState();
  setView('queue');
  playIndex(0);
});

function renderForYouView() {
  const recs = recTracks();
  renderTrackList(foryouList, recs, {});
  if (!recs.length) {
    emptyState(foryouList, 'Play or like a few songs and they will show up here.', {
      title: 'Nothing here yet',
      action: 'Search songs',
      onAction: focusSearch,
    });
  }
}

function renderLikedView() {
  likedCount.textContent = likedSongs.length ? `· ${likedSongs.length}` : '';
  renderTrackList(likedList, likedSongs.map(t => ({ ...t })), {});
  if (!likedSongs.length) {
    emptyState(likedList, 'Press L while a song plays, or click the heart on any track, and it lands here.', {
      title: 'No liked songs yet',
      icon: 'heart',
      action: 'Search songs',
      onAction: focusSearch,
    });
  }
}

function renderHistoryView() {
  historyCount.textContent = recentlyPlayed.length ? `· ${recentlyPlayed.length}` : '';
  renderTrackList(historyList, recentlyPlayed.map(t => ({ ...t })), {});
  if (!recentlyPlayed.length) {
    emptyState(historyList, 'Songs you play show up here, most recent first.', {
      title: 'Nothing played yet',
      icon: 'clock',
      action: 'Search songs',
      onAction: focusSearch,
    });
  }
}

function renderPlaylistsGrid() {
  playlistsGrid.textContent = '';
  plOverviewCount.textContent = playlists.length ? `· ${playlists.length}` : '';
  if (!playlists.length) {
    emptyState(playlistsGrid, 'Group songs into collections you can play start to finish. Right-click any track and choose “New playlist…”, or start with a name.', {
      title: 'No playlists yet',
      action: '＋ New playlist',
      onAction: () => $('pl-new-btn').click(),
    });
    return;
  }
  for (const pl of playlists) {
    const card = document.createElement('button');
    card.className = 'pl-card';

    const art = document.createElement('div');
    art.className = 'tile-art';
    if (pl.cover) {
      const img = document.createElement('img');
      img.className = 'c-cover';
      img.src = pl.cover;
      art.append(img);
    } else {
      art.innerHTML = icon('note');
    }

    const name = document.createElement('div');
    name.className = 'c-name';
    name.textContent = pl.name;

    const count = document.createElement('div');
    count.className = 'c-count';
    count.textContent = `${pl.tracks.length} song${pl.tracks.length === 1 ? '' : 's'}`;

    card.addEventListener('click', () => setView('playlist', pl.name));
    card.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openPlaylistCtxMenu(e.clientX, e.clientY, pl);
    });
    // drop target: drag any song from search / queue / liked onto a card
    card.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      card.classList.add('drop-ready');
    });
    card.addEventListener('dragleave', () => card.classList.remove('drop-ready'));
    card.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      card.classList.remove('drop-ready');
      const track = parseTrackDrag(e);
      if (track) addTrackToPlaylist(pl, track);
    });
    card.append(art, name, count);
    playlistsGrid.append(card);
  }
}

function parseTrackDrag(e) {
  try { return JSON.parse(e.dataTransfer.getData('text/openwave-track')); } catch { return null; }
}

function addTrackToPlaylist(pl, track) {
  if (pl.tracks.some(t => t.id === track.id)) {
    setStatus(`“${trunc(track.title, 30)}” is already in ${pl.name}.`);
    return;
  }
  pl.tracks.push({ ...track });
  savePlaylists();
  if (view.type === 'playlists') renderPlaylistsGrid();
  if (view.type === 'playlist' && view.name === pl.name) renderPlaylistView();
  setStatus(`Added “${trunc(track.title, 30)}” to ${pl.name}.`);
}

function removeFromPlaylist(pl, track) {
  const i = pl.tracks.findIndex(t => t.id === track.id);
  if (i === -1) return;
  pl.tracks.splice(i, 1);
  savePlaylists();
  if (view.type === 'playlist' && view.name === pl.name) renderPlaylistView();
  setStatus(`Removed “${trunc(track.title, 30)}” from ${pl.name}.`);
}

// drag a song over a rail destination: it highlights, navigates after a short
// hover, and accepts the drop (playlists view → drop on a card; liked → instant like)
for (const { el, dest } of [
  { el: document.querySelector('.rail-btn[data-view="playlists"]'), dest: 'playlists' },
  { el: document.querySelector('.rail-btn[data-view="liked"]'), dest: 'liked' },
]) {
  if (!el) continue;
  let navTimer = null;
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    el.classList.add('drop-ready');
    if (!navTimer && view.type !== dest) navTimer = setTimeout(() => { setView(dest); navTimer = null; }, 450);
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop-ready'));
  el.addEventListener('dragend', () => { el.classList.remove('drop-ready'); });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('drop-ready');
    if (navTimer) { clearTimeout(navTimer); navTimer = null; }
    const track = parseTrackDrag(e);
    if (!track) return;
    if (dest === 'liked') {
      if (!isLiked(track.id)) { toggleLike(track); setStatus(`Added “${trunc(track.title, 30)}” to ${LIKED}.`); }
      else setStatus(`“${trunc(track.title, 30)}” is already in ${LIKED}.`);
    } else {
      setStatus('Now drop it on a playlist card below.');
    }
  });
}

// ---------- queue ----------
function renderQueueView() {
  const total = queue.reduce((acc, t) => acc + (Number(t.duration) || 0), 0);
  queueCount.textContent = queue.length
    ? `· ${queue.length} ${queue.length === 1 ? 'track' : 'tracks'}${total ? ' · ' + fmtTotal(total) : ''}`
    : '';
  renderQueueNow();
  renderTrackList(queueList, queue, { removable: true, reorderable: true });
  if (!queue.length) {
    emptyState(queueList, 'Anything you play lands here — search for a song, or start a playlist and it will fill up.', {
      title: 'Your queue is empty',
      icon: 'queue',
      action: 'Search songs',
      onAction: focusSearch,
    });
  }
}

// pinned card above the list so the current song never scrolls away
function renderQueueNow() {
  const box = $('queue-now');
  if (!box) return;
  const track = queue[current];
  box.textContent = '';
  if (!track) { box.hidden = true; box.classList.remove('paused'); return; }
  box.hidden = false;
  box.classList.toggle('paused', audio.paused);

  const img = document.createElement('img');
  img.src = artFor(track);
  img.alt = '';
  const meta = document.createElement('div');
  meta.className = 'qn-meta';
  const label = document.createElement('div');
  label.className = 'qn-label';
  label.textContent = audio.paused ? 'Paused' : 'Now playing';
  const title = document.createElement('div');
  title.className = 'qn-title';
  title.textContent = track.title;
  const sub = document.createElement('div');
  sub.className = 'qn-sub';
  sub.textContent = track.channel;

  const eq = document.createElement('div');
  eq.className = 'eq';
  eq.innerHTML = '<i></i><i></i><i></i>';

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'qn-toggle';
  toggle.title = audio.paused ? 'Resume' : 'Pause';
  toggle.innerHTML = icon(audio.paused ? 'play' : 'pause');
  toggle.addEventListener('click', togglePlay);

  meta.append(label, title, sub);
  box.append(img, meta, eq, toggle);
}

onAudio('play', () => { if (view.type === 'queue') renderQueueNow(); });
onAudio('pause', () => { if (view.type === 'queue') renderQueueNow(); });

// total length like "1h 12m" / "43 min"
function fmtTotal(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m} min`;
}

// scroll the view to whatever is playing right now
$('queue-jump-btn').addEventListener('click', () => {
  if (!queue.length) { setStatus('Queue is empty.'); return; }
  const row = queueList.querySelector('.track.playing') || queueList.querySelector('.track');
  if (!row) return;
  row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  row.classList.add('pulse');
  setTimeout(() => row.classList.remove('pulse'), 1300);
});

// playback helpers
function playTrack(track) {
  let i = queue.findIndex(t => t.id === track.id);
  if (i === -1) {
    queue.push({ ...track });
    i = queue.length - 1;
  }
  playIndex(i);
}

function addToQueue(track) {
  if (queue.some(t => t.id === track.id)) {
    setStatus(`“${track.title}” is already in the queue.`);
    return;
  }
  queue.push({ ...track });
  setStatus(`Added “${track.title}” to the queue.`);
  if (view.type === 'queue') renderQueueView();
  refreshUpNext();
  saveState();
}

// shuffle the current queue (keeps the playing song first)
function shuffleQueue() {
  if (queue.length < 2) { setStatus('Queue is too short to shuffle.'); return; }
  const playingTrack = queue[current];
  const rest = queue.filter((_, i) => i !== current);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  queue = playingTrack ? [playingTrack, ...rest] : rest;
  current = playingTrack ? 0 : -1;
  saveState();
  if (view.type === 'queue') renderQueueView();
  refreshUpNext();
  setStatus('Queue shuffled.');
}
$('queue-shuffle-btn').addEventListener('click', shuffleQueue);
btnShuffle.addEventListener('click', shuffleQueue);

// settings page (rail bottom button)
$('rail-settings').addEventListener('click', () => setView('settings'));
$('logo').addEventListener('click', () => setView('home'));

if (railPlAdd) {
  railPlAdd.addEventListener('click', () => {
    setView('playlists');
    requestAnimationFrame(() => plNewBtn.click());
  });
}

// collapsed-rail tooltips (kept outside #rail-playlists so the scroll area can't clip them)
let railTipTimer = 0;
function hideRailTip() {
  if (!railTip) return;
  clearTimeout(railTipTimer);
  railTipTimer = 0;
  railTip.classList.remove('show');
}
function showRailTip(target, delay = 220) {
  if (!railTip || !target || document.body.classList.contains('rail-expanded')) {
    hideRailTip();
    return;
  }
  const text = target.dataset.tip;
  if (!text) return;
  clearTimeout(railTipTimer);
  railTipTimer = setTimeout(() => {
    if (!target.isConnected || document.body.classList.contains('rail-expanded')) return;
    const box = target.getBoundingClientRect();
    if (!box.width) return;
    const railBox = railEl ? railEl.getBoundingClientRect() : null;
    railTip.textContent = text;
    railTip.style.left = Math.round(Math.max(box.right + 10, railBox ? railBox.right + 8 : 0)) + 'px';
    railTip.style.top = Math.round(box.top + box.height / 2) + 'px';
    railTip.classList.add('show');
  }, delay);
}
const railEl = $('rail');
if (railEl) {
  const tipTarget = (event) => (event.target instanceof Element ? event.target.closest('[data-tip]') : null);
  railEl.addEventListener('pointerover', (event) => {
    const target = tipTarget(event);
    if (!target || !railEl.contains(target) || target.contains(event.relatedTarget)) return;
    showRailTip(target);
  });
  railEl.addEventListener('pointerout', (event) => {
    const target = tipTarget(event);
    if (!target || !railEl.contains(target) || target.contains(event.relatedTarget)) return;
    hideRailTip();
  });
  railEl.addEventListener('pointerleave', hideRailTip);
  railEl.addEventListener('focusin', (event) => {
    const target = tipTarget(event);
    if (target) showRailTip(target, 0);
  });
  railEl.addEventListener('focusout', (event) => {
    if (tipTarget(event)) hideRailTip();
  });
}
window.addEventListener('resize', hideRailTip);
window.addEventListener('scroll', hideRailTip, true);
window.addEventListener('blur', hideRailTip);

// expand / collapse the sidebar
function applyRail() {
  const wide = localStorage.getItem('openwave:rail') === 'wide';
  document.body.classList.toggle('rail-expanded', wide);
  hideRailTip();
  const btn = $('rail-expand');
  if (btn) {
    const label = wide ? 'Collapse sidebar' : 'Expand sidebar';
    btn.dataset.tip = label;
    btn.setAttribute('aria-label', label);
  }
}
$('rail-expand').addEventListener('click', () => {
  const wide = document.body.classList.toggle('rail-expanded');
  localStorage.setItem('openwave:rail', wide ? 'wide' : 'slim');
  applyRail();
});

// ---------- settings page logic ----------
function renderSettings() {
  // theme segmented control
  for (const b of document.querySelectorAll('#theme-seg button')) {
    b.classList.toggle('active', (settings.theme || 'dark') === b.dataset.theme);
  }
  // roundness segmented control
  for (const b of document.querySelectorAll('#round-seg button')) {
    b.classList.toggle('active', (settings.roundness || 'default') === b.dataset.round);
  }
  // interface scale segmented control
  for (const b of document.querySelectorAll('#scale-seg button')) {
    b.classList.toggle('active', Math.abs((Number(settings.scale) || 1) - Number(b.dataset.scale)) < 0.001);
  }
  // track transition segmented control
  for (const b of document.querySelectorAll('#crossfade-seg button')) {
    b.classList.toggle('active', Number(settings.crossfade) === Number(b.dataset.crossfade));
  }
  const sw = $('accent-swatches');
  sw.textContent = '';
  for (const c of ACCENT_PRESETS) {
    const b = document.createElement('button');
    b.className = 'swatch' + (settings.accent.toLowerCase() === c ? ' active' : '');
    b.style.background = c;
    b.title = c;
    b.addEventListener('click', () => {
      settings.accent = c;
      saveSettings();
      applySettings();
      renderSettings();
    });
    sw.append(b);
  }
  $('accent-custom').value = /^#[0-9a-f]{6}$/i.test(settings.accent) ? settings.accent : '#a5a6f6';
  $('set-autoplay').checked = settings.autoplayNext;
  $('set-ambient').checked = settings.ambient;

  // Discord Rich Presence
  const discordToggle = $('set-discord');
  if (discordToggle) discordToggle.checked = !!settings.discord;
  const discordId = $('discord-client-id');
  if (discordId && document.activeElement !== discordId) discordId.value = settings.discordClientId || '';
  const discordWrap = $('discord-client-wrap');
  if (discordWrap) discordWrap.hidden = discordBuiltIn;

  // YouTube cookies preference
  const cookieSelect = $('cookie-select');
  const saved = localStorage.getItem('openwave:ytcookies');
  if (saved) cookieSelect.value = saved;
  window.api.getYtCookies().then((v) => {
    if (v) { cookieSelect.value = v; localStorage.setItem('openwave:ytcookies', v); }
  });
}

for (const btn of document.querySelectorAll('.set-nav')) {
  btn.addEventListener('click', () => {
    for (const b of document.querySelectorAll('.set-nav')) b.classList.toggle('active', b === btn);
    for (const p of document.querySelectorAll('.set-pane')) p.hidden = p.id !== `pane-${btn.dataset.pane}`;
  });
}

function openSettingsPane(pane = 'playback') {
  setView('settings');
  document.querySelector(`.set-nav[data-pane="${pane}"]`)?.click();
}

$('accent-custom').addEventListener('input', (e) => {
  const c = e.target.value;
  if (!/^#[0-9a-f]{6}$/i.test(c)) return;
  settings.accent = c;
  saveSettings();
  applySettings();
  renderSettings();
});

$('set-autoplay').addEventListener('change', (e) => {
  settings.autoplayNext = e.target.checked;
  saveSettings();
  setStatus(settings.autoplayNext ? 'Autoplay enabled.' : 'Playback will stop after the last song.');
});

$('set-ambient').addEventListener('change', (e) => {
  settings.ambient = e.target.checked;
  saveSettings();
  applySettings();
  setStatus(settings.ambient ? 'Ambient artwork tint on.' : 'Ambient artwork tint off.');
});

function saveDiscordId() {
  const input = $('discord-client-id');
  const id = (input?.value || '').trim();
  if (!/^\d{17,20}$/.test(id)) {
    updateDiscordStatus({ state: 'error', detail: 'That doesn’t look like a Discord Application ID.' });
    setStatus('That doesn’t look like a Discord Application ID.');
    input?.focus();
    return;
  }
  settings.discordClientId = id;
  saveSettings();
  applyDiscordSettings();
  setStatus('Discord Application ID saved.');
}

$('set-discord').addEventListener('change', (e) => {
  settings.discord = e.target.checked;
  saveSettings();
  applyDiscordSettings();
  if (settings.discord && !discordBuiltIn && !/^\d{17,20}$/.test(settings.discordClientId || '')) {
    setStatus('Add a Discord Application ID to turn this on.');
    $('discord-client-id')?.focus();
  } else {
    setStatus(settings.discord ? 'Discord Rich Presence on.' : 'Discord Rich Presence off.');
  }
});

$('btn-discord-save')?.addEventListener('click', saveDiscordId);
$('discord-client-id')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); saveDiscordId(); }
});
$('discord-dev-link')?.addEventListener('click', () => {
  window.api.openExternal('https://discord.com/developers/applications');
});

$('cookie-select').addEventListener('change', async (e) => {
  const v = e.target.value;
  localStorage.setItem('openwave:ytcookies', v);
  await window.api.setYtCookies(v);
  setStatus(v === 'none'
    ? 'YouTube cookies disabled.'
    : `Using YouTube session from ${v}. Close ${v} fully first if it still fails.`);
});

for (const b of document.querySelectorAll('#theme-seg button')) {
  b.addEventListener('click', () => {
    settings.theme = b.dataset.theme;
    saveSettings();
    applySettings();
    renderSettings();
    setStatus(settings.theme === 'light' ? 'Light mode on ☀' : settings.theme === 'oled' ? 'OLED mode on — enjoy the blacks.' : 'Dark mode on ☾');
  });
}

for (const b of document.querySelectorAll('#round-seg button')) {
  b.addEventListener('click', () => {
    settings.roundness = b.dataset.round;
    saveSettings();
    applySettings();
    renderSettings();
  });
}

for (const b of document.querySelectorAll('#scale-seg button')) {
  b.addEventListener('click', () => {
    settings.scale = Number(b.dataset.scale);
    saveSettings();
    applySettings();
    renderSettings();
    setStatus(`Interface scale set to ${Math.round(settings.scale * 100)}%.`);
  });
}

for (const b of document.querySelectorAll('#crossfade-seg button')) {
  b.addEventListener('click', () => {
    settings.crossfade = Number(b.dataset.crossfade);
    saveSettings();
    applySettings();
    renderSettings();
    cancelCrossfade();
    prepareNextDeck();
    setStatus(settings.crossfade
      ? `Crossfade set to ${settings.crossfade} seconds.`
      : 'Gapless playback on.');
  });
}

async function refreshYtdlpStatus() {
  if (!ytdlpStatus) return;
  ytdlpStatus.textContent = 'Checking…';
  try {
    const status = await window.api.getYtdlpStatus();
    const where = status.source === 'downloaded' ? 'downloaded'
      : status.source === 'bundled' ? 'bundled' : status.source === 'custom' ? 'custom path' : 'system';
    ytdlpStatus.textContent = status.ok
      ? `${status.version || 'unknown version'} · ${where}`
      : `Not working · ${where}`;
    ytdlpStatus.title = status.path || '';
  } catch {
    ytdlpStatus.textContent = 'Could not check yt-dlp';
  }
}

if (window.api.onYtdlpProgress) {
  window.api.onYtdlpProgress((p) => {
    if (!ytdlpProgress || ytdlpProgress.hidden) return;
    ytdlpProgress.textContent = p.percent != null
      ? `Downloading yt-dlp… ${p.percent}%`
      : `Downloading yt-dlp… ${(p.received / 1048576).toFixed(1)} MB`;
  });
}

if (ytdlpUpdateBtn) {
  ytdlpUpdateBtn.addEventListener('click', async () => {
    ytdlpUpdateBtn.disabled = true;
    ytdlpProgress.hidden = false;
    ytdlpProgress.textContent = 'Downloading yt-dlp…';
    try {
      const result = await window.api.updateYtdlp();
      ytdlpProgress.textContent = 'Up to date. New downloads will use this build.';
      setStatus(`yt-dlp updated${result.version ? ` to ${result.version}` : ''}.`);
      await refreshYtdlpStatus();
    } catch (err) {
      ytdlpProgress.textContent = String(err.message || err);
      setStatus('yt-dlp update failed.', true, { label: 'Open Playback', run: () => openSettingsPane('playback') });
    } finally {
      ytdlpUpdateBtn.disabled = false;
    }
  });
}

// storage clears — two clicks to confirm, then wipe
for (const btn of document.querySelectorAll('[data-clear]')) {
  const orig = btn.textContent;
  btn.addEventListener('click', () => {
    if (!btn.classList.contains('armed')) {
      btn.classList.add('armed');
      btn.textContent = 'Sure?';
      setTimeout(() => { btn.classList.remove('armed'); btn.textContent = orig; }, 3000);
      return;
    }
    const what = btn.dataset.clear;
    if (what === 'recent') {
      recentlyPlayed = [];
      saveRecent();
    } else if (what === 'liked') {
      likedSongs = [];
      saveLiked();
      refreshHearts();
      refreshNpLike();
    } else if (what === 'playlists') {
      playlists = [];
      savePlaylists();
    } else if (what === 'all') {
      stopPlayback();
      for (const k of ['openwave:state', 'openwave:playlists', 'openwave:liked', 'openwave:recent', 'openwave:volume', 'openwave:settings', 'openwave:localfolders', 'openwave:localtracks', 'openwave:resume', 'openwave:searchhistory', 'openwave:onboarded', 'openwave:onboarding']) {
        localStorage.removeItem(k);
      }
      location.reload();
      return;
    }
    btn.classList.remove('armed');
    btn.textContent = orig;
    renderView();
    setStatus('Done.');
  });
}

// window controls (top bar buttons)
$('btn-minimize').addEventListener('click', () => window.api.windowControls.minimize());
$('btn-close').addEventListener('click', () => window.api.windowControls.close());
$('btn-maximize').addEventListener('click', () => window.api.windowControls.maximize());
// the window surface is rounded; drop the radius while maximized
window.api.windowControls.onMaximized?.((isMaximized) => {
  document.body.classList.toggle('maximized', isMaximized);
});
// On Linux nothing maximizes a frameless drag region, so do it here.
// Windows/macOS already handle it at the native caption level — hooking it
// there too would maximize and immediately restore on a double-click.
if (window.api.platform === 'linux') {
  $('topbar').addEventListener('dblclick', (e) => {
    if (e.target.closest('button, input, form, a')) return;
    window.api.windowControls.maximize();
  });
}

// playlists overview: create empty playlist
$('pl-new-btn').addEventListener('click', () => {
  plNewForm.hidden = false;
  plNewName.focus();
});
$('pl-new-cancel').addEventListener('click', () => {
  plNewForm.hidden = true;
  plNewName.value = '';
});
plNewForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = plNewName.value.trim();
  if (!name || name === LIKED) return;
  if (playlists.some(p => p.name === name)) {
    setStatus(`A playlist called “${name}” already exists.`);
    return;
  }
  playlists.push({ name, tracks: [] });
  savePlaylists();
  plNewForm.hidden = true;
  plNewName.value = '';
  setView('playlist', name);
});
// ---------- context menu ----------
function ctxItem(label, onClick, iconName = '', iconSvg = '') {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'ctx-item';
  const i = document.createElement('span');
  i.className = 'ci-icon';
  i.innerHTML = iconSvg || (iconName ? icon(iconName) : '');
  const span = document.createElement('span');
  span.textContent = label;
  el.append(i, span);
  if (onClick) el.addEventListener('click', onClick);
  return el;
}

function ctxSep() {
  const el = document.createElement('div');
  el.className = 'ctx-sep';
  return el;
}

function ctxDim(label) {
  const el = ctxItem(label, null);
  el.classList.add('dim');
  el.disabled = true;
  return el;
}

function closeCtxMenu() {
  ctxmenu.hidden = true;
  ctxmenu.textContent = '';
}

function openCtxMenu(x, y, track) {
  closeCtxMenu();

  ctxmenu.append(ctxItem('Play now', () => playTrack(track), 'play'));
  ctxmenu.append(ctxItem('Play next', () => {
    if (!queue.some(t => t.id === track.id)) {
      queue.splice(current + 1, 0, { ...track });
    } else {
      // already queued: move it to right after the current song
      const i = queue.findIndex(t => t.id === track.id);
      const [t] = queue.splice(i, 1);
      queue.splice(Math.max(current + (i <= current ? 1 : 0), 0), 0, t);
    }
    saveState();
    if (view.type === 'queue') renderQueueView();
    setStatus(`“${track.title}” plays next.`);
  }, 'plus'));
  ctxmenu.append(ctxItem('Add to queue', () => addToQueue(track), 'plus'));

  const currentPlaylist = view.type === 'playlist'
    ? playlists.find(p => p.name === view.name) : null;
  const inCurrentPlaylist = currentPlaylist
    && currentPlaylist.tracks.some(t => t.id === track.id);

  if (inCurrentPlaylist) {
    ctxmenu.append(ctxSep());
    ctxmenu.append(ctxItem('Remove from playlist', () => {
      removeFromPlaylist(currentPlaylist, track);
      closeCtxMenu();
    }, 'minus'));
  }

  ctxmenu.append(ctxSep());
  ctxmenu.append(ctxDim('Add to playlist'));

  ctxmenu.append(ctxItem(
    isLiked(track.id) ? `Remove from ${LIKED}` : LIKED,
    () => toggleLike(track),
    '',
    icon(isLiked(track.id) ? 'heart' : 'heartO')
  ));
  for (const pl of playlists) {
    if (pl === currentPlaylist) continue;
    ctxmenu.append(ctxItem(pl.name, () => {
      pl.tracks.push({ ...track });
      savePlaylists();
      renderView();
      setStatus(`Added “${track.title}” to “${pl.name}”.`);
    }, 'note'));
  }
  ctxmenu.append(ctxItem('New playlist…', () => showCtxNewPlaylist(track), 'plus'));

  ctxmenu.style.left = '-9999px';
  ctxmenu.style.top = '0';
  ctxmenu.hidden = false;
  const r = ctxmenu.getBoundingClientRect();
  if (x + r.width > innerWidth - 8) x = innerWidth - r.width - 8;
  if (y + r.height > innerHeight - 8) y = innerHeight - r.height - 8;
  ctxmenu.style.left = `${x}px`;
  ctxmenu.style.top = `${y}px`;
  ctxmenu.querySelector('.ctx-item:not(:disabled)')?.focus({ preventScroll: true });
}

ctxmenu.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  const items = [...ctxmenu.querySelectorAll('.ctx-item:not(:disabled)')];
  if (!items.length) return;
  const at = items.indexOf(document.activeElement);
  let next = null;
  if (e.key === 'ArrowDown') next = items[(at + 1) % items.length];
  else if (e.key === 'ArrowUp') next = items[(at - 1 + items.length) % items.length];
  else if (e.key === 'Home') next = items[0];
  else if (e.key === 'End') next = items[items.length - 1];
  else if (e.key === 'Escape') { closeCtxMenu(); return; }
  if (!next) return;
  e.preventDefault();
  e.stopPropagation();
  next.focus();
});

function openPlaylistCtxMenu(x, y, pl) {
  closeCtxMenu();
  ctxmenu.append(ctxItem('Open', () => setView('playlist', pl.name), 'note'));
  ctxmenu.append(ctxItem('Edit name / image', () => openPlaylistEditor(pl.name), 'note'));
  ctxmenu.append(ctxItem('Play all', () => {
    if (!pl.tracks.length) { setStatus('This playlist is empty.'); return; }
    queue = pl.tracks.map(t => ({ ...t }));
    current = -1;
    saveState();
    setView('queue');
    playIndex(0);
  }, 'play'));
  ctxmenu.append(ctxSep());
  ctxmenu.append(ctxItem('Delete playlist', () => {
    playlists = playlists.filter(p => p !== pl);
    savePlaylists();
    if (view.type === 'playlist' && view.name === pl.name) setView('playlists');
    else renderView();
    setStatus(`Deleted “${pl.name}”.`);
  }, 'x'));

  ctxmenu.style.left = '-9999px';
  ctxmenu.style.top = '0';
  ctxmenu.hidden = false;
  const r = ctxmenu.getBoundingClientRect();
  if (x + r.width > innerWidth - 8) x = innerWidth - r.width - 8;
  if (y + r.height > innerHeight - 8) y = innerHeight - r.height - 8;
  ctxmenu.style.left = `${x}px`;
  ctxmenu.style.top = `${y}px`;
  ctxmenu.querySelector('.ctx-item:not(:disabled)')?.focus({ preventScroll: true });
}

function showCtxNewPlaylist(track) {
  closeCtxMenu();
  ctxmenu.hidden = false;
  ctxmenu.style.left = `${innerWidth / 2 - 130}px`;
  ctxmenu.style.top = `${innerHeight / 3}px`;

  const row = document.createElement('div');
  row.id = 'ctx-input-row';
  const input = document.createElement('input');
  input.id = 'ctx-input';
  input.placeholder = 'Playlist name…';
  input.maxLength = 40;
  const ok = document.createElement('button');
  ok.textContent = 'Create';
  ok.addEventListener('click', () => {
    const name = input.value.trim();
    if (!name || name === LIKED) return;
    let pl = playlists.find(p => p.name === name);
    if (!pl) {
      pl = { name, tracks: [] };
      playlists.push(pl);
    }
    pl.tracks.push({ ...track });
    savePlaylists();
    renderView();
    closeCtxMenu();
    setStatus(`Added “${track.title}” to “${name}”.`);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); ok.click(); }
  });
  row.append(input, ok);
  ctxmenu.append(row);
  input.focus();
}

document.addEventListener('click', closeCtxMenu);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeCtxMenu();
    if (!plEditOverlay.hidden) closePlaylistEditor();
    if (typeof npExpand !== 'undefined' && !npExpand.hidden) closeNpExpand();
    closeKbdOverlay();
  }
});
window.addEventListener('blur', closeCtxMenu);

// ---------- playlist editor ----------
let editingPlaylist = null;
let pendingCover = null;

function openPlaylistEditor(name) {
  const pl = playlists.find(p => p.name === name);
  if (!pl) return;
  editingPlaylist = pl;
  pendingCover = pl.cover || null;
  plEditName.value = pl.name;
  updateCoverPreview();
  rememberDialogFocus(plEditOverlay);
  plEditOverlay.hidden = false;
  focusDialog(plEditOverlay, plEditName);
}

function closePlaylistEditor() {
  plEditOverlay.hidden = true;
  editingPlaylist = null;
  pendingCover = null;
  plEditFile.value = '';
  restoreDialogFocus(plEditOverlay);
}

function updateCoverPreview() {
  if (pendingCover) {
    plEditCoverImg.src = pendingCover;
    plEditCoverImg.hidden = false;
    plEditCoverPh.hidden = true;
    plEditCoverRemove.hidden = false;
  } else {
    plEditCoverImg.hidden = true;
    plEditCoverPh.hidden = false;
    plEditCoverRemove.hidden = true;
  }
}

plEditBtn.addEventListener('click', () => openPlaylistEditor(view.name));
plEditCancel.addEventListener('click', closePlaylistEditor);

plEditCoverBtn.addEventListener('click', () => plEditFile.click());
plEditCoverRemove.addEventListener('click', () => {
  pendingCover = null;
  updateCoverPreview();
});

// pick an image, downscale it so it stays small in storage, preview it
plEditFile.addEventListener('change', () => {
  const file = plEditFile.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const max = 400; // plenty for a cover, tiny in storage
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      pendingCover = canvas.toDataURL('image/jpeg', 0.85);
      updateCoverPreview();
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
  plEditFile.value = '';
});

plEditSave.addEventListener('click', () => {
  if (!editingPlaylist) return;
  const newName = plEditName.value.trim();
  if (!newName || newName === LIKED) return;
  if (newName !== editingPlaylist.name && playlists.some(p => p.name === newName)) {
    setStatus(`A playlist called “${newName}” already exists.`);
    return;
  }
  editingPlaylist.name = newName;
  if (pendingCover) editingPlaylist.cover = pendingCover;
  else delete editingPlaylist.cover;
  savePlaylists();
  const wasOpen = view.type === 'playlist' && view.name === editingPlaylist.name;
  closePlaylistEditor();
  if (wasOpen) {
    view.name = newName;
    renderView();
  } else {
    renderView();
  }
  renderHomeTiles();
  setStatus('Playlist updated.');
});

// click on the dark backdrop also closes the editor
plEditOverlay.addEventListener('mousedown', (e) => {
  if (e.target === plEditOverlay) closePlaylistEditor();
});

// ---------- playlist view ----------
function markPlaylistPlayed(pl) {
  pl.lastPlayed = Date.now();
  savePlaylists();
}

function renderPlaylistView() {
  const pl = playlists.find(p => p.name === view.name);
  if (!pl) { setView('home'); return; }
  plTitle.textContent = pl.name;
  plCount.textContent = pl.tracks.length ? `· ${pl.tracks.length}` : '';
  renderTrackList(playlistViewList, pl.tracks.map(t => ({ ...t })), {
    onPlay: (track) => {
      markPlaylistPlayed(pl);
      playTrack(track);
    },
    removable: true,
    removeTitle: 'Remove from playlist',
    removeIcon: 'minus',
    onRemove: (track) => removeFromPlaylist(pl, track),
    reorderable: true,
    onReorder: (from, to) => {
      const target = playlists.find(p => p.name === view.name);
      if (!target) return;
      const [moved] = target.tracks.splice(from, 1);
      target.tracks.splice(to, 0, moved);
      savePlaylists();
      renderPlaylistView();
    },
  });
  if (!pl.tracks.length) {
    emptyState(playlistViewList, 'Use search to find something, then right-click it to add it here.', {
      title: 'This playlist is empty',
      icon: 'note',
      action: 'Find songs',
      onAction: focusSearch,
    });
  }
}

$('pl-playall').addEventListener('click', () => {
  const pl = playlists.find(p => p.name === view.name);
  if (!pl || !pl.tracks.length) { setStatus('This playlist is empty.'); return; }
  markPlaylistPlayed(pl);
  queue = pl.tracks.map(t => ({ ...t }));
  current = -1;
  saveState();
  setView('queue');
  playIndex(0);
});

// liked play all
$('liked-playall').addEventListener('click', () => {
  if (!likedSongs.length) { setStatus('No liked songs yet.'); return; }
  queue = likedSongs.map(t => ({ ...t }));
  current = -1;
  saveState();
  setView('queue');
  playIndex(0);
});

// recently played: See all -> full history view
recentSeeAll.addEventListener('click', () => {
  setView('history');
  requestAnimationFrame(() => historyBack.focus());
});
historyBack.addEventListener('click', () => {
  setView('home');
  requestAnimationFrame(() => recentSeeAll.focus());
});
historyPlayAll.addEventListener('click', () => {
  if (!recentlyPlayed.length) { setStatus('Nothing in your history yet.'); return; }
  queue = recentlyPlayed.map(t => ({ ...t }));
  current = -1;
  saveState();
  setView('queue');
  playIndex(0);
});

// ---------- local files view ----------
function folderLabel(folder) {
  return folder.split(/[\\/]/).filter(Boolean).pop() || folder;
}

async function chooseLocalFolder() {
  const fromWelcome = view.type === 'welcome';
  const onboardBtn = $('onboard-folder');
  if (fromWelcome && onboardBtn) onboardBtn.disabled = true;
  try {
    const folder = await window.api.pickLocalFolder();
    if (!folder) return;
    if (!localFolders.includes(folder)) localFolders.push(folder);
    saveLocal();
    if (fromWelcome) renderOnboardingFolder();
    else if (view.type !== 'local') setView('local');
    else renderLocalView();
    await rescanLocal();
    if (fromWelcome) renderOnboardingFolder();
  } catch (err) {
    setStatus(`Couldn't add that folder: ${err.message}`, true, { label: 'Try again', run: chooseLocalFolder });
  } finally {
    if (onboardBtn) onboardBtn.disabled = false;
  }
}

async function rescanLocal() {
  if (localScanning) return;
  if (!localFolders.length) {
    setStatus('Add a folder first.');
    return;
  }
  localScanning = true;
  localRescan.disabled = true;
  localAdd.disabled = true;
  setStatus('Scanning local music…', true);
  if (view.type === 'welcome') renderOnboardingFolder();
  try {
    const result = await window.api.scanLocal(localFolders);
    localTracks = Array.isArray(result.tracks) ? result.tracks : [];
    saveLocal();
    if (view.type === 'local') renderLocalView();
    else if (view.type === 'welcome') renderOnboardingFolder();
    setStatus(`Found ${localTracks.length} track${localTracks.length === 1 ? '' : 's'}${result.truncated ? ' (first 5,000)' : ''}.`);
  } catch (err) {
    setStatus(`Local scan failed: ${err.message}`, true, { label: 'Retry scan', run: rescanLocal });
  } finally {
    localScanning = false;
    localRescan.disabled = false;
    localAdd.disabled = false;
    if (view.type === 'welcome') renderOnboardingFolder();
  }
}

function renderLocalView() {
  localCount.textContent = localTracks.length ? `· ${localTracks.length}` : '';
  localFoldersEl.textContent = '';
  for (const folder of localFolders) {
    const chip = document.createElement('div');
    chip.className = 'local-folder';
    const label = document.createElement('span');
    label.textContent = folderLabel(folder);
    label.title = folder;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.title = 'Remove folder';
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      localFolders = localFolders.filter(f => f !== folder);
      saveLocal();
      if (localFolders.length) rescanLocal();
      else {
        localTracks = [];
        saveLocal();
        renderLocalView();
      }
    });
    chip.append(label, remove);
    localFoldersEl.append(chip);
  }

  localList.textContent = '';
  renderTrackList(localList, localTracks, {});
  if (!localTracks.length) {
    emptyState(localList, localFolders.length
      ? 'No supported audio files turned up in that folder yet. Rescan after adding music.'
      : 'Add a folder of MP3, FLAC, M4A, OGG, OPUS or WAV files and OpenWave will index it here. Nothing is uploaded anywhere.', {
      title: 'Your music, offline',
      icon: 'note',
      action: localFolders.length ? 'Rescan folders' : 'Add folder',
      onAction: localFolders.length ? rescanLocal : chooseLocalFolder,
    });
  }
}

localAdd.addEventListener('click', chooseLocalFolder);
localRescan.addEventListener('click', rescanLocal);
localPlayall.addEventListener('click', () => {
  if (!localTracks.length) { setStatus('No local tracks yet — add a folder first.'); return; }
  queue = localTracks.map(t => ({ ...t }));
  current = -1;
  saveState();
  setView('queue');
  playIndex(0);
});

// ---------- queue view actions ----------
clearQueueBtn.addEventListener('click', () => {
  stopPlayback();
  queue = [];
  current = -1;
  localStorage.removeItem('openwave:resume');
  saveState();
  updatePlayerIdle();
  renderQueueView();
  highlightPlaying();
  refreshUpNext();
});

queueSaveBtn.addEventListener('click', () => {
  if (!queue.length) {
    setStatus('Queue is empty — add some songs first.');
    return;
  }
  queueSaveForm.hidden = false;
  queueSaveName.focus();
});

queueSaveCancel.addEventListener('click', () => {
  queueSaveForm.hidden = true;
  queueSaveName.value = '';
});

queueSaveForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = queueSaveName.value.trim();
  if (!name || name === LIKED) return;
  const existing = playlists.findIndex(p => p.name === name);
  const snapshot = queue.map(t => ({ ...t }));
  if (existing !== -1) {
    playlists[existing].tracks = snapshot;
  } else {
    playlists.push({ name, tracks: snapshot });
  }
  savePlaylists();
  renderView();
  queueSaveForm.hidden = true;
  queueSaveName.value = '';
  setStatus(`Playlist “${name}” saved.`);
});

function getResume() {
  try { return JSON.parse(localStorage.getItem('openwave:resume')); } catch { return null; }
}

// ---------- playback ----------
let playSeq = 0;
let prepared = null; // { index, track, deck, src }
let crossfade = null; // { old, next, index, started, duration, master }
let mprisSentAt = 0;

function idleDeck() { return audio === deckA ? deckB : deckA; }

function clearDeck(deck) {
  if (!deck || deck === audio) return;
  try { deck.pause(); } catch { /* ignore */ }
  deck.removeAttribute('src');
  try { deck.load(); } catch { /* ignore */ }
  deck.volume = masterVolume;
}

function endNextIndex() {
  if (!settings.autoplayNext || repeatMode === 'one') return null;
  if (current + 1 < queue.length) return current + 1;
  return repeatMode === 'all' ? 0 : null;
}

function updateNowPlaying(track) {
  if (!track) return;
  npTitle.textContent = track.title;
  setPlayerArtist(npChannel, track);
  npThumb.onerror = () => { npThumb.onerror = null; npThumb.src = LOCAL_ART; };
  npThumb.src = artFor(track);
  npThumb.hidden = false;
  miniThumb.src = artFor(track);
  miniTitle.textContent = track.title;
  setPlayerArtist(miniChannel, track);
  updateArtTint(track);
  document.title = `${track.title} · ${track.channel} — OpenWave`;
  btnPlay.innerHTML = icon(audio.paused ? 'play' : 'pause');
  refreshNpLike();
  highlightPlaying();
  if (view.type === 'queue') renderQueueView();
  refreshUpNext();
  if (!npExpand.hidden) fillNpExpand();
  updateMiniPlayIcon();
  syncMpris(true);
}

// Prepare the next song on the idle deck. This is what makes both gapless
// switches and crossfades possible without a network hiccup at the boundary.
async function prepareNextDeck(seq = playSeq) {
  if (crossfade) return;
  const nextIndex = endNextIndex();
  if (nextIndex == null) { prepared = null; return; }
  const track = queue[nextIndex];
  if (!track) { prepared = null; return; }
  const deck = idleDeck();
  if (prepared && prepared.index === nextIndex && prepared.deck === deck) return;

  prepared = null;
  try {
    const src = track.source === 'local' ? track.url : await window.api.resolveStream(track);
    if (seq !== playSeq || crossfade || nextIndex !== endNextIndex() || deck !== idleDeck()) return;
    deck.src = src;
    try { deck.load(); } catch { /* ignore */ }
    prepared = { index: nextIndex, track, deck, src };
  } catch {
    prepared = null;
  }
}

// Gapless hand-off: the next deck is already buffered at 0:00.
function swapToPrepared() {
  if (!prepared) return false;
  const p = prepared;
  if (p.index !== endNextIndex() || p.deck !== idleDeck()) { prepared = null; return false; }
  const old = audio;
  prepared = null;
  audio = p.deck;
  current = p.index;
  pendingSeek = null;
  old.pause();
  old.removeAttribute('src');
  try { old.load(); } catch { /* ignore */ }
  old.volume = masterVolume;
  audio.volume = masterVolume;
  audio.play().catch(() => {});
  saveState();
  pushRecent(p.track);
  updateNowPlaying(p.track);
  prepareNextDeck(++playSeq);
  syncDiscord(true);
  return true;
}

function startCrossfade() {
  if (crossfade || !prepared || !(settings.crossfade > 0)) return false;
  const p = prepared;
  if (p.index !== endNextIndex() || !p.deck.src) return false;
  prepared = null;
  const next = p.deck;
  next.volume = 0;
  next.play().then(() => {
    if (crossfade && crossfade.next === next) {
      crossfade.started = performance.now();
    }
  }).catch(() => { if (crossfade?.next === next) cancelCrossfade(); });
  crossfade = {
    old: audio,
    next,
    index: p.index,
    started: performance.now(),
    duration: Math.max(250, settings.crossfade * 1000),
    master: masterVolume,
  };
  return true;
}

function tickCrossfade() {
  if (!crossfade) return;
  const t = Math.min(1, (performance.now() - crossfade.started) / crossfade.duration);
  crossfade.old.volume = Math.max(0, crossfade.master * (1 - t));
  crossfade.next.volume = Math.min(1, crossfade.master * t);
  if (t >= 1) finishCrossfade();
}

function finishCrossfade() {
  if (!crossfade) return;
  const c = crossfade;
  crossfade = null;
  const old = audio;
  audio = c.next;
  audio.volume = masterVolume;
  old.pause();
  old.removeAttribute('src');
  try { old.load(); } catch { /* ignore */ }
  old.volume = masterVolume;
  current = c.index;
  pendingSeek = null;
  saveState();
  pushRecent(queue[current]);
  updateNowPlaying(queue[current]);
  prepareNextDeck(++playSeq);
  syncDiscord(true);
}

function cancelCrossfade() {
  if (!crossfade) return;
  const c = crossfade;
  crossfade = null;
  c.old.volume = masterVolume;
  c.next.pause();
  c.next.removeAttribute('src');
  try { c.next.load(); } catch { /* ignore */ }
  c.next.volume = masterVolume;
}

async function playIndex(i, { startAt = null } = {}) {
  if (i < 0 || i >= queue.length) return;
  const seq = ++playSeq;
  isSeeking = false;
  cancelCrossfade();
  prepared = null;
  clearDeck(idleDeck());
  const track = queue[i];
  current = i;
  pendingSeek = startAt;
  saveState();
  pushRecent(track);
  updateNowPlaying(track);
  updatePlayerIdle();

  // spinner on the row while the stream resolves
  const loadingRow = document.querySelector(`.track[data-id="${CSS.escape(track.id)}"]`);
  if (loadingRow) loadingRow.classList.add('loading');

  btnPlay.innerHTML = icon('play');
  setStatus(`Loading “${track.title}”…`, true);

  try {
    const src = track.source === 'local' ? track.url : await window.api.resolveStream(track);
    if (seq !== playSeq) return;
    audio.volume = masterVolume;
    audio.src = src;
    audio.play().catch(() => {});
    setStatus('');
    if (track.source !== 'local' && endNextIndex() != null) {
      const nxt = queue[endNextIndex()];
      if (nxt) window.api.prewarmStream(nxt).catch(() => {});
    }
    prepareNextDeck(seq);
  } catch (err) {
    if (seq !== playSeq) return;
    setStatus(`Couldn't play “${track.title}”: ${err.message}`, true, { label: 'Try again', run: () => playIndex(current) });
    btnPlay.innerHTML = icon('play');
  } finally {
    const row = document.querySelector(`.track[data-id="${CSS.escape(track.id)}"]`);
    if (row) row.classList.remove('loading');
  }
}

const PLAYER_IDLE_CONTROLS = [
  'btn-shuffle', 'btn-prev', 'btn-play', 'btn-next', 'btn-repeat',
  'btn-like', 'btn-mini', 'btn-upnext', 'btn-sleep',
];

function updatePlayerIdle() {
  const bar = $('playerbar');
  if (!bar) return;
  const idle = !(current >= 0 && current < queue.length && queue[current]);
  bar.classList.toggle('idle', idle);
  for (const id of PLAYER_IDLE_CONTROLS) {
    const btn = $(id);
    if (btn) btn.disabled = idle;
  }
  const search = $('np-idle-search');
  if (search) search.hidden = !idle;
  if (idle) {
    npTitle.textContent = 'Nothing playing';
    setPlayerArtist(npChannel, null);
  }
}

function stopPlayback() {
  playSeq++;
  isSeeking = false;
  cancelCrossfade();
  prepared = null;
  for (const deck of [deckA, deckB]) {
    try { deck.pause(); } catch { /* ignore */ }
    deck.removeAttribute('src');
    try { deck.load(); } catch { /* ignore */ }
    deck.volume = masterVolume;
  }
  audio = deckA;
  btnPlay.innerHTML = icon('play');
  npTitle.textContent = 'Now playing';
  setPlayerArtist(npChannel, null);
  npThumb.hidden = true;
  npThumb.classList.remove('playing');
  miniThumb.removeAttribute('src');
  miniTitle.textContent = 'Now playing';
  setPlayerArtist(miniChannel, null);
  resetArtTint();
  document.title = 'OpenWave';
  seek.value = 0;
  seek.style.removeProperty('--buffered');
  timeCurrent.textContent = '0:00';
  timeTotal.textContent = '0:00';
  updateMiniPlayIcon();
  refreshNpLike();
  updateRangeFill(seek);
  syncMpris(true);
  syncDiscord(true);
  updatePlayerIdle();
}

function togglePlay() {
  if (!audio.src) {
    // resuming a saved session: resolve the stream and jump to the saved position
    if (queue[current]) {
      const r = getResume();
      playIndex(current, { startAt: r && r.id === queue[current].id ? (r.position || 0) : null });
    }
    return;
  }
  if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
}

function next() {
  cancelCrossfade();
  playIndex(current + 1);
}
function prev() {
  cancelCrossfade();
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  playIndex(current - 1);
}

onAudio('play', () => {
  btnPlay.innerHTML = icon('pause');
  npThumb.classList.add('playing');
  const npxPlay = $('npx-play');
  if (npxPlay) npxPlay.innerHTML = icon('pause');
  updateMiniPlayIcon();
  if (!audioCtx) ensureAnalyser();
  audioCtx?.resume?.();
  if (settings.crossfade > 0 && !crossfade) prepareNextDeck();
  syncMpris();
  syncDiscord(true);
});
onAudio('pause', () => {
  if (crossfade) cancelCrossfade();
  btnPlay.innerHTML = icon('play');
  npThumb.classList.remove('playing');
  const npxPlay = $('npx-play');
  if (npxPlay) npxPlay.innerHTML = icon('play');
  updateMiniPlayIcon();
  syncMpris();
  syncDiscord(true);
});
onAudio('ended', () => {
  if (crossfade) { finishCrossfade(); return; }
  if (repeatMode === 'one') {
    audio.currentTime = 0;
    audio.play().catch(() => {});
    syncDiscord(true);
    return;
  }
  const nextIndex = endNextIndex();
  if (nextIndex == null) {
    stopPlayback();
    return;
  }
  if (prepared && prepared.index === nextIndex) {
    if (!swapToPrepared()) playIndex(nextIndex);
  } else {
    playIndex(nextIndex);
  }
});

// ---------- repeat & mute ----------
let repeatMode = localStorage.getItem('openwave:repeat') || 'off';

function applyRepeat() {
  btnRepeat.classList.toggle('active', repeatMode !== 'off');
  btnRepeat.title = `Repeat: ${repeatMode} (R)`;
  btnRepeat.setAttribute('aria-label', `Repeat: ${repeatMode}`);
  btnRepeat.innerHTML = icon('repeat') + (repeatMode === 'one' ? '<span class="r-one">1</span>' : '');
  localStorage.setItem('openwave:repeat', repeatMode);
  syncMpris(true);
}

btnRepeat.addEventListener('click', () => {
  repeatMode = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
  applyRepeat();
  setStatus(repeatMode === 'off' ? 'Repeat off.' : repeatMode === 'all' ? 'Repeating the whole queue.' : 'Repeating this song.');
});
applyRepeat();

function updateMuteIcon() {
  const muted = audio.muted || audio.volume === 0;
  btnMute.classList.toggle('muted', muted);
  btnMute.innerHTML = icon(muted ? 'mute' : 'volume');
  btnMute.title = muted ? 'Unmute (M)' : 'Mute (M)';
  btnMute.setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
}

btnMute.addEventListener('click', () => {
  const muted = !(deckA.muted || deckB.muted);
  for (const deck of [deckA, deckB]) deck.muted = muted;
  updateMuteIcon();
});
updateMuteIcon();

onAudio('loadedmetadata', () => {
  if (pendingSeek != null && isFinite(audio.duration) && audio.duration > 0) {
    try { audio.currentTime = Math.min(pendingSeek, Math.max(audio.duration - 1, 0)); } catch { /* ignore */ }
    pendingSeek = null;
  }
  miniTotal.textContent = isFinite(audio.duration) ? fmtTime(audio.duration) : '0:00';
});

// stream URLs can expire between sessions — retry once with a fresh resolve
onAudio('error', () => {
  const track = queue[current];
  if (!track || !audio.src) return;
  if (track.source === 'local') {
    setStatus(`Couldn't read “${track.title}” — the file may have moved. Rescan your folders.`, true, { label: 'Rescan', run: rescanLocal });
    btnPlay.innerHTML = icon('play');
    return;
  }
  audio.removeAttribute('src');
  playIndex(current);
});

function removeAt(i) {
  queue.splice(i, 1);
  if (i < current) {
    current--;
  } else if (i === current) {
    const wasPlaying = !audio.paused;
    current = Math.min(current, queue.length - 1);
    if (current >= 0 && wasPlaying) {
      playIndex(current);
    } else if (current < 0) {
      stopPlayback();
    }
  }
  saveState();
  renderQueueView();
  highlightPlaying();
  refreshUpNext();
}

// ---------- mini player ----------
let isMini = false;

function updateMiniPlayIcon() {
  if (!miniPlay) return;
  miniPlay.innerHTML = icon(audio.paused ? 'play' : 'pause');
  miniPlay.title = audio.paused ? 'Play' : 'Pause';
}

function setMini(enabled) {
  isMini = !!enabled;
  document.body.classList.toggle('mini', isMini);
  miniPlayer.hidden = !isMini;
  btnMini.classList.toggle('active', isMini);
  if (window.api.windowControls?.setMini) window.api.windowControls.setMini(isMini);
  if (isMini) {
    const track = queue[current];
    if (track) {
      miniThumb.src = artFor(track);
      miniTitle.textContent = track.title;
      setPlayerArtist(miniChannel, track);
    } else {
      miniThumb.src = LOCAL_ART;
      miniTitle.textContent = 'Nothing playing';
      setPlayerArtist(miniChannel, null);
    }
    updateMiniPlayIcon();
    miniCurrent.textContent = fmtTime(audio.currentTime || 0);
    miniTotal.textContent = isFinite(audio.duration) ? fmtTime(audio.duration) : '0:00';
  }
}

btnMini.addEventListener('click', () => setMini(true));
miniExpand.addEventListener('click', () => setMini(false));
miniPlay.addEventListener('click', togglePlay);
miniPrev.addEventListener('click', prev);
miniNext.addEventListener('click', next);
miniLike.addEventListener('click', () => toggleLike(queue[current]));
miniSeek.addEventListener('input', () => {
  if (crossfade) cancelCrossfade();
  isSeeking = true;
  updateRangeFill(miniSeek);
});
miniSeek.addEventListener('change', () => {
  if (isFinite(audio.duration)) audio.currentTime = (miniSeek.value / 1000) * audio.duration;
  isSeeking = false;
  updateRangeFill(miniSeek);
  syncDiscord(true);
});

// ---------- player bar interactions ----------
btnLike.addEventListener('click', () => {
  toggleLike(queue[current]);
  btnLike.classList.remove('pop');
  void btnLike.offsetWidth; // restart the animation
  btnLike.classList.add('pop');
});
btnPlay.addEventListener('click', togglePlay);
btnNext.addEventListener('click', next);
btnPrev.addEventListener('click', prev);

onAudio('timeupdate', () => {
  if (crossfade) tickCrossfade();
  if (!crossfade && settings.crossfade > 0 && !isSeeking && isFinite(audio.duration)
      && audio.duration - audio.currentTime <= settings.crossfade
      && prepared && prepared.index === endNextIndex()) {
    startCrossfade();
  }

  if (!isSeeking && isFinite(audio.duration)) {
    seek.value = Math.round((audio.currentTime / audio.duration) * 1000);
    updateRangeFill(seek);
    timeCurrent.textContent = fmtTime(audio.currentTime);
    updateTimeTotal();
    updateBuffered();
    miniSeek.value = Math.round((audio.currentTime / audio.duration) * 1000);
    updateRangeFill(miniSeek);
    miniCurrent.textContent = fmtTime(audio.currentTime);
    miniTotal.textContent = fmtTime(audio.duration);
    if (!npExpand.hidden && !npxSeeking) {
      const ns = $('npx-seek');
      ns.value = Math.round((audio.currentTime / audio.duration) * 1000);
      updateRangeFill(ns);
      $('npx-t-cur').textContent = fmtTime(audio.currentTime);
      $('npx-t-total').textContent = fmtTime(audio.duration);
    }
  }

  if (!npExpand.hidden && lyricsTab === 'lyrics') updateLyricHighlight();

  if (isSeeking || !isFinite(audio.duration)) return;

  // remember playback position so the next launch resumes here (every ~5s)
  const now = Date.now();
  if (queue[current] && now - lastResumeSave > 5000) {
    lastResumeSave = now;
    localStorage.setItem('openwave:resume', JSON.stringify({
      id: queue[current].id,
      position: audio.currentTime || 0,
      duration: audio.duration || queue[current].duration || 0,
    }));
  }
  syncMpris();
});

// buffered-range indicator on the seek bar
function updateBuffered() {
  if (!isFinite(audio.duration) || !audio.buffered || !audio.buffered.length) return;
  const end = audio.buffered.end(audio.buffered.length - 1);
  seek.style.setProperty('--buffered', Math.min(100, (end / audio.duration) * 100) + '%');
}
onAudio('progress', updateBuffered);
onAudio('loadedmetadata', updateBuffered);

// click the total time to flip between total and remaining (-m:ss)
let showRemaining = localStorage.getItem('openwave:timermode') === 'remaining';
timeTotal.classList.add('clickable');
timeTotal.title = 'Click to toggle remaining time';
function updateTimeTotal() {
  if (showRemaining && isFinite(audio.duration)) {
    timeTotal.textContent = '-' + fmtTime(Math.max(0, audio.duration - audio.currentTime));
  } else {
    timeTotal.textContent = fmtTime(audio.duration);
  }
}
timeTotal.addEventListener('click', () => {
  showRemaining = !showRemaining;
  localStorage.setItem('openwave:timermode', showRemaining ? 'remaining' : 'total');
  updateTimeTotal();
});

// paint the filled portion of a slider via --fill (used by the track gradient)
function updateRangeFill(input) {
  const pct = ((input.value - input.min) / (input.max - input.min)) * 100;
  input.style.setProperty('--fill', pct + '%');
}

seek.addEventListener('input', () => {
  if (crossfade) cancelCrossfade();
  isSeeking = true;
  updateRangeFill(seek);
});
seek.addEventListener('change', () => {
  if (isFinite(audio.duration)) {
    audio.currentTime = (seek.value / 1000) * audio.duration;
  }
  isSeeking = false;
  updateRangeFill(seek);
  syncDiscord(true);
});

// hover the seek bar for a time preview at the cursor
function attachSeekPreview(input) {
  const tip = document.createElement('div');
  tip.className = 'seek-tip';
  tip.hidden = true;
  document.body.append(tip);
  input.addEventListener('mousemove', (e) => {
    if (!isFinite(audio.duration)) { tip.hidden = true; return; }
    const rect = input.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    tip.textContent = fmtTime(ratio * audio.duration);
    tip.style.left = Math.round(e.clientX) + 'px';
    tip.style.top = Math.round(rect.top - 34) + 'px';
    tip.hidden = false;
  });
  input.addEventListener('mouseleave', () => { tip.hidden = true; });
}
attachSeekPreview(seek);
attachSeekPreview($('npx-seek'));

function applyVolume(percent) {
  masterVolume = Math.min(1, Math.max(0, Number(percent) / 100));
  for (const deck of [deckA, deckB]) deck.volume = masterVolume;
  if (crossfade) crossfade.master = masterVolume;
  localStorage.setItem('openwave:volume', String(percent));
  volume.value = percent;
  updateRangeFill(volume);
  updateMuteIcon();
  syncMpris(true);
}

volume.addEventListener('input', () => {
  if (audio.muted && volume.value > 0) {
    for (const deck of [deckA, deckB]) deck.muted = false;
  }
  applyVolume(Number(volume.value));
});

function nudgeVolume(delta) {
  const v = Math.min(100, Math.max(0, Number(volume.value) + delta));
  if (audio.muted && v > 0) {
    for (const deck of [deckA, deckB]) deck.muted = false;
  }
  applyVolume(v);
  setStatus(`Volume ${v}%`);
}
masterVolume = (Number(localStorage.getItem('openwave:volume')) || 80) / 100;
for (const deck of [deckA, deckB]) deck.volume = masterVolume;
volume.value = masterVolume * 100;
updateRangeFill(volume);

// keyboard shortcuts
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.target.isContentEditable) return;
  const onControl = e.target instanceof Element
    && e.target.closest('button, [role="button"], .track[tabindex]');
  // Space/Enter already activate the focused control; don't also toggle playback.
  if (onControl && (e.code === 'Space' || e.key === 'Enter')) return;
  if (e.key === 'Escape' && isMini) { setMini(false); return; }
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (e.key === 'n') next();
  else if (e.key === 'p') prev();
  else if (e.key === 'l') toggleLike(queue[current]);
  else if (e.key === 'r') btnRepeat.click();
  else if (e.key === 's') shuffleQueue();
  else if (e.key === 'm') btnMute.click();
  else if (e.key === 'u') toggleUpNext();
  else if (e.key === 'z') toggleSleepPop();
  else if (e.key === 'e') openNpExpand();
  else if (e.key === '?') toggleKbdOverlay();
  else if (e.key === 'ArrowRight' && isFinite(audio.duration)) { e.preventDefault(); audio.currentTime = Math.min(audio.duration, audio.currentTime + 5); }
  else if (e.key === 'ArrowLeft' && isFinite(audio.duration)) { e.preventDefault(); audio.currentTime = Math.max(0, audio.currentTime - 5); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); nudgeVolume(5); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); nudgeVolume(-5); }
});

// ---------- keyboard shortcut overlay ----------
function openKbdOverlay() {
  const overlay = $('kbd-overlay');
  if (!overlay.hidden) return;
  if (!$('pl-edit-overlay').hidden || !$('np-expand').hidden) return;
  rememberDialogFocus(overlay);
  overlay.hidden = false;
  focusDialog(overlay, overlay.querySelector('.kbd-card'));
}

function closeKbdOverlay() {
  const overlay = $('kbd-overlay');
  if (overlay.hidden) return;
  overlay.hidden = true;
  restoreDialogFocus(overlay);
}

function toggleKbdOverlay() {
  if ($('kbd-overlay').hidden) openKbdOverlay();
  else closeKbdOverlay();
}

$('kbd-overlay').addEventListener('click', (e) => {
  if (e.target === $('kbd-overlay')) closeKbdOverlay();
});
$('kbd-close').addEventListener('click', closeKbdOverlay);

// ---------- expanded now playing + audio visualizer ----------
const npExpand = $('np-expand');
let npxSeeking = false;

function openNpExpand() {
  const track = queue[current];
  if (!track) { setStatus('Play something first.'); return; }
  fillNpExpand();
  rememberDialogFocus(npExpand);
  npExpand.hidden = false;
  focusDialog(npExpand, $('npx-close'));
  startViz();
}

function fillNpExpand() {
  const track = queue[current];
  if (!track) return;
  $('npx-title').textContent = track.title;
  setPlayerArtist(npxChannel, track);
  $('npx-thumb').src = artFor(track);
  $('npx-play').innerHTML = icon(audio.paused ? 'play' : 'pause');
  refreshNpLike();
  renderNpxQueue();
  loadLyrics(track);
  updateLyricHighlight(true);
}

function renderNpxQueue() {
  renderTrackList($('npx-queue-list'), queue, { removable: true });
}

// ---------- lyrics (lrclib, time-synced when available) ----------
let lyricsFor = null;   // track id the panel currently belongs to
let lyricsLines = [];   // [{ t, text }] — empty when only plain lyrics exist
let lyricsIndex = -1;
let lyricsTab = 'queue';

function parseLrc(lrc) {
  const stamp = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const lines = [];
  for (const raw of String(lrc).split('\n')) {
    const times = [...raw.matchAll(stamp)];
    if (!times.length) continue;
    const text = raw.replace(stamp, '').trim();
    if (!text) continue;
    for (const m of times) {
      const frac = m[3] ? Number('0.' + m[3]) : 0;
      lines.push({ t: Number(m[1]) * 60 + Number(m[2]) + frac, text });
    }
  }
  lines.sort((a, b) => a.t - b.t);
  return lines;
}

function setNpxTab(tab) {
  lyricsTab = tab;
  $('npx-tab-queue').classList.toggle('active', tab === 'queue');
  $('npx-tab-lyrics').classList.toggle('active', tab === 'lyrics');
  $('npx-pane-queue').hidden = tab !== 'queue';
  $('npx-pane-lyrics').hidden = tab !== 'lyrics';
  if (tab === 'lyrics') updateLyricHighlight(true);
}

function updateLyricHighlight(force = false) {
  if (!lyricsLines.length) return;
  const t = audio.currentTime;
  let i = -1;
  while (i + 1 < lyricsLines.length && lyricsLines[i + 1].t <= t + 0.2) i++;
  if (i === lyricsIndex && !force) return;
  lyricsIndex = i;

  const box = $('npx-lyrics');
  const kids = box.children;
  for (let k = 0; k < kids.length; k++) kids[k].classList.toggle('now', k === i);
  const active = kids[i];
  if (active && !$('npx-pane-lyrics').hidden) {
    const top = active.offsetTop - box.clientHeight / 2 + active.clientHeight / 2;
    box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }
}

function renderLyrics(res) {
  const box = $('npx-lyrics');
  const note = $('npx-lyrics-empty');
  box.textContent = '';
  lyricsLines = [];
  lyricsIndex = -1;
  $('npx-lyrics-dot').hidden = true;

  if (!res) {
    note.hidden = false;
    note.textContent = 'No lyrics found for this track.';
    return;
  }
  if (res.synced) lyricsLines = parseLrc(res.synced);

  if (lyricsLines.length) {
    note.hidden = true;
    for (const line of lyricsLines) {
      const div = document.createElement('div');
      div.className = 'npx-lyric';
      div.textContent = line.text;
      box.append(div);
    }
    $('npx-lyrics-dot').hidden = false;
  } else if (res.plain) {
    note.hidden = true;
    for (const line of res.plain.split('\n')) {
      const div = document.createElement('div');
      div.className = 'npx-lyric static';
      div.textContent = line.trim() || ' ';
      box.append(div);
    }
  } else {
    note.hidden = false;
    note.textContent = res.instrumental ? 'Instrumental — nothing to sing along to.' : 'No lyrics found for this track.';
  }
  updateLyricHighlight(true);
}

async function loadLyrics(track) {
  if (!track || !track.id) return;
  if (lyricsFor === track.id) return;
  lyricsFor = track.id;

  const box = $('npx-lyrics');
  const note = $('npx-lyrics-empty');
  box.textContent = '';
  lyricsLines = [];
  lyricsIndex = -1;
  note.hidden = false;
  note.textContent = 'Looking for lyrics…';
  $('npx-lyrics-dot').hidden = true;

  let res = null;
  try {
    res = await window.api.findLyrics({ title: track.title, channel: track.channel, duration: track.duration });
  } catch { res = null; }
  if (lyricsFor !== track.id) return; // switched songs while we were looking
  renderLyrics(res);
}

$('npx-tab-queue').addEventListener('click', () => setNpxTab('queue'));
$('npx-tab-lyrics').addEventListener('click', () => setNpxTab('lyrics'));

// ---------- sleep timer ----------
const SLEEP_PRESETS = [15, 30, 45, 60, 90, 120];
const sleepPop = $('sleep-pop');
const sleepLeft = $('sleep-left');
const sleepPresets = $('sleep-presets');
const sleepInput = $('sleep-input');
const sleepStop = $('sleep-stop');

let sleepEndsAt = 0;
let sleepMinutes = 0;
let sleepTick = 0;
let sleepFade = 0;

function sleepShort(minutes) {
  if (minutes % 60 === 0) return minutes / 60 + 'h';
  if (minutes < 60) return minutes + 'm';
  return Math.floor(minutes / 60) + 'h' + String(minutes % 60).padStart(2, '0');
}

function sleepCountdown() {
  const s = Math.max(0, Math.ceil((sleepEndsAt - Date.now()) / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function refreshSleep() {
  const on = !!sleepEndsAt;
  btnSleep.classList.toggle('active', on);
  btnSleep.title = on ? 'Sleep in ' + sleepCountdown() + ' (Z)' : 'Sleep timer (Z)';
  if (!sleepPop) return;
  sleepLeft.textContent = on ? sleepCountdown() : '';
  sleepStop.hidden = !on;
  for (const b of sleepPresets.children) {
    b.classList.toggle('on', on && Number(b.dataset.min) === sleepMinutes);
  }
}

function clearSleepFade() {
  if (sleepFade) { clearInterval(sleepFade); sleepFade = 0; }
}

function stopSleepTimer() {
  clearInterval(sleepTick);
  sleepTick = 0;
  sleepEndsAt = 0;
  sleepMinutes = 0;
  refreshSleep();
}

function sleepNow() {
  stopSleepTimer();
  clearSleepFade();
  closeSleepPop();
  const level = audio.volume;
  const steps = 32;
  let step = 0;
  setStatus('Sleep timer — fading out…', true);
  sleepFade = setInterval(() => {
    step++;
    audio.volume = Math.max(0, level * (1 - step / steps));
    if (step < steps) return;
    clearSleepFade();
    audio.pause();
    audio.volume = level;
    setStatus('Sleep timer — paused. Good night.');
  }, 180);
}

function setSleepTimer(minutes) {
  stopSleepTimer();
  clearSleepFade();
  if (!minutes) { setStatus('Sleep timer off.'); return; }
  sleepMinutes = minutes;
  sleepEndsAt = Date.now() + minutes * 60000;
  refreshSleep();
  setStatus('Sleep timer set for ' + (minutes < 60 ? minutes + ' min' : sleepShort(minutes)) + '.');
  sleepTick = setInterval(() => {
    if (Date.now() >= sleepEndsAt) sleepNow();
    else refreshSleep();
  }, 1000);
}

/* accepts "25" (minutes) or "1:30" (h:mm) */
function parseSleepInput(raw) {
  const v = String(raw || '').trim().toLowerCase().replace(',', '.');
  if (!v) return 0;
  let mins = 0;
  if (v.includes(':')) {
    const [h, m] = v.split(':');
    mins = (Number(h) || 0) * 60 + (Number(m) || 0);
  } else {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    mins = n;
  }
  if (!(mins > 0)) return 0;
  return Math.min(600, Math.max(1, Math.round(mins)));
}

/* ---------- popover ---------- */
function openSleepPop() {
  if (!upnextPop.hidden) closeUpNext();
  const r = btnSleep.getBoundingClientRect();
  const bar = $('playerbar').getBoundingClientRect();
  sleepPop.style.right = Math.max(10, innerWidth - r.right) + 'px';
  sleepPop.style.bottom = Math.max(10, innerHeight - bar.top + 8) + 'px';
  sleepPop.hidden = false;
  refreshSleep();
}

function closeSleepPop() {
  if (sleepPop) sleepPop.hidden = true;
}

function toggleSleepPop() {
  if (sleepPop.hidden) openSleepPop();
  else closeSleepPop();
}

for (const m of SLEEP_PRESETS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'sp-preset';
  b.dataset.min = String(m);
  b.textContent = sleepShort(m);
  b.addEventListener('click', () => { setSleepTimer(m); closeSleepPop(); });
  sleepPresets.append(b);
}

btnSleep.addEventListener('click', toggleSleepPop);

document.addEventListener('click', (e) => {
  if (sleepPop.hidden) return;
  if (e.target.closest('#sleep-pop') || e.target.closest('#btn-sleep')) return;
  closeSleepPop();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sleepPop.hidden) closeSleepPop();
});

addEventListener('resize', () => { if (!sleepPop.hidden) openSleepPop(); });

$('sleep-custom').addEventListener('submit', (e) => {
  e.preventDefault();
  const mins = parseSleepInput(sleepInput.value);
  if (!mins) { setStatus('Enter minutes (25) or a time (1:30).'); return; }
  sleepInput.value = '';
  setSleepTimer(mins);
  closeSleepPop();
});

sleepStop.addEventListener('click', () => { closeSleepPop(); sleepNow(); });

refreshSleep();

// ---------- up next popover ----------
const upnextPop = $('upnext-pop');
const upList = $('up-list');
const upCount = $('up-count');

function renderUpNext() {
  const from = Math.max(0, current + 1);
  const total = Math.max(0, queue.length - from);
  upCount.textContent = total ? `${total} song${total === 1 ? '' : 's'}` : '';
  upList.textContent = '';

  if (!total) {
    const li = document.createElement('li');
    li.className = 'up-empty';
    li.textContent = queue[current]
      ? 'Nothing after this — the queue ends here.'
      : 'Nothing queued yet. Search for a song to get started.';
    upList.append(li);
    return;
  }

  queue.slice(from, from + 5).forEach((track, k) => {
    const index = from + k;
    const li = document.createElement('li');
    li.className = 'up-row';
    li.tabIndex = 0;
    li.title = `Play “${track.title}”`;
    const img = document.createElement('img');
    img.src = artFor(track);
    img.alt = '';
    img.loading = 'lazy';
    const meta = document.createElement('div');
    meta.className = 'up-meta';
    const t = document.createElement('div');
    t.className = 'up-title';
    t.textContent = track.title;
    const c = document.createElement('div');
    c.className = 'up-sub';
    c.textContent = track.channel;
    meta.append(t, c);
    const dur = document.createElement('span');
    dur.className = 'up-dur';
    dur.textContent = track.duration != null ? fmtTime(track.duration) : '';
    li.append(img, meta, dur);

    const go = () => { closeUpNext(); playIndex(index); };
    li.addEventListener('click', go);
    li.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
    });
    upList.append(li);
  });

  if (total > 5) {
    const li = document.createElement('li');
    li.className = 'up-more';
    li.textContent = `+${total - 5} more in the queue`;
    upList.append(li);
  }
}

function openUpNext() {
  if (!sleepPop.hidden) closeSleepPop();
  const r = btnUpNext.getBoundingClientRect();
  const bar = $('playerbar').getBoundingClientRect();
  upnextPop.style.right = Math.max(10, innerWidth - r.right) + 'px';
  upnextPop.style.bottom = Math.max(10, innerHeight - bar.top + 8) + 'px';
  renderUpNext();
  upnextPop.hidden = false;
  btnUpNext.classList.add('active');
}

function closeUpNext() {
  if (!upnextPop) return;
  upnextPop.hidden = true;
  btnUpNext.classList.remove('active');
}

function toggleUpNext() {
  if (upnextPop.hidden) openUpNext();
  else closeUpNext();
}

// keep the panel honest while a song ends or the queue shifts
function refreshUpNext() {
  if (!upnextPop || upnextPop.hidden) return;
  renderUpNext();
}

btnUpNext.addEventListener('click', toggleUpNext);

document.addEventListener('click', (e) => {
  if (upnextPop.hidden) return;
  if (e.target.closest('#upnext-pop') || e.target.closest('#btn-upnext')) return;
  closeUpNext();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !upnextPop.hidden) closeUpNext();
});

addEventListener('resize', () => { if (!upnextPop.hidden) openUpNext(); });

$('up-open-queue').addEventListener('click', () => { closeUpNext(); setView('queue'); });

function closeNpExpand() {
  npExpand.hidden = true;
  stopViz();
  restoreDialogFocus(npExpand);
}

$('np-thumb').addEventListener('click', openNpExpand);
$('npx-close').addEventListener('click', closeNpExpand);
$('npx-play').addEventListener('click', togglePlay);
$('npx-prev').addEventListener('click', prev);
$('npx-next').addEventListener('click', next);
$('npx-like').addEventListener('click', () => toggleLike(queue[current]));

$('npx-seek').addEventListener('input', () => { npxSeeking = true; updateRangeFill($('npx-seek')); });
$('npx-seek').addEventListener('change', () => {
  if (isFinite(audio.duration)) audio.currentTime = ($('npx-seek').value / 1000) * audio.duration;
  npxSeeking = false;
  updateRangeFill($('npx-seek'));
  syncDiscord(true);
});

// visualizer: a Web Audio analyser taps the localhost proxy stream
let audioCtx = null, analyser = null, vizData = null, vizRaf = 0;
function ensureAnalyser() {
  if (audioCtx) { audioCtx.resume?.(); return true; }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.82;
    for (const deck of [deckA, deckB]) {
      const src = audioCtx.createMediaElementSource(deck);
      src.connect(analyser);
    }
    analyser.connect(audioCtx.destination);
    vizData = new Uint8Array(analyser.frequencyBinCount);
    return true;
  } catch { return false; }
}

function startViz() {
  if (!audioCtx) ensureAnalyser();
  audioCtx?.resume?.();
  cancelAnimationFrame(vizRaf);
  drawViz();
}
function stopViz() { cancelAnimationFrame(vizRaf); vizRaf = 0; }

function drawViz() {
  const c = $('viz');
  if (!c || npExpand.hidden) return;
  if (analyser) analyser.getByteFrequencyData(vizData);
  const w = c.clientWidth, h = c.clientHeight, dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#a5a6f6';
  const barCount = 56, gap = 3;
  const bw = Math.max(2, (w - gap * (barCount - 1)) / barCount);
  const bins = analyser ? analyser.frequencyBinCount : 0;
  for (let i = 0; i < barCount; i++) {
    const bin = bins ? Math.min(bins - 1, Math.floor(Math.pow(i / barCount, 1.6) * bins * 0.75)) : 0;
    const v = analyser ? vizData[bin] / 255 : 0.03;
    const bh = Math.max(2, v * (h - 2));
    g.fillRect(i * (bw + gap), h - bh, bw, bh);
  }
  vizRaf = requestAnimationFrame(drawViz);
}

// ---------- startup splash ----------
const splash = $('splash');
const splashStatus = $('splash-status');
const splashError = $('splash-error');
const splashInstructions = $('splash-instructions');

function hideSplash() {
  splash.classList.add('out');
  setTimeout(() => { splash.hidden = true; }, 450);
}

function mkInstTitle(t) {
  const d = document.createElement('div');
  d.className = 'inst-title';
  d.textContent = t;
  return d;
}

function mkInstCode(cmd, note) {
  const wrap = document.createElement('div');
  if (note) {
    const n = document.createElement('div');
    n.className = 'inst-note';
    n.textContent = note;
    wrap.append(n);
  }
  const code = document.createElement('code');
  code.textContent = cmd;
  code.title = 'Click to copy';
  code.addEventListener('click', () => {
    navigator.clipboard.writeText(cmd);
    code.title = 'Copied!';
  });
  wrap.append(code);
  return wrap;
}

function showInstallInstructions() {
  splashStatus.textContent = '';
  document.querySelector('.splash-spinner').hidden = true;
  splashError.hidden = false;
  splashInstructions.textContent = '';

  if (navigator.userAgent.includes('Windows')) {
    const dl = document.createElement('a');
    dl.href = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';
    dl.textContent = 'Or download yt-dlp.exe directly (then press Check again)';
    dl.style.color = 'var(--accent)';
    dl.style.cursor = 'pointer';
    dl.style.textDecoration = 'underline';
    dl.addEventListener('click', (e) => { e.preventDefault(); window.api.openExternal(dl.href); });
    splashInstructions.append(
      mkInstTitle('Windows — pick one'),
      dl,
      mkInstCode('winget install yt-dlp', 'or via terminal'),
      mkInstCode('scoop install yt-dlp'),
    );
  } else {
    splashInstructions.append(
      mkInstTitle('Linux — pick your distro'),
      mkInstCode('sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp && sudo chmod a+rx /usr/local/bin/yt-dlp', 'recommended — always the latest version'),
      mkInstCode('sudo pacman -S yt-dlp', 'Arch / CachyOS'),
      mkInstCode('sudo apt install yt-dlp', 'Debian / Ubuntu'),
    );
  }

  const note = document.createElement('div');
  note.className = 'inst-note';
  note.textContent = 'Click a command to copy it, run it, then press Check again. Keep yt-dlp updated: yt-dlp -U';
  splashInstructions.append(note);
}

async function bootSystemCheck() {
  splashStatus.textContent = 'Checking system…';
  try {
    const res = await window.api.checkSystem();
    if (res.ytdlpVersion) {
      splashStatus.textContent = `Ready — yt-dlp ${res.ytdlpVersion}`;
      if (!res.ffmpeg) {
        splashStatus.textContent += ' · warning: ffmpeg not found, some features may be limited';
      }
      setTimeout(hideSplash, 700);
    } else {
      showInstallInstructions();
    }
  } catch {
    showInstallInstructions();
  }
}

$('splash-recheck').addEventListener('click', async () => {
  splashError.hidden = true;
  document.querySelector('.splash-spinner').hidden = false;
  await bootSystemCheck();
});
$('splash-continue').addEventListener('click', hideSplash);

// ---------- music source (YouTube / SoundCloud) ----------
let musicSource = localStorage.getItem('openwave:source') || 'youtube';
const sourcePicker = $('source-picker');
const sourceBtn = $('source-btn');
const sourceLabel = $('source-label');
const sourceMenu = $('source-menu');
const sourceOptions = sourceMenu ? [...sourceMenu.querySelectorAll('[data-source]')] : [];
let sourceMenuOpen = false;

function sourceName(src) {
  return src === 'soundcloud' ? 'SoundCloud' : 'YouTube';
}

function syncSourceUI() {
  const label = sourceName(musicSource);
  if (sourcePicker) sourcePicker.dataset.source = musicSource;
  if (sourceLabel) sourceLabel.textContent = label;
  if (sourceBtn) {
    sourceBtn.dataset.source = musicSource;
    sourceBtn.setAttribute('aria-label', `Music source: ${label}`);
    sourceBtn.title = `Music source: ${label}`;
  }
  for (const option of sourceOptions) {
    option.setAttribute('aria-selected', option.dataset.source === musicSource ? 'true' : 'false');
  }
}

function openSourceMenu() {
  if (!sourceMenu || !sourceBtn || sourceMenuOpen) return;
  hideSearchHistory();
  sourceMenuOpen = true;
  sourceMenu.hidden = false;
  sourcePicker?.classList.add('open');
  sourceBtn.setAttribute('aria-expanded', 'true');
  const selected = sourceOptions.find((option) => option.dataset.source === musicSource) || sourceOptions[0];
  requestAnimationFrame(() => selected?.focus({ preventScroll: true }));
}

function closeSourceMenu({ focusButton = false } = {}) {
  if (!sourceMenu || !sourceMenuOpen) return;
  sourceMenuOpen = false;
  sourceMenu.hidden = true;
  sourcePicker?.classList.remove('open');
  sourceBtn?.setAttribute('aria-expanded', 'false');
  if (focusButton) sourceBtn?.focus({ preventScroll: true });
}

function setSource(src) {
  const next = src === 'soundcloud' ? 'soundcloud' : 'youtube';
  const changed = musicSource !== next;
  musicSource = next;
  localStorage.setItem('openwave:source', musicSource);
  searchInput.placeholder = musicSource === 'youtube' ? 'Search YouTube or paste a link' : 'Search SoundCloud or paste a link';
  syncSourceUI();
  syncOnboardSource();
  if (changed) {
    trendingState = 'idle';
    trendingRetryAt = 0;
    if (view.type === 'home') {
      $('trending-cards').textContent = '';
      requestAnimationFrame(syncCarousels);
      ensureTrending();
    }
  }
}

sourceBtn?.addEventListener('click', () => {
  if (sourceMenuOpen) closeSourceMenu({ focusButton: true });
  else openSourceMenu();
});

sourceBtn?.addEventListener('keydown', (e) => {
  if (!sourceMenuOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    e.stopPropagation();
    openSourceMenu();
  }
});

for (const option of sourceOptions) {
  option.addEventListener('click', () => {
    setSource(option.dataset.source);
    closeSourceMenu({ focusButton: true });
  });
}

sourceMenu?.addEventListener('keydown', (e) => {
  const index = sourceOptions.indexOf(document.activeElement);
  const move = (next) => {
    e.preventDefault();
    sourceOptions[(next + sourceOptions.length) % sourceOptions.length]?.focus({ preventScroll: true });
  };
  if (e.key === 'ArrowDown') move(index + 1);
  else if (e.key === 'ArrowUp') move(index < 0 ? sourceOptions.length - 1 : index - 1);
  else if (e.key === 'Home') move(0);
  else if (e.key === 'End') move(sourceOptions.length - 1);
  else if (e.key === 'Escape') {
    e.preventDefault();
    closeSourceMenu({ focusButton: true });
  } else if (e.key === 'Tab') {
    closeSourceMenu();
  }
  e.stopPropagation();
});

document.addEventListener('click', (e) => {
  if (sourceMenuOpen && !sourcePicker?.contains(e.target)) closeSourceMenu();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && sourceMenuOpen) {
    e.preventDefault();
    closeSourceMenu({ focusButton: true });
  }
});
window.addEventListener('blur', () => closeSourceMenu());
searchInput.addEventListener('focus', () => closeSourceMenu());

// ---------- sidebar: count badges + recent playlists (drop targets) ----------
function updateRailBadges() {
  const q = $('rail-queue-badge');
  if (q) q.textContent = queue.length ? (queue.length > 99 ? '99+' : queue.length) : '';
  const l = $('rail-liked-badge');
  if (l) l.textContent = likedSongs.length ? (likedSongs.length > 99 ? '99+' : likedSongs.length) : '';
}

function railPlaylistCover(pl) {
  const cover = document.createElement('span');
  cover.className = 'rail-pl-cover';
  if (pl.cover) {
    const img = document.createElement('img');
    img.src = pl.cover;
    img.alt = '';
    img.addEventListener('error', () => {
      cover.innerHTML = icon('playlist');
      cover.classList.add('is-default');
    });
    cover.append(img);
  } else {
    cover.innerHTML = icon('playlist');
    cover.classList.add('is-default');
  }
  return cover;
}

function renderRailPlaylists() {
  const box = $('rail-playlists');
  if (!box) return;
  box.textContent = '';
  if (railPlCount) railPlCount.textContent = playlists.length ? `· ${playlists.length}` : '';
  const recent = [...playlists].sort((a, b) => (Number(b.lastPlayed) || 0) - (Number(a.lastPlayed) || 0));
  for (const pl of recent.slice(0, 5)) {
    const b = document.createElement('button');
    b.className = 'rail-pl' + (view.type === 'playlist' && view.name === pl.name ? ' active' : '');
    const label = `${pl.name} — ${pl.tracks.length} song${pl.tracks.length === 1 ? '' : 's'}`;
    b.dataset.tip = label;
    b.setAttribute('aria-label', label);
    b.append(railPlaylistCover(pl));
    const name = document.createElement('span');
    name.className = 'rail-pl-name';
    name.textContent = trunc(pl.name, 22);
    b.append(name);
    b.addEventListener('click', () => setView('playlist', pl.name));
    b.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      b.classList.add('drop-ready');
    });
    b.addEventListener('dragleave', () => b.classList.remove('drop-ready'));
    b.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      b.classList.remove('drop-ready');
      const track = parseTrackDrag(e);
      if (track) addTrackToPlaylist(pl, track);
    });
    box.append(b);
  }
  if (playlists.length > 5) {
    const more = document.createElement('button');
    more.className = 'rail-pl rail-pl-more';
    const moreLabel = `Show all ${playlists.length} playlists`;
    more.dataset.tip = moreLabel;
    more.setAttribute('aria-label', moreLabel);
    const cover = document.createElement('span');
    cover.className = 'rail-pl-cover more';
    cover.textContent = '…';
    const name = document.createElement('span');
    name.className = 'rail-pl-name';
    name.textContent = `${playlists.length - 5} more`;
    more.append(cover, name);
    more.addEventListener('click', () => setView('playlists'));
    box.append(more);
  }
}

// ---------- backup export / import ----------
function exportData() {
  const data = {
    app: 'openwave',
    exportedAt: new Date().toISOString(),
    playlists,
    likedSongs,
    recentlyPlayed,
    queue,
    settings,
    onboarded: localStorage.getItem('openwave:onboarded') === '1',
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `openwave-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  setStatus('Backup downloaded.');
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const d = JSON.parse(reader.result);
      if (d.app !== 'openwave') throw new Error('this file is not an OpenWave backup');
      if (Array.isArray(d.playlists)) {
        playlists = d.playlists.filter(p => p && p.name && p.name !== LIKED && Array.isArray(p.tracks));
        savePlaylists();
      }
      if (Array.isArray(d.likedSongs)) {
        likedSongs = d.likedSongs.filter(t => t && t.id);
        saveLiked();
        refreshHearts();
        refreshNpLike();
      }
      if (Array.isArray(d.recentlyPlayed)) {
        recentlyPlayed = d.recentlyPlayed.filter(t => t && t.id);
        saveRecent();
      }
      if (d.settings && typeof d.settings === 'object') {
        settings = { ...SETTINGS_DEFAULTS, ...d.settings };
        saveSettings();
        applySettings();
      }
      if (Array.isArray(d.queue)) {
        queue = d.queue.filter(t => t && t.id);
        current = -1;
        saveState();
      }
      if (d.onboarded) {
        localStorage.setItem('openwave:onboarded', '1');
        localStorage.removeItem('openwave:onboarding');
      }
      renderView();
      renderHomeTiles();
      setStatus(`Imported ${playlists.length} playlists and ${likedSongs.length} liked songs.`);
    } catch (err) {
      setStatus(`Import failed: ${err.message}`, true, { label: 'Choose file', run: () => $('import-file').click() });
    }
  };
  reader.readAsText(file);
}

// show the real app version on the About page
window.api.getVersion().then((v) => {
  const el = $('about-version');
  if (el) el.textContent = `v${v}`;
});

// ---------- update checker (manual, About page) ----------
let releaseUrl = null;

function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x - y;
  }
  return 0;
}

async function checkUpdates() {
  const statusEl = $('updates-status');
  const btn = $('btn-updates');
  statusEl.textContent = 'Checking…';
  try {
    const res = await window.api.checkUpdates();
    const cur = String(res.currentVersion).replace(/^v/, '');
    if (res.latest == null) {
      statusEl.textContent = "No release published yet — you're on the dev build.";
      return;
    }
    const latest = String(res.latest || '').replace(/^v/, '');
    if (compareVersions(latest, cur) > 0) {
      releaseUrl = res.url; // links to the release's download page on GitHub
      statusEl.textContent = `Update available: ${res.latest} — you're on v${cur}`;
      btn.textContent = 'Open download page';
      btn.classList.add('btn-accent');
    } else {
      statusEl.textContent = `You're up to date (v${cur})`;
    }
  } catch (err) {
    statusEl.textContent = String(err?.message).includes('repo-not-found')
      ? 'Repo not found — is it public and named molxxt/openwave?'
      : "Couldn't check — are you offline?";
  }
}

$('btn-updates').addEventListener('click', () => {
  if (releaseUrl) window.api.openExternal(releaseUrl);
  else checkUpdates();
});

$('btn-export-data').addEventListener('click', exportData);
$('btn-import-data').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) importData(file);
  e.target.value = '';
});

// ---------- Discord Rich Presence ----------
let discordBuiltIn = true; // stay hidden until main reports whether a build ID exists
let discordTimer = null;

function updateDiscordStatus(status) {
  const el = $('discord-status');
  if (!el) return;
  const state = status && status.state ? status.state : 'disabled';
  const detail = status && status.detail ? status.detail : '';
  const labels = {
    disabled: 'Off',
    unconfigured: detail || 'Add a Discord Application ID to turn this on.',
    connecting: 'Connecting to Discord…',
    connected: 'Connected — your Discord profile updates automatically.',
    disconnected: detail || 'Open the Discord desktop app to show your activity.',
    error: detail || 'Discord rejected the presence. Check the Application ID.',
  };
  el.textContent = labels[state] || detail || 'Off';
  el.dataset.kind = state;
}

function applyDiscordSettings() {
  if (!window.api.configureDiscord) return;
  window.api.configureDiscord({
    enabled: !!settings.discord,
    clientId: settings.discordClientId || '',
  }).then((status) => {
    if (status) updateDiscordStatus(status);
    syncDiscord(true);
  }).catch(() => {});
}

async function initDiscord() {
  let info = null;
  try { info = await window.api.getDiscordInfo(); } catch { /* older bridge */ }
  if (info) {
    discordBuiltIn = !!info.builtIn;
    updateDiscordStatus(info.status);
  } else {
    discordBuiltIn = false;
  }
  const wrap = $('discord-client-wrap');
  if (wrap) wrap.hidden = discordBuiltIn;
  applyDiscordSettings();
}

function discordArt(track) {
  let src = artFor(track);
  if (!/^https:\/\//i.test(src)) return null;
  // YouTube's small default is 320x180; the hq variant is the safe floor.
  if (track.source === 'youtube') src = src.replace(/\/(?:mq|sd|maxres)default\.jpg/i, '/hqdefault.jpg');
  return src;
}

function discordSnapshot() {
  const track = queue[current];
  if (!track || !audio.src) return null;
  return {
    title: track.title,
    artist: track.channel,
    art: discordArt(track),
    playing: !audio.paused,
    position: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
    duration: Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : (Number(track.duration) || 0),
  };
}

function syncDiscord(immediate = false) {
  if (!window.api.updateDiscord) return;
  const snapshot = discordSnapshot();
  if (discordTimer) clearTimeout(discordTimer);
  discordTimer = setTimeout(() => {
    discordTimer = null;
    window.api.updateDiscord(snapshot);
  }, immediate ? 120 : 600);
}

if (window.api.onDiscordStatus) window.api.onDiscordStatus(updateDiscordStatus);

// ---------- MPRIS (Linux media keys / lock screen / GNOME shell) ----------
function mprisSnapshot() {
  const track = queue[current] || null;
  const atEnd = current >= queue.length - 1;
  return {
    status: !track || !audio.src ? 'Stopped' : audio.paused ? 'Paused' : 'Playing',
    track,
    index: current,
    position: isFinite(audio.currentTime) ? audio.currentTime : 0,
    volume: masterVolume,
    loop: repeatMode,
    canNext: !!track && (!atEnd || repeatMode === 'all'),
    canPrevious: current > 0,
  };
}

function syncMpris(force = false) {
  if (!window.api.updateMpris) return;
  const now = Date.now();
  if (!force && now - mprisSentAt < 900) return;
  mprisSentAt = now;
  window.api.updateMpris(mprisSnapshot());
}

if (window.api.onMprisCommand) {
  window.api.onMprisCommand((command) => {
    if (!command || !command.type) return;
    if (command.type === 'play') {
      if (!audio.src && queue[current]) togglePlay();
      else if (audio.paused) audio.play().catch(() => {});
    } else if (command.type === 'pause' && !audio.paused) audio.pause();
    else if (command.type === 'playpause') togglePlay();
    else if (command.type === 'stop') stopPlayback();
    else if (command.type === 'next') next();
    else if (command.type === 'previous') prev();
    else if (command.type === 'seekBy') {
      if (isFinite(audio.duration)) {
        audio.currentTime = Math.min(audio.duration, Math.max(0, audio.currentTime + Number(command.value || 0)));
      }
    } else if (command.type === 'seekTo') {
      if (isFinite(audio.duration)) audio.currentTime = Math.min(audio.duration, Math.max(0, Number(command.value || 0)));
    } else if (command.type === 'volume') {
      applyVolume(Math.round(Math.max(0, Math.min(1, Number(command.value) || 0)) * 100));
    } else if (command.type === 'loop') {
      repeatMode = command.value === 'Track' ? 'one' : command.value === 'Playlist' ? 'all' : 'off';
      applyRepeat();
    }
    syncMpris(true);
  });
}

// ---------- first-run onboarding ----------
for (const b of document.querySelectorAll('[data-onboard-source]')) {
  b.addEventListener('click', () => setSource(b.dataset.onboardSource));
}
for (const b of document.querySelectorAll('[data-onboard-theme]')) {
  b.addEventListener('click', () => {
    settings.theme = b.dataset.onboardTheme;
    saveSettings();
    applySettings();
    syncOnboardTheme();
  });
}
for (const b of document.querySelectorAll('[data-onboard-step]')) {
  b.addEventListener('click', () => setOnboardStep(Number(b.dataset.onboardStep)));
}
$('onboard-back')?.addEventListener('click', () => {
  if (onboardStep > 0) setOnboardStep(onboardStep - 1);
});
$('onboard-next')?.addEventListener('click', () => {
  if (onboardStep < ONBOARD_STEP_COUNT - 1) setOnboardStep(onboardStep + 1);
  else finishOnboarding({ search: true });
});
$('onboard-folder')?.addEventListener('click', chooseLocalFolder);
$('onboard-skip')?.addEventListener('click', () => finishOnboarding());
$('onboard-close')?.addEventListener('click', () => window.api.windowControls.close());
$('onboard-minimize')?.addEventListener('click', () => window.api.windowControls.minimize());
$('onboard-accent-custom')?.addEventListener('input', (e) => {
  const c = String(e.target.value || '').toLowerCase();
  if (!/^#[0-9a-f]{6}$/i.test(c)) return;
  settings.accent = c;
  saveSettings();
  applySettings();
  renderOnboardAccents();
});
$('btn-show-welcome')?.addEventListener('click', showOnboarding);
$('np-idle-search')?.addEventListener('click', focusSearch);

// ---------- boot ----------
applySettings();
applyRail();
loadState();
loadPlaylists();
loadLiked();
loadRecent();
loadLocal();
updateRailBadges();
setSource(musicSource);
const onboardingStarted = localStorage.getItem('openwave:onboarding') === '1';
if (localStorage.getItem('openwave:onboarded') !== '1'
    && (onboardingStarted || !hasLibraryData())) {
  localStorage.setItem('openwave:onboarding', '1');
  setView('welcome');
  window.api?.windowControls?.setWelcomeMode?.(true, !prefersReducedMotion());
  requestAnimationFrame(() => $('onboard-title')?.focus({ preventScroll: true }));
} else {
  localStorage.removeItem('openwave:onboarding');
  setView('home');
}
refreshNpLike();
refreshYtdlpStatus();
bootSystemCheck();
syncMpris(true);
initDiscord();

// resume last session: show the paused track and where it stopped
try {
  const r = getResume();
  if (r && r.id && queue[current] && queue[current].id === r.id) {
    const track = queue[current];
    npTitle.textContent = track.title;
    setPlayerArtist(npChannel, track);
    npThumb.src = artFor(track);
    npThumb.hidden = false;
    updateArtTint(track);
    timeCurrent.textContent = fmtTime(r.position || 0);
    if (r.duration) {
      timeTotal.textContent = fmtTime(r.duration);
      seek.value = Math.round(((r.position || 0) / r.duration) * 1000);
      updateRangeFill(seek);
    }
    setStatus('Paused where you left off — press Space to continue.');
  }
} catch { /* resume is best-effort */ }
updatePlayerIdle();

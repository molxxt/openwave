// ============================================================
//  OpenWave — main process
//  Runs in the background, owns the audio streaming proxy,
//  and talks to yt-dlp (which does the actual YouTube work).
// ============================================================
const { app, BrowserWindow, ipcMain, shell, Menu, dialog, screen, protocol } = require('electron');
const { execFile } = require('child_process');
const { Readable } = require('stream');
const path = require('path');
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { URL } = require('url');
const { createMpris } = require('./mpris');
const { createDiscordPresence } = require('./discord');

// Public Discord application ID for OpenWave. OPENWAVE_DISCORD_CLIENT_ID can
// override it for local testing; a malformed override falls back to the
// Settings → Integrations field instead of hiding it.
const DISCORD_CLIENT_ID = (process.env.OPENWAVE_DISCORD_CLIENT_ID || '1576390873460121681').trim();
const HAS_BUILTIN_DISCORD_ID = /^\d{17,20}$/.test(DISCORD_CLIENT_ID);
// Escape hatch for unusual Discord installs (Flatpak/Snap, custom socket).
const DISCORD_SOCKET_PATH = process.env.OPENWAVE_DISCORD_SOCKET || '';

let mainWindow = null;
let proxyServer = null;
let proxyPort = null;
let miniMode = false;
let miniWindowState = null;
let welcomeMode = false;
let welcomeWindowState = null;
let windowAnimation = null;
let windowSaveTimer = null;
let mpris = null;
let discord = null;

// OpenWave publishes its own MPRIS player below. Stop Chromium from also
// registering one, otherwise Linux desktops show two OpenWave entries. Keep
// Chromium's media session intact on Windows/macOS, where there is no MPRIS.
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('disable-features', 'MediaSessionService');
}

// The local library is served from a private scheme so the renderer never
// needs Node or raw file:// access. Register it before app readiness.
protocol.registerSchemesAsPrivileged([{
  scheme: 'openwave-local',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
}]);

// ----------------------------------------------------------
// yt-dlp helpers
// ----------------------------------------------------------

// yt-dlp resolution: prefer an update downloaded into userData, then the
// binary bundled with the app (extraResources), then whatever the OS provides.
const YTDLP_NAME = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp-linux';
const YTDLP_DOWNLOAD_NAME = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
let ytdlpPathCache = null;
let ytdlpUpdating = false;
let cookiePref = null; // optional --cookies-from-browser value (user preference)
let prefs = {};

function prefFile() { return path.join(app.getPath('userData'), 'openwave-prefs.json'); }
function readPrefs() {
  try { return JSON.parse(fs.readFileSync(prefFile(), 'utf8')) || {}; } catch { return {}; }
}
function writePrefs(patch) {
  prefs = { ...readPrefs(), ...patch };
  try { fs.writeFileSync(prefFile(), JSON.stringify(prefs)); } catch { /* best-effort */ }
  return prefs;
}
prefs = readPrefs();
cookiePref = prefs.cookies || null;

ipcMain.handle('ytcookies:get', () => cookiePref);
ipcMain.handle('ytcookies:set', (_event, browser) => {
  cookiePref = browser && browser !== 'none' ? String(browser) : null;
  writePrefs({ cookies: cookiePref });
  return cookiePref;
});

function downloadedYtdlpPath() { return path.join(app.getPath('userData'), 'bin', YTDLP_DOWNLOAD_NAME); }

function findYtDlp() {
  if (ytdlpPathCache) return ytdlpPathCache;
  if (process.env.YTDLP_PATH) return (ytdlpPathCache = process.env.YTDLP_PATH);

  const candidates = [];
  const downloaded = readPrefs().ytdlpPath || downloadedYtdlpPath();
  if (downloaded) candidates.push(downloaded);
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, YTDLP_NAME));
  candidates.push(path.join(__dirname, '..', 'build', YTDLP_NAME));
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        if (process.platform !== 'win32') { try { fs.chmodSync(p, 0o755); } catch { /* ignore */ } }
        return (ytdlpPathCache = p);
      }
    } catch { /* ignore */ }
  }
  return null; // caller falls back to the system 'yt-dlp'
}

function ytdlpSource() {
  const pathNow = findYtDlp();
  if (!pathNow) return 'system';
  const downloaded = path.join(app.getPath('userData'), 'bin', YTDLP_DOWNLOAD_NAME);
  if (path.resolve(pathNow) === path.resolve(downloaded) || readPrefs().ytdlpPath === pathNow) return 'downloaded';
  if (process.resourcesPath && pathNow.startsWith(process.resourcesPath)) return 'bundled';
  if (pathNow.includes(path.join('build', YTDLP_NAME))) return 'bundled';
  return process.env.YTDLP_PATH ? 'custom' : 'system';
}

function ytdlpVersion(bin = findYtDlp() || 'yt-dlp') {
  return new Promise((resolve, reject) => {
    execFile(bin, ['--version'], { timeout: 15000 }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout || '').trim() || null);
    });
  });
}

function ytdlpAssetName() {
  if (process.platform === 'win32') return 'yt-dlp.exe';
  if (process.platform === 'darwin') return 'yt-dlp_macos';
  return process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
}

async function downloadYtdlp(sender) {
  const asset = ytdlpAssetName();
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`;
  const dir = path.join(app.getPath('userData'), 'bin');
  const dest = path.join(dir, YTDLP_DOWNLOAD_NAME);
  const tmp = dest + '.download';
  await fs.promises.mkdir(dir, { recursive: true });
  const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'OpenWave-App' } });
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const out = fs.createWriteStream(tmp);
  let received = 0;
  try {
    for await (const chunk of res.body) {
      out.write(chunk);
      received += chunk.length;
      if (sender && !sender.isDestroyed()) {
        sender.send('ytdlp:progress', { received, total, percent: total ? Math.round(received / total * 100) : null });
      }
    }
    await new Promise((resolve, reject) => out.end((err) => err ? reject(err) : resolve()));
    if (process.platform !== 'win32') await fs.promises.chmod(tmp, 0o755);
    const backup = dest + '.old';
    await fs.promises.rm(backup, { force: true }).catch(() => {});
    let hadOld = false;
    try {
      await fs.promises.rename(dest, backup);
      hadOld = true;
    } catch { /* first install — nothing to back up */ }
    try {
      await fs.promises.rename(tmp, dest);
    } catch (err) {
      if (hadOld) await fs.promises.rename(backup, dest).catch(() => {});
      throw new Error('Could not replace the existing yt-dlp binary: ' + (err.message || err));
    }
    let version;
    try {
      version = await ytdlpVersion(dest);
    } catch (err) {
      await fs.promises.rm(dest, { force: true }).catch(() => {});
      if (hadOld) await fs.promises.rename(backup, dest).catch(() => {});
      throw new Error('The downloaded yt-dlp build did not run: ' + (err.message || err));
    }
    await fs.promises.rm(backup, { force: true }).catch(() => {});
    ytdlpPathCache = null;
    writePrefs({ ytdlpPath: dest });
    ytdlpPathCache = dest;
    return { path: dest, version, source: 'downloaded' };
  } catch (err) {
    out.destroy();
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/** Run yt-dlp with the given arguments, return stdout as a string. */
function ytdlp(args) {
  const full = [];
  if (cookiePref) full.push('--cookies-from-browser', cookiePref);
  full.push(...args);
  const bin = findYtDlp() || 'yt-dlp';
  return new Promise((resolve, reject) => {
    execFile(bin, full, { maxBuffer: 20 * 1024 * 1024, timeout: 45000 }, (err, stdout, stderr) => {
      if (err) {
        const msg = (stderr || err.message || '').trim();
        if (err.code === 'ENOENT') {
          reject(new Error('yt-dlp is not available. Install it and press Check again, or restart OpenWave.'));
        } else if (err.killed) {
          reject(new Error('yt-dlp took too long to respond. Check your connection and try again.'));
        } else {
          reject(new Error(msg || 'yt-dlp failed'));
        }
      } else {
        resolve(stdout);
      }
    });
  });
}

/** Parse yt-dlp --flat-playlist --dump-json output into track objects. */
/** Best thumbnail URL from a generic (non-YouTube) yt-dlp entry. */
function pickThumb(entry) {
  if (Array.isArray(entry.thumbnails) && entry.thumbnails.length) {
    const usable = entry.thumbnails.filter(t => t && t.url);
    return (usable[usable.length - 1] || usable[0]).url;
  }
  return entry.thumbnail || null;
}

function parseTracks(out, source = 'youtube', fallback = {}) {
  const tracks = [];
  for (const line of out.split('\n')) {
    if (!line.trim()) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (!entry || !entry.id) continue;
    tracks.push({
      id: entry.id,
      source,
      title: entry.title || 'Unknown title',
      channel: entry.uploader || entry.channel || fallback.channel || 'Unknown channel',
      channelUrl: entry.channel_url || entry.uploader_url || fallback.channelUrl || null,
      duration: entry.duration ?? null,
      thumb: source === 'youtube'
        ? `https://i.ytimg.com/vi/${entry.id}/mqdefault.jpg`
        : pickThumb(entry),
      url: source === 'youtube'
        ? `https://www.youtube.com/watch?v=${entry.id}`
        : (entry.url || entry.webpage_url || null),
    });
  }
  return tracks;
}

/** Search YouTube or SoundCloud. Returns a list of tracks. */
async function searchTracks(query, source = 'youtube', limit = 15) {
  const count = Math.max(1, Math.min(50, Number(limit) || 15));
  const prefix = source === 'soundcloud' ? `scsearch${count}:` : `ytsearch${count}:`;
  const base = [
    `${prefix}${query}`,
    '--flat-playlist',
    '--dump-json',
    '--no-warnings',
  ];
  let out;
  try {
    out = await ytdlp(base);
  } catch (err) {
    if (/sign in to confirm/i.test(err.message)) {
      // YouTube bot-check: the tv player client usually slips through
      out = await ytdlp(['--extractor-args', 'youtube:player_client=tv', ...base]);
    } else {
      throw err;
    }
  }
  return parseTracks(out, source);
}

// ----------------------------------------------------------
// Artist pages
// ----------------------------------------------------------

// Build a safe channel URL from the uploader URL we got with a track. A
// YouTube channel URL needs /videos; a SoundCloud profile needs /tracks.
function artistPageUrl(raw, source) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (mediaSourceForUrl(u.href) !== source) return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (source === 'youtube') {
    if (host !== 'youtube.com' && !host.endsWith('.youtube.com')) return null;
    const match = u.pathname.match(/^\/(?:@[^/]+|channel\/[^/]+|user\/[^/]+|c\/[^/]+)/);
    return match ? `https://www.youtube.com${match[0]}/videos` : null;
  }
  if (source === 'soundcloud') {
    if (host !== 'soundcloud.com' && host !== 'm.soundcloud.com') return null;
    const slug = u.pathname.split('/').filter(Boolean)[0];
    return slug ? `https://soundcloud.com/${slug}/tracks` : null;
  }
  return null;
}

// Channel names differ by source ("Artist - Topic", "ArtistVEVO", ...).
function artistKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\s*-\s*topic\s*$/i, '')
    .replace(/\s*vevo\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sameArtistName(a, b) {
  const x = artistKey(a);
  const y = artistKey(b);
  return !!x && !!y && x === y;
}

async function fetchArtistPage(name, source, pageUrl) {
  const out = await ytdlp([
    '--flat-playlist', '--dump-single-json', '--no-warnings',
    '--playlist-end', '30', pageUrl,
  ]);
  let data;
  try { data = JSON.parse(out); } catch { throw new Error('That artist page could not be read.'); }
  const entries = Array.isArray(data.entries) ? data.entries.filter(e => e && e.id) : [];
  if (!entries.length) throw new Error('That artist page has no playable tracks.');

  const pageName = data.uploader || data.channel || name;
  const lines = entries.map((entry) => JSON.stringify({
    ...entry,
    uploader: entry.uploader || pageName,
    channel: entry.channel || pageName,
    channel_url: entry.channel_url || pageUrl,
    uploader_url: entry.uploader_url || pageUrl,
  })).join('\n');
  const tracks = parseTracks(lines, source, { channel: name, channelUrl: pageUrl }).slice(0, 30);
  const avatar = pickThumb(data) || tracks.find(t => t.thumb)?.thumb || null;
  for (const track of tracks) if (!track.thumb) track.thumb = avatar;
  return { name, source, url: pageUrl, avatar, tracks };
}

async function searchArtist(name, source, channelUrl) {
  const clean = String(name || '').trim().slice(0, 160);
  if (!clean) throw new Error('No artist name was provided.');
  const pageUrl = artistPageUrl(channelUrl, source);

  // Prefer the real channel page: it gives a useful catalogue rather than a
  // handful of search results that merely mention the artist.
  if (pageUrl) {
    try {
      const page = await fetchArtistPage(clean, source, pageUrl);
      if (page.tracks.length) return page;
    } catch { /* fall back to a name search below */ }
  }

  const found = await searchTracks(clean, source, 30);
  const tracks = found.filter(t => sameArtistName(t.channel, clean));
  return {
    name: clean,
    source,
    url: pageUrl,
    avatar: tracks[0]?.thumb || null,
    tracks,
  };
}

// ----------------------------------------------------------
// Pasted links (YouTube videos / playlists, SoundCloud tracks / sets)
// ----------------------------------------------------------

const MEDIA_HOSTS = ['youtube.com', 'youtu.be', 'soundcloud.com', 'on.soundcloud.com'];

function mediaSourceForUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  if (!MEDIA_HOSTS.some((h) => host === h || host.endsWith('.' + h))) return null;
  return host.includes('soundcloud') ? 'soundcloud' : 'youtube';
}

function isPlaylistUrl(raw) {
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    if (host.includes('soundcloud')) return /\/(sets|albums)\//i.test(u.pathname);
    if (host.includes('youtu.be')) return false;
    const hasVideo = !!u.searchParams.get('v');
    return (u.pathname === '/playlist' || !!u.searchParams.get('list')) && !hasVideo;
  } catch { return false; }
}

function trackFromInfo(info, fallbackUrl, source) {
  const src = source || mediaSourceForUrl(info.webpage_url || fallbackUrl) || 'youtube';
  const id = info.id || info.display_id || crypto.createHash('sha1').update(String(fallbackUrl)).digest('hex').slice(0, 16);
  return {
    id,
    source: src,
    title: info.title || info.track || 'Unknown title',
    channel: info.uploader || info.channel || info.artist || 'Unknown channel',
    channelUrl: info.channel_url || info.uploader_url || null,
    duration: info.duration ?? null,
    thumb: src === 'youtube' ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : pickThumb(info),
    url: info.webpage_url || fallbackUrl,
  };
}

async function resolveMediaUrl(raw) {
  const url = String(raw || '').trim();
  const source = mediaSourceForUrl(url);
  if (!source) throw new Error('That link is not a YouTube or SoundCloud URL.');
  const playlist = isPlaylistUrl(url);
  const out = await ytdlp(playlist
    ? ['--flat-playlist', '--dump-single-json', '--no-warnings', '--playlist-end', '200', url]
    : ['--dump-single-json', '--no-playlist', '--no-warnings', url]);
  let data;
  try { data = JSON.parse(out); } catch { throw new Error('yt-dlp returned an unreadable response for that link.'); }
  if (playlist) {
    const entries = Array.isArray(data.entries) ? data.entries : [];
    const tracks = parseTracks(entries.map((entry) => JSON.stringify(entry)).join('\n'), source);
    if (!tracks.length) throw new Error('That playlist has no playable tracks.');
    return { type: 'playlist', name: data.title || 'Imported playlist', tracks };
  }
  return { type: 'track', track: trackFromInfo(data, url, source) };
}

// ----------------------------------------------------------
// Local music library
// ----------------------------------------------------------

const AUDIO_EXT = new Set(['.mp3', '.m4a', '.aac', '.flac', '.ogg', '.oga', '.opus', '.wav', '.wma', '.aiff', '.aif']);
const LOCAL_MIME = {
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
  '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav',
  '.wma': 'audio/x-ms-wma', '.aiff': 'audio/aiff', '.aif': 'audio/aiff',
};

function localUrlFor(file) {
  return 'openwave-local://audio/' + Buffer.from(file).toString('base64url');
}

function localMime(file) { return LOCAL_MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'; }

async function walkAudio(dir, out, limit = 5000) {
  if (out.length >= limit) return;
  let entries;
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (out.length >= limit) return;
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      await walkAudio(full, out, limit);
    } else if (entry.isFile() && AUDIO_EXT.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
}

async function localTrack(file) {
  const base = path.parse(file).name.replace(/_/g, ' ').trim();
  let title = base || 'Unknown title';
  let artist = '';
  const dash = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dash) { artist = dash[1].trim(); title = dash[2].trim(); }
  let album = '';
  let duration = null;
  try {
    const mm = require('music-metadata');
    const meta = await mm.parseFile(file, { duration: true, skipCovers: true });
    const common = meta.common || {};
    const format = meta.format || {};
    title = common.title || title;
    artist = common.artist || common.albumartist || artist;
    album = common.album || '';
    duration = Number.isFinite(format.duration) ? format.duration : null;
  } catch { /* unreadable tags — filename metadata is fine */ }
  const channel = [artist, album].filter(Boolean).join(' · ') || 'Local file';
  return {
    id: 'local:' + crypto.createHash('sha1').update(file).digest('hex').slice(0, 20),
    source: 'local',
    title,
    channel,
    artist: artist || null,
    album: album || null,
    duration,
    thumb: null,
    url: localUrlFor(file),
    localPath: file,
  };
}

async function scanLocalFolders(folders) {
  const files = [];
  for (const folder of [...new Set((folders || []).map(String))]) {
    try {
      const stat = await fs.promises.stat(folder);
      // collect one extra file so the UI can tell when the list is truncated
      if (stat.isDirectory()) await walkAudio(folder, files, 5001);
    } catch { /* folder moved or unreadable */ }
  }
  const truncated = files.length > 5000;
  const unique = [...new Set(files)].slice(0, 5000);
  const tracks = new Array(unique.length);
  let next = 0;
  const worker = async () => {
    while (next < unique.length) {
      const i = next++;
      tracks[i] = await localTrack(unique[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, unique.length) }, worker));
  tracks.sort((a, b) => (a.channel || '').localeCompare(b.channel || '') || a.title.localeCompare(b.title));
  return { tracks: tracks.filter(Boolean), truncated: files.length > 5000 };
}

function parseByteRange(value, size) {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(String(value || '').trim());
  if (!m) return null;
  let start;
  let end;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Number(m[2]);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) return null;
  return { start, end: Math.min(end, size - 1) };
}

async function handleLocalRequest(request) {
  try {
    const u = new URL(request.url);
    const token = u.pathname.replace(/^\/+/, '');
    const file = Buffer.from(token, 'base64url').toString('utf8');
    if (!file || !path.isAbsolute(file) || !AUDIO_EXT.has(path.extname(file).toLowerCase())) {
      return new Response('Not found', { status: 404 });
    }
    const stat = await fs.promises.stat(file);
    if (!stat.isFile()) return new Response('Not found', { status: 404 });
    const headers = {
      'Content-Type': localMime(file),
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    };
    if (request.method === 'HEAD') return new Response(null, { headers });
    const range = parseByteRange(request.headers.get('range'), stat.size);
    if (range) {
      headers['Content-Range'] = `bytes ${range.start}-${range.end}/${stat.size}`;
      headers['Content-Length'] = String(range.end - range.start + 1);
      const stream = fs.createReadStream(file, { start: range.start, end: range.end });
      return new Response(Readable.toWeb(stream), { status: 206, headers });
    }
    headers['Content-Length'] = String(stat.size);
    return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

// ----------------------------------------------------------
// Trending
// YouTube retired the /feed/trending page (it now redirects to
// the home page), so trending comes from YouTube Music's
// official "Top 100 Songs" chart playlist instead. yt-dlp reads
// it like any other playlist, so every entry is a real video id.
// ----------------------------------------------------------
const TRENDING_LIST = 'https://www.youtube.com/playlist?list=PL4fGSI1pDJn6O1LS0XSdF3RyO0Rq_LDeI';
const TRENDING_TTL = 3 * 60 * 60 * 1000; // charts move slowly — 3h is plenty

let trendingCache = null;

function trendingCacheFile() { return path.join(app.getPath('userData'), 'openwave-trending.json'); }

function readTrendingCache() {
  try {
    const raw = JSON.parse(fs.readFileSync(trendingCacheFile(), 'utf8'));
    if (Array.isArray(raw.tracks) && raw.tracks.length && Date.now() - (raw.at || 0) < TRENDING_TTL) {
      return raw.tracks;
    }
  } catch { /* no usable cache yet */ }
  return null;
}

async function fetchTrending() {
  if (trendingCache) return trendingCache;
  const cached = readTrendingCache();
  if (cached) { trendingCache = cached; return cached; }

  const out = await ytdlp([
    '--flat-playlist',
    '--dump-json',
    '--no-warnings',
    '--playlist-end', '24',
    TRENDING_LIST,
  ]);
  const tracks = parseTracks(out).slice(0, 12);
  if (!tracks.length) throw new Error('The charts playlist came back empty');
  trendingCache = tracks;
  try { fs.writeFileSync(trendingCacheFile(), JSON.stringify({ at: Date.now(), tracks })); } catch { /* best-effort */ }
  return tracks;
}

/** Resolve a track to a direct audio stream URL (best audio-only format). */
async function resolveStreamUrl(track) {
  const isSc = track.source === 'soundcloud';
  if (isSc && !track.url) throw new Error('This SoundCloud track is missing its link and cannot be played');
  const url = isSc ? track.url : `https://www.youtube.com/watch?v=${track.id}`;
  // SoundCloud serves some tracks as HLS (.m3u8) which <audio> can't play;
  // prefer anything progressive, only fall back to HLS if nothing else exists.
  const fmt = isSc ? 'bestaudio[protocol!^=m3u8]/bestaudio/best' : 'bestaudio/best';
  const base = [
    '-f', fmt,
    '--no-playlist',
    '--no-warnings',
    '-g', // print the direct media URL only
    url,
  ];
  let out;
  try {
    out = await ytdlp(base);
  } catch (err) {
    if (/sign in to confirm/i.test(err.message)) {
      // YouTube bot-check: retry with the tv player client before giving up
      try {
        out = await ytdlp(['--extractor-args', 'youtube:player_client=tv', ...base]);
      } catch {
        throw new Error('YouTube is asking for human verification. Open Settings \u2192 Playback \u2192 \u201cYouTube cookies\u201d and pick your browser \u2014 that fixes it permanently.');
      }
    } else {
      throw err;
    }
  }
  const streamUrl = out.split('\n').map(s => s.trim()).filter(Boolean).pop();
  if (!streamUrl) throw new Error('Could not resolve an audio stream for this track');
  if (isSc && (/\.m3u8/i.test(streamUrl) || /format=hls/i.test(streamUrl))) {
    throw new Error('This SoundCloud track is stream-only (HLS) and can\u2019t be played here — try another one');
  }
  return streamUrl;
}

// ------------------------------------------------------------
// Local streaming proxy
//
// We can't feed YouTube's URLs straight to the <audio> element
// (they expire, need special headers). So the main process runs
// a tiny HTTP server on localhost: the renderer asks for
// /stream/<id>, we forward the request upstream — including
// Range headers so seeking works — and pipe the bytes back.
// ------------------------------------------------------------

// videoId -> { url, title } currently registered on the proxy
const activeStreams = new Map();
const ACTIVE_TTL = 45 * 60 * 1000; // resolved URLs stay valid ~45 min
const prewarming = new Set(); // ids currently being resolved in the background

function activeEntry(track) {
  const entry = activeStreams.get(track.id);
  if (!entry || Date.now() - entry.ts > ACTIVE_TTL) return null;
  return entry;
}

async function resolveAndRegister(track) {
  if (!track.source) track.source = 'youtube';
  const streamUrl = await resolveStreamUrl(track);
  activeStreams.set(track.id, { url: streamUrl, title: track.title, ts: Date.now() });
  return `http://127.0.0.1:${proxyPort}/stream/${encodeURIComponent(track.id)}`;
}

function startProxyServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const parsed = new URL(req.url, `http://127.0.0.1`);
        const match = parsed.pathname.match(/^\/stream\/(.+)$/);
        if (!match) { res.writeHead(404); return res.end('not found'); }

        const id = decodeURIComponent(match[1]);
        const entry = activeStreams.get(id);
        if (!entry) { res.writeHead(404); return res.end('stream not registered'); }

        // Forward the request upstream with the headers YouTube cares about
        const headers = {
          'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
          'Referer': 'https://www.youtube.com/',
        };
        if (req.headers.range) headers['Range'] = req.headers.range;

        const upstream = new URL(entry.url);
        const client = upstream.protocol === 'https:' ? https : http;
        const ureq = client.get(upstream, { headers }, (ures) => {
          // Copy the important response headers through
          const pass = {};
          for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
            if (ures.headers[h]) pass[h] = ures.headers[h];
          }
          // CORS: lets the renderer attach a Web Audio analyser to the stream
          pass['Access-Control-Allow-Origin'] = '*';
          res.writeHead(ures.statusCode, pass);
          ures.pipe(res);
        });
        ureq.on('error', (e) => {
          console.error('proxy upstream error:', e.message);
          res.writeHead(502); res.end('upstream error');
        });
      } catch (e) {
        console.error('proxy error:', e);
        res.writeHead(500); res.end('proxy error');
      }
    });
    server.on('error', reject);
    // Port 0 = pick a free port automatically
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// ------------------------------------------------------------
// IPC API exposed to the renderer (UI) process
// ------------------------------------------------------------

ipcMain.handle('search:tracks', async (_event, query, source, limit) => {
  return searchTracks(
    String(query || '').trim(),
    source === 'soundcloud' ? 'soundcloud' : 'youtube',
    Math.max(1, Math.min(50, Number(limit) || 15)),
  );
});

ipcMain.handle('artist:tracks', async (_event, payload) => {
  const source = payload?.source === 'soundcloud' ? 'soundcloud' : 'youtube';
  return searchArtist(
    String(payload?.name || '').trim(),
    source,
    String(payload?.url || ''),
  );
});

ipcMain.handle('stream:resolve', async (_event, track) => {
  if (!track || !track.id) throw new Error('no track id');
  const cached = activeEntry(track);
  if (cached) return `http://127.0.0.1:${proxyPort}/stream/${encodeURIComponent(track.id)}`;
  return resolveAndRegister(track);
});

// resolve the next song in the background so switching is instant
ipcMain.handle('stream:prewarm', async (_event, track) => {
  if (!track || !track.id) return;
  if (activeEntry(track) || prewarming.has(track.id)) return;
  prewarming.add(track.id);
  try { await resolveAndRegister(track); } catch { /* best-effort */ }
  finally { prewarming.delete(track.id); }
});

ipcMain.handle('url:resolve', async (_event, url) => resolveMediaUrl(url));

ipcMain.handle('local:pickFolder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Add a music folder',
    properties: ['openDirectory'],
  });
  return result.canceled ? null : result.filePaths[0] || null;
});

ipcMain.handle('local:scan', async (_event, folders) => {
  if (!Array.isArray(folders)) throw new Error('No folders to scan');
  return scanLocalFolders(folders.slice(0, 50));
});

ipcMain.handle('ytdlp:status', async () => {
  const bin = findYtDlp() || 'yt-dlp';
  try {
    const version = await ytdlpVersion(bin);
    return { ok: true, version, path: bin, source: ytdlpSource() };
  } catch (err) {
    return { ok: false, version: null, path: bin, source: ytdlpSource(), error: String(err.message || err) };
  }
});

ipcMain.handle('ytdlp:update', async (event) => {
  if (ytdlpUpdating) throw new Error('An update is already in progress.');
  ytdlpUpdating = true;
  try {
    const result = await downloadYtdlp(event.sender);
    return { ok: true, ...result };
  } finally {
    ytdlpUpdating = false;
  }
});

ipcMain.on('mpris:update', (_event, state) => {
  if (mpris) mpris.update(state);
});

// Discord Rich Presence: the renderer owns the playback truth, the main
// process owns the local Discord IPC connection. The client ID is public.
ipcMain.handle('discord:configure', (_event, options) => {
  if (!discord) return { state: 'disabled', detail: '' };
  const opts = options && typeof options === 'object' ? options : {};
  const typedId = typeof opts.clientId === 'string' ? opts.clientId.trim() : '';
  return discord.configure({
    enabled: !!opts.enabled,
    clientId: HAS_BUILTIN_DISCORD_ID ? DISCORD_CLIENT_ID : typedId,
  });
});

ipcMain.handle('discord:info', () => ({
  builtIn: HAS_BUILTIN_DISCORD_ID,
  status: discord ? discord.status() : { state: 'disabled', detail: '' },
}));

ipcMain.on('discord:update', (_event, state) => {
  if (discord) discord.setActivity(state);
});

ipcMain.handle('app:openExternal', (_event, url) => {
  if (typeof url === 'string' && url.startsWith('https://')) shell.openExternal(url);
});

ipcMain.handle('trending:youtube', () => fetchTrending());

// ----------------------------------------------------------
// Lyrics — lrclib.net (free, open, no key). Returns time-synced
// LRC when the database has it, plain text otherwise.
// ----------------------------------------------------------
function lyricQuery(track) {
  const title = String(track.title || '')
    .replace(/\s*[([][^)\]]*(official|lyric|lyrics|video|audio|visuali[sz]er|remaster|explicit|mv|clip)[^)\]]*[)\]]/gi, ' ')
    .replace(/\s+(feat\.?|ft\.?|featuring)\s+.*$/i, '')
    .replace(/\s*[-–|]\s*(official|lyrics?|video|audio|visualizer|mv).*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const artist = String(track.channel || '')
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\s*vevo$/i, '')
    .trim();
  return { title, artist };
}

async function lrclib(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'OpenWave (https://github.com/molxxt/openwave)' } });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

// rank a lrclib hit: synced lyrics win, then the closest duration
function lyricRank(entry, dur) {
  let score = entry.syncedLyrics ? 0 : 100;
  if (dur && entry.duration) {
    const diff = Math.abs(entry.duration - dur);
    score += diff > 20 ? 40 : diff / 5;
  }
  return score;
}

ipcMain.handle('lyrics:find', async (_event, track) => {
  if (!track || !track.title) return null;
  const { title, artist } = lyricQuery(track);
  const dur = Math.round(Number(track.duration) || 0);
  if (!title) return null;

  // YouTube titles are usually "Artist - Song"; lrclib indexes the song
  // alone, so try the whole title as well as each side of the dash.
  const variants = [];
  const addVariant = (value) => {
    const v = String(value || '').trim();
    if (v && !variants.includes(v)) variants.push(v);
  };
  addVariant(title);
  title.split(/\s+[-–—]\s+/).forEach(addVariant);

  const urls = [];
  for (const v of variants) {
    if (artist && dur) {
      urls.push('https://lrclib.net/api/get?artist_name=' + encodeURIComponent(artist)
        + '&track_name=' + encodeURIComponent(v) + '&duration=' + dur);
    }
  }
  for (const v of variants) {
    const params = new URLSearchParams({ track_name: v });
    if (artist) params.set('artist_name', artist);
    urls.push('https://lrclib.net/api/search?' + params.toString());
  }
  for (const v of variants) {
    const q = (v + ' ' + artist).trim();
    urls.push('https://lrclib.net/api/search?' + new URLSearchParams({ q }).toString());
  }

  let fallback = null;
  for (const url of urls) {
    const data = await lrclib(url);
    const list = (Array.isArray(data) ? data : data ? [data] : [])
      .filter((d) => d && (d.syncedLyrics || d.plainLyrics || d.instrumental));
    if (!list.length) continue;
    list.sort((a, b) => lyricRank(a, dur) - lyricRank(b, dur));
    const best = list[0];
    const payload = {
      synced: best.syncedLyrics || null,
      plain: best.plainLyrics || null,
      instrumental: !best.syncedLyrics && !best.plainLyrics,
    };
    if (payload.synced) return payload;   // synced always wins
    if (!fallback) fallback = payload;
  }
  return fallback;
});

ipcMain.handle('app:version', () => app.getVersion());

// update check: latest GitHub release vs running version (repo is public)
const GITHUB_REPO = 'molxxt/openwave';
ipcMain.handle('updates:check', async () => {
  // first verify the repo exists and is public (a 404 here means private/missing)
  const repoRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}`, {
    headers: { 'User-Agent': 'OpenWave-App' },
    signal: AbortSignal.timeout(10000),
  });
  if (!repoRes.ok) throw new Error('repo-not-found');

  // /releases/latest 404s when the repo has zero published releases
  const relRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
    headers: { 'User-Agent': 'OpenWave-App' },
    signal: AbortSignal.timeout(10000),
  });
  if (!relRes.ok) {
    return { latest: null, url: `https://github.com/${GITHUB_REPO}/releases`, currentVersion: app.getVersion() };
  }
  const data = await relRes.json();
  return {
    latest: data.tag_name,
    url: data.html_url || `https://github.com/${GITHUB_REPO}`,
    currentVersion: app.getVersion(),
  };
});

// page zoom used by the Interface scale setting
ipcMain.on('ui:setZoom', (event, factor) => {
  const f = Math.min(1.5, Math.max(0.8, Number(factor) || 1));
  if (!event.sender.isDestroyed()) event.sender.setZoomFactor(f);
});

// keep the window's background color in sync with the chosen theme (no startup flash)
ipcMain.on('theme:background', (_event, theme) => {
  if (!mainWindow || ROUNDED_WINDOW) return; // keep the alpha channel intact
  const color = theme === 'light' ? '#f4f4f6' : theme === 'oled' ? '#000000' : '#121212';
  mainWindow.setBackgroundColor(color);
});

// startup system check: is yt-dlp available? is ffmpeg?
ipcMain.handle('system:check', () => new Promise((resolve) => {
  execFile(findYtDlp() || 'yt-dlp', ['--version'], { timeout: 15000 }, (err, stdout) => {
    const ytdlpVersion = err ? null : String(stdout || '').trim() || null;
    execFile('ffmpeg', ['-version'], { timeout: 15000 }, (err2) => {
      resolve({ ytdlpVersion, ffmpeg: !err2, ytdlpPath: findYtDlp(), ytdlpSource: ytdlpSource() });
    });
  });
}));

// window controls for the frameless-style top bar buttons
ipcMain.on('window:minimize', () => { if (mainWindow) mainWindow.minimize(); });
ipcMain.on('window:close', () => { if (mainWindow) mainWindow.close(); });

ipcMain.on('window:maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});

// ------------------------------------------------------------
// Welcome window
// The first-run flow owns a smaller, centered window. We animate between
// that size and the user's normal window instead of snapping, and keep the
// normal geometry in memory so closing during setup never saves the small size.
// ------------------------------------------------------------

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function cancelWindowAnimation() {
  if (!windowAnimation) return;
  clearTimeout(windowAnimation.timer);
  const resolve = windowAnimation.resolve;
  windowAnimation = null;
  resolve();
}

function animateWindowBounds(target, duration = 380) {
  return new Promise((resolve) => {
    cancelWindowAnimation();
    if (!mainWindow || mainWindow.isDestroyed()) { resolve(); return; }
    if (!duration) {
      mainWindow.setBounds(target, false);
      resolve();
      return;
    }
    const start = mainWindow.getBounds();
    const state = {
      started: Date.now(),
      timer: null,
      resolve,
    };
    windowAnimation = state;
    const tick = () => {
      if (windowAnimation !== state) return;
      if (!mainWindow || mainWindow.isDestroyed()) {
        windowAnimation = null;
        resolve();
        return;
      }
      const t = Math.min(1, (Date.now() - state.started) / duration);
      const eased = easeOutCubic(t);
      mainWindow.setBounds({
        x: Math.round(start.x + (target.x - start.x) * eased),
        y: Math.round(start.y + (target.y - start.y) * eased),
        width: Math.round(start.width + (target.width - start.width) * eased),
        height: Math.round(start.height + (target.height - start.height) * eased),
      }, false);
      if (t < 1) {
        state.timer = setTimeout(tick, 16);
      } else {
        windowAnimation = null;
        resolve();
      }
    };
    tick();
  });
}

function welcomeBounds(saved = {}) {
  const width = Math.max(720, Number(saved.width) || 1100);
  const height = Math.max(520, Number(saved.height) || 720);
  const display = screen.getDisplayMatching({
    x: Number.isFinite(Number(saved.x)) ? Number(saved.x) : 0,
    y: Number.isFinite(Number(saved.y)) ? Number(saved.y) : 0,
    width,
    height,
  }).workArea;
  const targetWidth = Math.max(720, Math.min(880, width - 120, display.width - 40));
  const targetHeight = Math.max(520, Math.min(640, height - 80, display.height - 40));
  return {
    x: display.x + Math.round((display.width - targetWidth) / 2),
    y: display.y + Math.round((display.height - targetHeight) / 2),
    width: targetWidth,
    height: targetHeight,
  };
}

async function enterWelcomeMode(animate = true) {
  if (!mainWindow || mainWindow.isDestroyed() || welcomeMode) return;
  welcomeWindowState = {
    bounds: mainWindow.getNormalBounds(),
    maximized: mainWindow.isMaximized(),
  };
  welcomeMode = true;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  await animateWindowBounds(welcomeBounds(welcomeWindowState.bounds), animate ? 340 : 0);
}

async function leaveWelcomeMode(animate = true) {
  if (!mainWindow || mainWindow.isDestroyed() || !welcomeMode) return;
  const saved = welcomeWindowState;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  const target = saved?.bounds || { width: 1100, height: 720, x: 0, y: 0 };
  await animateWindowBounds(target, animate ? 420 : 0);
  welcomeMode = false;
  welcomeWindowState = null;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (saved?.maximized) mainWindow.maximize();
  saveWindowState();
}

ipcMain.handle('window:welcome', async (_event, enabled, animate = true) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (enabled) await enterWelcomeMode(animate !== false);
  else await leaveWelcomeMode(animate !== false);
  return welcomeMode;
});

// compact always-on-top mini player. We resize the same window instead of
// opening a second one, so playback and Web Audio state stay untouched.
ipcMain.on('window:mini', (_event, enabled) => {
  if (!mainWindow) return;
  enabled = !!enabled;
  if (enabled === miniMode) return;
  if (enabled) {
    miniWindowState = {
      bounds: mainWindow.getNormalBounds(),
      maximized: mainWindow.isMaximized(),
    };
    saveWindowState(); // keep the full-size geometry even if the app quits while mini
    if (miniWindowState.maximized) mainWindow.unmaximize();
    miniMode = true;
    mainWindow.setAlwaysOnTop(true, 'floating');
    mainWindow.setResizable(false);
    mainWindow.setMinimumSize(420, 150);
    mainWindow.setSize(420, 150, true);
    mainWindow.center();
  } else {
    miniMode = false;
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setResizable(true);
    mainWindow.setMinimumSize(720, 520);
    const saved = miniWindowState;
    miniWindowState = null;
    if (saved?.bounds) mainWindow.setBounds(saved.bounds, true);
    if (saved?.maximized) mainWindow.maximize();
  }
});

// ------------------------------------------------------------
// App lifecycle
// ------------------------------------------------------------

// Linux gets a transparent window so the page can round its corners.
const ROUNDED_WINDOW = process.platform === 'linux';

function sanitizedWindowBounds(saved) {
  if (!saved) return null;
  let width = Number(saved.width);
  let height = Number(saved.height);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  width = Math.max(720, Math.round(width));
  height = Math.max(520, Math.round(height));
  if (!Number.isFinite(Number(saved.x)) || !Number.isFinite(Number(saved.y))) return { width, height };
  const display = screen.getDisplayMatching({
    x: Math.round(Number(saved.x)), y: Math.round(Number(saved.y)), width, height,
  }).workArea;
  width = Math.min(width, display.width);
  height = Math.min(height, display.height);
  const x = Math.min(Math.max(Math.round(Number(saved.x)), display.x), display.x + display.width - width);
  const y = Math.min(Math.max(Math.round(Number(saved.y)), display.y), display.y + display.height - height);
  return { x, y, width, height };
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed() || miniMode || welcomeMode || windowAnimation) return;
  const bounds = mainWindow.getNormalBounds();
  writePrefs({ window: { bounds, maximized: mainWindow.isMaximized() } });
}

function scheduleWindowStateSave() {
  clearTimeout(windowSaveTimer);
  windowSaveTimer = setTimeout(saveWindowState, 350);
}

function initMpris() {
  try {
    mpris = createMpris({
      send: (command) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('mpris:command', command);
      },
      show: () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      },
      quit: () => app.quit(),
    });
  } catch (err) {
    console.warn('MPRIS unavailable:', err.message);
  }
}

function initDiscord() {
  discord = createDiscordPresence({
    socketPaths: DISCORD_SOCKET_PATH ? [DISCORD_SOCKET_PATH] : null,
    onStatus: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('discord:status', status);
      }
    },
  });
}

function createWindow() {
  const saved = readPrefs().window || {};
  const bounds = sanitizedWindowBounds(saved.bounds);
  const options = {
    width: bounds?.width || 1100,
    height: bounds?.height || 720,
    minWidth: 720,
    minHeight: 520,
    title: 'OpenWave',
    frame: false,        // no OS title bar — the app draws its own
    autoHideMenuBar: true,
    show: false,         // reveal after the first paint so the splash never flashes white
    // a transparent surface lets the page round its own corners; only Linux
    // needs it, Windows 11 already rounds frameless windows at the OS level
    transparent: ROUNDED_WINDOW,
    backgroundColor: ROUNDED_WINDOW ? '#00000000' : '#121218',
    icon: path.join(__dirname, 'assets', 'icon.png'), // taskbar / dock icon while running
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, // renderer can't touch Node directly (safe by default)
      nodeIntegration: false,
    },
  };
  if (bounds?.x != null) { options.x = bounds.x; options.y = bounds.y; }
  mainWindow = new BrowserWindow(options);
  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  // square off the corners while maximized — otherwise the desktop peeks through
  const sendMaximized = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized', mainWindow.isMaximized());
    }
  };
  mainWindow.on('maximize', () => { sendMaximized(); scheduleWindowStateSave(); });
  mainWindow.on('unmaximize', () => { sendMaximized(); scheduleWindowStateSave(); });
  mainWindow.on('resize', scheduleWindowStateSave);
  mainWindow.on('move', scheduleWindowStateSave);
  mainWindow.on('close', saveWindowState);
  mainWindow.on('closed', () => {
    cancelWindowAnimation();
    welcomeMode = false;
    welcomeWindowState = null;
    mainWindow = null;
    if (discord) discord.setActivity(null);
  });

  mainWindow.once('ready-to-show', () => {
    if (saved.maximized && !welcomeMode) mainWindow.maximize();
    if (!mainWindow.isVisible()) mainWindow.show();
    scheduleWindowStateSave(); // persist the first-run size even without a resize
  });

  // With no application menu, Chromium's edit shortcuts die on Linux.
  // Re-wire the standard text-editing keys manually.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const wc = mainWindow.webContents;
    const key = (input.key || '').toLowerCase();
    if (input.control || input.meta) {
      const cmd = { c: 'copy', x: 'cut', v: 'paste', a: 'selectAll', z: 'undo', y: 'redo' }[key];
      if (cmd) {
        wc[cmd]();
        event.preventDefault();
      }
    }
  });
}

app.whenReady().then(async () => {
  proxyServer = await startProxyServer();
  proxyPort = proxyServer.address().port;
  protocol.handle('openwave-local', handleLocalRequest);
  // Remove the default File/Edit/View menu bar
  Menu.setApplicationMenu(null);
  createWindow();
  initDiscord();
  initMpris();

  app.on('activate', () => {
    // macOS convention: re-create the window when the dock icon is clicked
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  // Standard: quit on Linux/Windows when all windows are closed
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', saveWindowState);

app.on('will-quit', () => {
  clearTimeout(windowSaveTimer);
  saveWindowState();
  if (discord) { discord.destroy(); discord = null; }
  if (proxyServer) proxyServer.close();
});

// ============================================================
//  OpenWave — Discord Rich Presence
//  A small, dependency-free Discord IPC client. It connects to the
//  desktop Discord client over its local socket, publishes the
//  current track, and reconnects quietly if Discord restarts.
// ============================================================
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;
const MAX_FRAME = 1024 * 1024;
const CLIENT_ID_RE = /^\d{17,20}$/;
const RETRY_MS = 15000;
const HANDSHAKE_TIMEOUT = 10000;
const ACTIVITY_INTERVAL = 4000;
const GITHUB_URL = 'https://github.com/molxxt/openwave';

/** Discord socket locations, in the order the desktop client usually uses them. */
function candidateSockets() {
  const names = [];
  for (const prefix of ['discord-ipc', 'discord-ptb-ipc', 'discord-canary-ipc']) {
    for (let i = 0; i < 10; i++) names.push(`${prefix}-${i}`);
  }
  if (process.platform === 'win32') {
    return names.map((name) => `\\\\.\\pipe\\${name}`);
  }

  const dirs = [];
  const add = (dir) => {
    if (dir && !dirs.includes(dir)) dirs.push(dir);
  };
  const runtime = process.env.XDG_RUNTIME_DIR;
  if (runtime) {
    add(runtime);
    add(path.join(runtime, 'app', 'com.discordapp.Discord'));
    add(path.join(runtime, 'snap.discord'));
  }
  add(os.tmpdir());
  add('/tmp');
  if (typeof process.getuid === 'function') {
    const uid = process.getuid();
    add(`/run/user/${uid}`);
    add(`/run/user/${uid}/app/com.discordapp.Discord`);
    add(`/run/user/${uid}/snap.discord`);
  }
  return dirs.flatMap((dir) => names.map((name) => path.join(dir, name)));
}

function existingSockets() {
  if (process.platform === 'win32') return candidateSockets();
  return candidateSockets().filter((socketPath) => {
    try { return fs.existsSync(socketPath); } catch { return false; }
  });
}

function encodeFrame(op, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.allocUnsafe(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

function clean(value, fallback) {
  let text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  if (!text) text = fallback || 'OpenWave';
  if (text.length < 2) text += '\u00a0';
  return text.slice(0, 128);
}

function cleanImage(value) {
  const url = String(value == null ? '' : value).trim();
  if (!/^https:\/\//i.test(url)) return '';
  return url.slice(0, 2048);
}

/** Turn the tiny renderer snapshot into a Discord activity object. */
function buildActivity(state) {
  if (!state || !state.title) return null;
  const playing = !!state.playing;
  const artist = clean(state.artist || 'OpenWave', 'OpenWave');
  const title = clean(state.title, 'Unknown track');
  const art = cleanImage(state.art);
  const position = Number(state.position);
  const duration = Number(state.duration);
  const assets = {
    large_image: art || 'openwave',
    large_text: art ? title : 'OpenWave',
  };
  if (art) {
    assets.small_image = 'openwave';
    assets.small_text = 'OpenWave';
  }
  const activity = {
    type: 2, // Listening
    details: title,
    state: playing ? artist : clean(`${artist} · Paused`, 'Paused'),
    status_display_type: 2, // show the song title in Discord's status text
    assets,
    instance: false,
    buttons: [{ label: 'Get OpenWave', url: GITHUB_URL }],
  };

  if (playing) {
    if (Number.isFinite(position) && position >= 0) {
      const at = Number.isFinite(state.at) && state.at > 0 ? state.at : Date.now();
      const start = Math.round(at - position * 1000);
      activity.timestamps = { start };
      if (Number.isFinite(duration) && duration > 0) {
        const end = start + Math.round(duration * 1000);
        if (end > start + 1000) activity.timestamps.end = end;
      }
    }
  }
  return activity;
}

/**
 * Create the presence controller.
 * options: { onStatus, retryMs, socketPaths } — socketPaths/retryMs are for tests.
 */
function createDiscordPresence({ onStatus, retryMs = RETRY_MS, socketPaths = null } = {}) {
  let enabled = false;
  let clientId = '';
  let socket = null;
  let ready = false;
  let destroyed = false;
  let retryTimer = null;
  let handshakeTimer = null;
  let rateTimer = null;
  let buffer = Buffer.alloc(0);
  let activity = null;
  let lastSent = null;
  let lastSentState = null;
  let lastSentAt = 0;
  let status = { state: 'disabled', detail: '' };

  function emit(state, detail = '') {
    if (status.state === state && status.detail === detail) return;
    status = { state, detail };
    try { onStatus?.({ ...status }); } catch { /* status is best-effort */ }
  }

  function clearRetry() {
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  }

  function clearHandshake() {
    if (handshakeTimer) { clearTimeout(handshakeTimer); handshakeTimer = null; }
  }

  function clearRate() {
    if (rateTimer) { clearTimeout(rateTimer); rateTimer = null; }
  }

  function schedule() {
    if (!enabled || destroyed || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, Math.max(1000, Number(retryMs) || RETRY_MS));
  }

  function stopSocket(clearActivity) {
    clearRetry();
    clearHandshake();
    clearRate();
    const s = socket;
    socket = null;
    const wasReady = ready;
    ready = false;
    buffer = Buffer.alloc(0);
    lastSent = null;
    lastSentState = null;
    lastSentAt = 0;
    if (!s) return;
    if (clearActivity && wasReady) {
      try {
        s.write(encodeFrame(OP_FRAME, {
          cmd: 'SET_ACTIVITY',
          args: { pid: process.pid, activity: null },
          nonce: randomUUID(),
        }));
      } catch { /* socket already gone */ }
    }
    try { s.end(); } catch { try { s.destroy(); } catch { /* ignore */ } }
    const timer = setTimeout(() => {
      try { if (!s.destroyed) s.destroy(); } catch { /* ignore */ }
    }, 300);
    timer.unref?.();
  }

  function sendCurrent() {
    if (!socket || !ready) return;
    const payload = buildActivity(activity);
    const key = JSON.stringify(payload);
    if (key === lastSent) return;
    const now = Date.now();
    const stateKey = payload ? `${payload.details}\u0000${payload.state}\u0000${payload.assets?.large_image || ''}` : null;
    if (payload && stateKey === lastSentState && now - lastSentAt < ACTIVITY_INTERVAL) {
      if (!rateTimer) {
        rateTimer = setTimeout(() => {
          rateTimer = null;
          sendCurrent();
        }, ACTIVITY_INTERVAL - (now - lastSentAt));
        rateTimer.unref?.();
      }
      return;
    }
    clearRate();
    try {
      socket.write(encodeFrame(OP_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity: payload },
        nonce: randomUUID(),
      }));
      lastSent = key;
      lastSentState = stateKey;
      lastSentAt = now;
    } catch {
      try { socket.destroy(); } catch { /* close handler reconnects */ }
    }
  }

  function handleFrame(op, body) {
    if (op === OP_PING) {
      let data = {};
      try { data = body ? JSON.parse(body) : {}; } catch { /* pong with empty payload */ }
      if (socket) {
        try { socket.write(encodeFrame(OP_PONG, data)); } catch { /* ignore */ }
      }
      return;
    }
    if (op === OP_CLOSE) {
      try { socket?.destroy(); } catch { /* ignore */ }
      return;
    }
    if (op !== OP_FRAME) return;
    let message;
    try { message = JSON.parse(body); } catch { return; }
    if (!message || typeof message !== 'object') return;

    if (message.evt === 'READY') {
      clearHandshake();
      ready = true;
      lastSent = null;
      lastSentState = null;
      lastSentAt = 0;
      emit('connected');
      sendCurrent();
      return;
    }
    if (message.evt === 'ERROR') {
      const detail = message.data && (message.data.message || message.data.code);
      emit('error', clean(detail || 'Discord rejected the activity.', 'Discord rejected the activity.'));
    }
  }

  function onData(chunk) {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 8) {
      const op = buffer.readInt32LE(0);
      const length = buffer.readInt32LE(4);
      if (length < 0 || length > MAX_FRAME) {
        try { socket?.destroy(); } catch { /* ignore */ }
        return;
      }
      if (buffer.length < length + 8) return;
      const body = buffer.subarray(8, length + 8).toString('utf8');
      buffer = buffer.subarray(length + 8);
      handleFrame(op, body);
    }
  }

  function tryConnect(paths, index) {
    if (!enabled || destroyed || socket) return;
    if (index >= paths.length) {
      emit('disconnected', 'Open the Discord desktop app to show your activity.');
      schedule();
      return;
    }

    let s;
    try {
      s = net.createConnection(paths[index]);
    } catch {
      tryConnect(paths, index + 1);
      return;
    }
    socket = s;
    let opened = false;

    s.once('connect', () => {
      opened = true;
      if (socket !== s) return;
      buffer = Buffer.alloc(0);
      ready = false;
      lastSent = null;
      try { s.setNoDelay(true); } catch { /* optional */ }
      try {
        s.write(encodeFrame(OP_HANDSHAKE, { v: 1, client_id: clientId }));
      } catch {
        try { s.destroy(); } catch { /* ignore */ }
        return;
      }
      handshakeTimer = setTimeout(() => {
        if (socket === s && !ready) {
          try { s.destroy(); } catch { /* ignore */ }
        }
      }, HANDSHAKE_TIMEOUT);
      handshakeTimer.unref?.();
      emit('connecting', 'Waiting for Discord to accept the connection.');
    });

    s.on('data', (chunk) => {
      if (socket === s) onData(chunk);
    });

    s.once('error', () => {
      if (socket !== s) return;
      socket = null;
      clearHandshake();
      try { s.destroy(); } catch { /* ignore */ }
      if (enabled && !destroyed) tryConnect(paths, index + 1);
    });

    s.once('close', () => {
      if (socket !== s) return;
      socket = null;
      ready = false;
      buffer = Buffer.alloc(0);
      clearHandshake();
      if (enabled && !destroyed) {
        emit('disconnected', opened ? 'Discord connection closed.' : 'Open the Discord desktop app to show your activity.');
        schedule();
      }
    });
  }

  function connect() {
    if (!enabled || destroyed || socket || !CLIENT_ID_RE.test(clientId)) return;
    const paths = Array.isArray(socketPaths) ? socketPaths : existingSockets();
    if (!paths.length) {
      emit('disconnected', 'Open the Discord desktop app to show your activity.');
      schedule();
      return;
    }
    emit('connecting', 'Looking for Discord…');
    tryConnect(paths, 0);
  }

  function restart() {
    stopSocket(true);
    lastSent = null;
    emit('connecting', 'Looking for Discord…');
    connect();
  }

  function configure(options = {}) {
    if (destroyed) return { ...status };
    const nextEnabled = !!options.enabled;
    const nextId = String(options.clientId || '').trim();
    const changed = nextEnabled !== enabled || nextId !== clientId;
    enabled = nextEnabled;
    clientId = nextId;

    if (!enabled) {
      stopSocket(true);
      emit('disabled');
      return { ...status };
    }
    if (!CLIENT_ID_RE.test(clientId)) {
      stopSocket(true);
      emit('unconfigured', 'Add a Discord application ID to turn this on.');
      return { ...status };
    }
    if (changed || (!socket && !retryTimer)) restart();
    return { ...status };
  }

  function setActivity(next) {
    activity = next && typeof next === 'object'
      ? {
          title: String(next.title || '').slice(0, 256),
          artist: String(next.artist || '').slice(0, 256),
          art: String(next.art || '').slice(0, 2048),
          playing: !!next.playing,
          position: Number(next.position),
          duration: Number(next.duration),
          at: Date.now(),
        }
      : null;
    if (ready) sendCurrent();
  }

  function destroy() {
    destroyed = true;
    enabled = false;
    stopSocket(true);
    emit('disabled');
  }

  return {
    configure,
    setActivity,
    destroy,
    status: () => ({ ...status }),
  };
}

module.exports = { createDiscordPresence, buildActivity, candidateSockets };

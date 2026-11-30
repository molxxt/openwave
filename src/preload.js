// preload.js — the security bridge between UI and the Electron main process.
// Exposes ONLY the small set of functions the UI needs, nothing else.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  searchTracks: (query, source, limit) => ipcRenderer.invoke('search:tracks', query, source, limit),
  artistTracks: (artist) => ipcRenderer.invoke('artist:tracks', artist),
  resolveUrl: (url) => ipcRenderer.invoke('url:resolve', url),
  trendingYouTube: () => ipcRenderer.invoke('trending:youtube'),
  findLyrics: (track) => ipcRenderer.invoke('lyrics:find', track),
  checkSystem: () => ipcRenderer.invoke('system:check'),
  getVersion: () => ipcRenderer.invoke('app:version'),
  prewarmStream: (track) => ipcRenderer.invoke('stream:prewarm', track),
  checkUpdates: () => ipcRenderer.invoke('updates:check'),
  setYtCookies: (browser) => ipcRenderer.invoke('ytcookies:set', browser),
  getYtCookies: () => ipcRenderer.invoke('ytcookies:get'),
  getYtdlpStatus: () => ipcRenderer.invoke('ytdlp:status'),
  updateYtdlp: () => ipcRenderer.invoke('ytdlp:update'),
  onYtdlpProgress: (cb) => {
    const handler = (_e, value) => cb(value);
    ipcRenderer.on('ytdlp:progress', handler);
    return () => ipcRenderer.removeListener('ytdlp:progress', handler);
  },
  pickLocalFolder: () => ipcRenderer.invoke('local:pickFolder'),
  scanLocal: (folders) => ipcRenderer.invoke('local:scan', folders),
  setBackground: (theme) => ipcRenderer.send('theme:background', theme),
  setZoom: (factor) => ipcRenderer.send('ui:setZoom', factor),
  resolveStream: (track) => ipcRenderer.invoke('stream:resolve', track),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  updateMpris: (state) => ipcRenderer.send('mpris:update', state),
  onMprisCommand: (cb) => {
    const handler = (_e, command) => cb(command);
    ipcRenderer.on('mpris:command', handler);
    return () => ipcRenderer.removeListener('mpris:command', handler);
  },
  configureDiscord: (options) => ipcRenderer.invoke('discord:configure', options),
  getDiscordInfo: () => ipcRenderer.invoke('discord:info'),
  updateDiscord: (state) => ipcRenderer.send('discord:update', state),
  onDiscordStatus: (cb) => {
    const handler = (_e, status) => cb(status);
    ipcRenderer.on('discord:status', handler);
    return () => ipcRenderer.removeListener('discord:status', handler);
  },
  platform: process.platform,
  windowControls: {
    minimize: () => ipcRenderer.send('window:minimize'),
    close: () => ipcRenderer.send('window:close'),
    maximize: () => ipcRenderer.send('window:maximize'),
    setWelcomeMode: (enabled, animate = true) => ipcRenderer.invoke('window:welcome', enabled, animate),
    setMini: (enabled) => ipcRenderer.send('window:mini', enabled),
    onMaximized: (cb) => ipcRenderer.on('window:maximized', (_e, value) => cb(value)),
  },
});

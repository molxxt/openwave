// ============================================================
//  MPRIS bridge — exposes OpenWave to GNOME, KDE, lock screens,
//  media keys and Bluetooth controls on Linux.
// ============================================================
'use strict';

function createMpris({ send, show, quit }) {
  if (process.platform !== 'linux') return null;

  // dbus-next is Linux-only; keep it out of the Windows/macOS startup path.
  let Player;
  try {
    Player = require('mpris-service');
  } catch (err) {
    console.warn('MPRIS unavailable:', err.message);
    return null;
  }

  let player;
  try {
    player = Player({
      name: 'openwave',
      identity: 'OpenWave',
      desktopEntry: 'openwave',
      supportedInterfaces: ['player'],
      supportedUriSchemes: ['http', 'https'],
      supportedMimeTypes: ['audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/flac', 'audio/wav'],
    });
  } catch (err) {
    console.warn('MPRIS unavailable:', err.message);
    return null;
  }

  let positionUs = 0;
  player.getPosition = () => positionUs;
  player.canPlay = true;
  player.canPause = true;
  player.canSeek = true;
  player.canControl = true;
  player.canGoNext = false;
  player.canGoPrevious = false;
  player.canRaise = true;
  player.canQuit = true;
  player.rate = 1;
  player.minimumRate = 1;
  player.maximumRate = 1;
  player.shuffle = false;

  const emit = (type, value) => send({ type, value });
  player.on('raise', show);
  player.on('quit', quit);
  player.on('play', () => emit('play'));
  player.on('pause', () => emit('pause'));
  player.on('playpause', () => emit('playpause'));
  player.on('stop', () => emit('stop'));
  player.on('next', () => emit('next'));
  player.on('previous', () => emit('previous'));
  player.on('seek', (offset) => emit('seekBy', Number(offset) / 1e6));
  player.on('position', (event) => emit('seekTo', Number(event.position) / 1e6));
  player.on('volume', (volume) => emit('volume', Math.max(0, Math.min(1, Number(volume)))));
  player.on('loopStatus', (value) => emit('loop', value));
  player.on('error', (err) => console.warn('MPRIS error:', err.message));

  function update(state) {
    if (!state || !player) return;
    const status = state.status === 'Playing' ? 'Playing' : state.status === 'Paused' ? 'Paused' : 'Stopped';
    player.playbackStatus = status;
    player.canGoNext = !!state.canNext;
    player.canGoPrevious = !!state.canPrevious;
    player.canPlay = !!state.track;
    player.canPause = !!state.track;
    player.volume = Math.max(0, Math.min(1, Number(state.volume) || 0));
    positionUs = Math.max(0, Math.round((Number(state.position) || 0) * 1e6));
    if (state.loop === 'one') player.loopStatus = 'Track';
    else if (state.loop === 'all') player.loopStatus = 'Playlist';
    else player.loopStatus = 'None';

    if (state.track) {
      const track = state.track;
      const length = Math.max(0, Math.round((Number(track.duration) || 0) * 1e6));
      const art = typeof track.thumb === 'string' && /^https?:\/\//.test(track.thumb) ? track.thumb : '';
      player.metadata = {
        'mpris:trackid': player.objectPath('track/' + Math.max(0, Number(state.index) || 0)),
        'mpris:length': length,
        'mpris:artUrl': art,
        'xesam:title': track.title || 'Unknown title',
        'xesam:artist': [track.channel || 'Unknown artist'],
        'xesam:album': track.album || '',
      };
    } else {
      player.metadata = {
        'mpris:trackid': player.objectPath('track/none'),
        'mpris:length': 0,
        'xesam:title': '',
        'xesam:artist': [],
      };
    }
  }

  return { update, player };
}

module.exports = { createMpris };

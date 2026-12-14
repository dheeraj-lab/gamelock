const { ipcRenderer } = require('electron');

let lastVideoTime = -1;
let lastVideoSrc = '';

setInterval(() => {
  try {
    const v = document.querySelector('video');
    if (!v) return;

    const src = v.currentSrc || v.src || '';
    if (src !== lastVideoSrc) {
      lastVideoSrc = src;
      lastVideoTime = v.currentTime || 0;
      return;
    }

    const cur = v.currentTime || 0;
    const dur = isFinite(v.duration) && v.duration > 0 ? Math.floor(v.duration) : 0;

    if (v.ended && dur > 0) {
      ipcRenderer.sendToHost('video-watch-tick', {
        delta: 0,
        duration: dur,
        currentTime: dur,
        ended: true
      });
      return;
    }

    if (!v.paused && !v.ended && v.readyState >= 2 && document.visibilityState === 'visible') {
      const diff = cur - lastVideoTime;
      // Count only genuine continuous playback (up to ~2x speed); ignore forward scrubbing/skipping
      if (diff > 0.15 && diff <= 2.6) {
        ipcRenderer.sendToHost('video-watch-tick', {
          delta: 1,
          duration: dur,
          currentTime: Math.floor(cur),
          ended: false
        });
      }
    }

    lastVideoTime = cur;
  } catch {}
}, 1000);

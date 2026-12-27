(() => {
  let activeVideo = null;
  let isApplyingRemote = false;
  let remoteGuardTimer = null;
  let isConnected = false;
  let pillEl = null;

  const isNetflix = location.hostname.includes('netflix.com');

  if (isNetflix) {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('netflix-bridge.js');
    (document.head || document.documentElement).appendChild(script);
  }

  function findPrimaryVideo() {
    const videos = Array.from(document.querySelectorAll('video'));
    if (videos.length === 0) return null;
    // Prefer the largest visible video element (works on HBO Max, Netflix, YouTube, and generic HTML5 sites)
    return videos.sort((a, b) => {
      const rectA = a.getBoundingClientRect();
      const rectB = b.getBoundingClientRect();
      return rectB.width * rectB.height - rectA.width * rectA.height;
    })[0];
  }

  function seekVideo(video, targetTime) {
    if (isNetflix) {
      window.postMessage({ source: 'velvetsync-netflix-seek', timeSec: targetTime }, '*');
    } else {
      video.currentTime = targetTime;
    }
  }

  function emitLocalEvent(eventName) {
    if (!isConnected || isApplyingRemote || !activeVideo) return;
    chrome.runtime.sendMessage({
      type: 'vs_local_playback',
      event: eventName,
      isPlaying: !activeVideo.paused,
      currentTime: activeVideo.currentTime,
      playbackRate: activeVideo.playbackRate || 1,
      mediaUrl: location.href,
      mediaTitle: document.title,
    });
  }

  function bindVideo(video) {
    if (!video || video === activeVideo) return;
    activeVideo = video;

    video.addEventListener('play', () => emitLocalEvent('play'));
    video.addEventListener('pause', () => emitLocalEvent('pause'));
    video.addEventListener('seeked', () => emitLocalEvent('seek'));
    video.addEventListener('ratechange', () => emitLocalEvent('ratechange'));
  }

  function applyRemoteSync(playback) {
    const video = activeVideo || findPrimaryVideo();
    if (!video || !playback) return;
    bindVideo(video);

    isApplyingRemote = true;
    clearTimeout(remoteGuardTimer);

    const drift = Math.abs(video.currentTime - playback.currentTime);
    if (drift > 1.2) {
      seekVideo(video, playback.currentTime);
    }

    if (playback.playbackRate && Math.abs(video.playbackRate - playback.playbackRate) > 0.05) {
      video.playbackRate = playback.playbackRate;
    }

    if (playback.isPlaying && video.paused) {
      video.play().catch(() => {});
    } else if (!playback.isPlaying && !video.paused) {
      video.pause();
    }

    remoteGuardTimer = setTimeout(() => {
      isApplyingRemote = false;
    }, 600);
  }

  function renderPill(state) {
    if (!state || !state.connected) {
      if (pillEl) {
        pillEl.remove();
        pillEl = null;
      }
      return;
    }

    if (!pillEl) {
      pillEl = document.createElement('div');
      pillEl.id = 'velvetsync-pill';
      pillEl.innerHTML = `
        <span class="vs-dot"></span>
        <span class="vs-code"></span>
        <span class="vs-status"></span>
        <button type="button" id="vs-sync-btn">Sync</button>
      `;
      document.body.appendChild(pillEl);
      pillEl.querySelector('#vs-sync-btn').addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'vs_request_sync' });
      });
    }

    pillEl.querySelector('.vs-code').textContent = state.roomId;
    pillEl.querySelector('.vs-status').textContent = `${state.peerCount || 1} in room`;
  }

  // Watch for dynamically mounted players (SPA navigation on Max / Netflix / YouTube)
  const observer = new MutationObserver(() => {
    const candidate = findPrimaryVideo();
    if (candidate && candidate !== activeVideo) {
      bindVideo(candidate);
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'vs_status') {
      isConnected = Boolean(msg.state?.connected);
      renderPill(msg.state);
      if (isConnected) {
        const candidate = findPrimaryVideo();
        if (candidate) bindVideo(candidate);
      }
    } else if (msg.type === 'vs_remote_sync') {
      applyRemoteSync(msg.playback);
    }
  });
})();

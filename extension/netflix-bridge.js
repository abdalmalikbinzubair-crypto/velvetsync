// Runs in page context on netflix.com to seek via Netflix's native Cadmium player API
window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data || event.data.source !== 'velvetsync-netflix-seek') {
    return;
  }
  try {
    const videoPlayer = window.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
    if (!videoPlayer) return;
    const sessionIds = videoPlayer.getAllPlayerSessionIds();
    if (!sessionIds || sessionIds.length === 0) return;
    const player = videoPlayer.getVideoPlayerBySessionId(sessionIds[0]);
    if (player && typeof player.seek === 'function') {
      player.seek(Math.round(event.data.timeSec * 1000));
    }
  } catch {
    // Fallback handled by content script
  }
});

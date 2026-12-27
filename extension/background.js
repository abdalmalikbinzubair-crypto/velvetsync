let ws = null;
let activeTabId = null;
let state = {
  connected: false,
  roomId: '',
  nickname: 'Guest',
  wsUrl: 'wss://watchparty-sync-server.onrender.com',
  peerCount: 0,
};

function notifyTab(message) {
  if (activeTabId !== null) {
    chrome.tabs.sendMessage(activeTabId, message).catch(() => {});
  }
}

function connect({ roomId, nickname, wsUrl, tabId }) {
  disconnect();
  state.roomId = roomId.trim().toUpperCase();
  state.nickname = (nickname || 'Guest').trim();
  state.wsUrl = (wsUrl || 'ws://localhost:8080').trim();
  activeTabId = tabId;

  chrome.storage.local.set({
    roomId: state.roomId,
    nickname: state.nickname,
    wsUrl: state.wsUrl,
  });

  try {
    ws = new WebSocket(state.wsUrl);
  } catch (err) {
    state.connected = false;
    return;
  }

  ws.onopen = () => {
    state.connected = true;
    ws.send(
      JSON.stringify({
        type: 'join',
        roomId: state.roomId,
        nickname: state.nickname,
        clientType: 'extension',
      })
    );
    notifyTab({ type: 'vs_status', state });
  };

  ws.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }

    if (msg.type === 'joined') {
      state.peerCount = (msg.participants || []).length;
      notifyTab({ type: 'vs_status', state });
      if (msg.playback && msg.playback.mediaUrl) {
        notifyTab({ type: 'vs_remote_sync', playback: msg.playback });
      }
    } else if (msg.type === 'participants_updated' || msg.type === 'peer_left') {
      state.peerCount = (msg.participants || []).length;
      notifyTab({ type: 'vs_status', state });
    } else if (msg.type === 'playback_sync') {
      notifyTab({ type: 'vs_remote_sync', playback: msg.playback, event: msg.event });
    }
  };

  ws.onclose = () => {
    state.connected = false;
    notifyTab({ type: 'vs_status', state });
  };
}

function disconnect() {
  if (ws) {
    ws.close();
    ws = null;
  }
  state.connected = false;
  state.peerCount = 0;
  notifyTab({ type: 'vs_status', state });
  activeTabId = null;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'vs_connect') {
    connect({
      roomId: msg.roomId,
      nickname: msg.nickname,
      wsUrl: msg.wsUrl,
      tabId: msg.tabId,
    });
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'vs_disconnect') {
    disconnect();
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'vs_get_state') {
    sendResponse({ state });
    return true;
  }

  if (msg.type === 'vs_local_playback') {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'playback_event',
          event: msg.event,
          isPlaying: msg.isPlaying,
          currentTime: msg.currentTime,
          playbackRate: msg.playbackRate,
          mediaUrl: msg.mediaUrl,
          mediaTitle: msg.mediaTitle,
        })
      );
    }
    return false;
  }

  if (msg.type === 'vs_request_sync') {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'request_sync' }));
    }
    return false;
  }

  return false;
});

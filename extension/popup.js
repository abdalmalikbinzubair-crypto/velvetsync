const nicknameInput = document.getElementById('nickname');
const roomIdInput = document.getElementById('roomId');
const wsUrlInput = document.getElementById('wsUrl');
const connectBtn = document.getElementById('connectBtn');
const disconnectBtn = document.getElementById('disconnectBtn');
const statusEl = document.getElementById('status');

function renderState(state) {
  if (state && state.connected) {
    statusEl.textContent = `Connected to ${state.roomId} (${state.peerCount || 1} in room)`;
    disconnectBtn.style.display = 'block';
    connectBtn.textContent = 'Reconnect Tab';
  } else {
    statusEl.textContent = '';
    disconnectBtn.style.display = 'none';
    connectBtn.textContent = 'Connect Tab to Room';
  }
}

chrome.storage.local.get(['roomId', 'nickname', 'wsUrl'], (data) => {
  if (data.nickname) nicknameInput.value = data.nickname;
  if (data.roomId) roomIdInput.value = data.roomId;
  wsUrlInput.value = data.wsUrl || 'wss://watchparty-sync-server.onrender.com';
});

chrome.runtime.sendMessage({ type: 'vs_get_state' }, (res) => {
  if (res?.state) renderState(res.state);
});

connectBtn.addEventListener('click', async () => {
  const roomId = roomIdInput.value.trim().toUpperCase();
  if (!roomId) {
    statusEl.textContent = 'Enter a room code first.';
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  chrome.runtime.sendMessage(
    {
      type: 'vs_connect',
      roomId,
      nickname: nicknameInput.value.trim() || 'Guest',
      wsUrl: wsUrlInput.value.trim() || 'ws://localhost:8080',
      tabId: tab?.id ?? null,
    },
    () => {
      statusEl.textContent = `Connecting to ${roomId}…`;
      setTimeout(() => {
        chrome.runtime.sendMessage({ type: 'vs_get_state' }, (res) => {
          if (res?.state) renderState(res.state);
        });
      }, 400);
    }
  );
});

disconnectBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'vs_disconnect' }, () => {
    renderState({ connected: false });
  });
});

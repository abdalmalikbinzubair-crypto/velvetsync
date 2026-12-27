import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Film,
  Headphones,
  HeadphoneOff,
  Link2,
  Mic,
  MicOff,
  MonitorUp,
  MonitorOff,
  Pause,
  PhoneCall,
  PhoneOff,
  Play,
  Puzzle,
  Smartphone,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useWatchParty } from './hooks/useWatchParty';

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function extractYouTubeId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtu.be')) {
      return u.pathname.slice(1) || null;
    }
    if (u.hostname.includes('youtube.com')) {
      return u.searchParams.get('v');
    }
  } catch {
    return null;
  }
  return null;
}

function isDirectVideoUrl(url: string): boolean {
  return /\.(mp4|webm|ogg|m3u8)(\?.*)?$/i.test(url);
}

export default function App() {
  const initialRoom = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase().slice(0, 16);
  }, []);

  const [nickname, setNickname] = useState(
    () => localStorage.getItem('velvetsync_nick') || ''
  );
  const [joinCode, setJoinCode] = useState(initialRoom);
  const [activeRoom, setActiveRoom] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [urlInput, setUrlInput] = useState('');

  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const directVideoRef = useRef<HTMLVideoElement | null>(null);
  const applyingDirectSyncRef = useRef(false);

  const {
    connected,
    participants,
    playback,
    inVoice,
    muted,
    deafened,
    voiceError,
    isSharingScreen,
    localScreenStream,
    remoteScreenStream,
    screenError,
    joinVoice,
    leaveVoice,
    toggleMute,
    toggleDeafen,
    startScreenShare,
    stopScreenShare,
    sendPlaybackEvent,
    wsUrl,
  } = useWatchParty(activeRoom, nickname || 'Guest');

  const activeScreenStream = localScreenStream || remoteScreenStream;

  useEffect(() => {
    if (screenVideoRef.current && activeScreenStream) {
      screenVideoRef.current.srcObject = activeScreenStream;
    }
  }, [activeScreenStream]);

  // Sync direct HTML5 video player when playback state changes
  useEffect(() => {
    const video = directVideoRef.current;
    if (!video || !playback || !isDirectVideoUrl(playback.mediaUrl)) return;

    applyingDirectSyncRef.current = true;
    const drift = Math.abs(video.currentTime - playback.currentTime);
    if (drift > 1.2) {
      video.currentTime = playback.currentTime;
    }
    if (playback.isPlaying && video.paused) {
      video.play().catch(() => {});
    } else if (!playback.isPlaying && !video.paused) {
      video.pause();
    }
    const timer = window.setTimeout(() => {
      applyingDirectSyncRef.current = false;
    }, 500);
    return () => window.clearTimeout(timer);
  }, [playback]);

  const handleEnterRoom = (code: string) => {
    const cleanCode = code.trim().toUpperCase().slice(0, 16);
    if (!cleanCode) return;
    const finalNick = nickname.trim() || 'Guest';
    setNickname(finalNick);
    localStorage.setItem('velvetsync_nick', finalNick);
    const url = new URL(window.location.href);
    url.searchParams.set('room', cleanCode);
    window.history.replaceState({}, '', url.toString());
    setActiveRoom(cleanCode);
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleLoadUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    sendPlaybackEvent({
      event: 'url_change',
      isPlaying: true,
      currentTime: 0,
      playbackRate: 1,
      mediaUrl: trimmed,
      mediaTitle: extractYouTubeId(trimmed) ? 'YouTube Video' : 'Shared Video',
    });
    setUrlInput('');
  };

  const extensionConnected = participants.some((p) => p.clientType === 'extension');
  const youtubeId = playback?.mediaUrl ? extractYouTubeId(playback.mediaUrl) : null;
  const isDirectVideo = playback?.mediaUrl ? isDirectVideoUrl(playback.mediaUrl) : false;

  if (!activeRoom) {
    return (
      <div className="min-h-screen bg-cinema-bg flex items-center justify-center p-5">
        <div className="w-full max-w-md space-y-8">
          <div className="text-center space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cinema-panel border border-cinema-border text-xs text-cinema-muted">
              <Film className="w-3.5 h-3.5 text-cinema-accent" />
              1080p / 4K Watch Party • Desktop &amp; Phone
            </div>
            <h1 className="text-4xl font-semibold tracking-tight text-white">
              VelvetSync
            </h1>
            <p className="text-sm text-cinema-muted leading-relaxed">
              Watch HBO Max, Netflix, YouTube, or any video together on desktop or
              phone — with 1080p tab streaming, extension sync, and voice chat.
            </p>
          </div>

          <div className="bg-cinema-surface border border-cinema-border rounded-2xl p-6 space-y-5 shadow-2xl">
            <div className="space-y-2">
              <label className="text-xs font-medium uppercase tracking-wider text-cinema-muted">
                Nickname
              </label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="e.g. Alex"
                maxLength={24}
                className="w-full bg-cinema-panel border border-cinema-border rounded-xl px-4 py-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-cinema-accent transition"
              />
            </div>

            <button
              onClick={() => handleEnterRoom(generateRoomCode())}
              className="w-full bg-cinema-accent hover:bg-cinema-accentHover text-white font-medium py-3 rounded-xl text-sm transition"
            >
              Create New Party
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-cinema-border" />
              <span className="mx-3 text-xs text-zinc-500">or join existing</span>
              <div className="flex-grow border-t border-cinema-border" />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="ROOM CODE"
                maxLength={16}
                className="flex-1 bg-cinema-panel border border-cinema-border rounded-xl px-4 py-3 text-sm font-mono tracking-widest text-white placeholder-zinc-500 focus:outline-none focus:border-cinema-accent transition"
              />
              <button
                onClick={() => handleEnterRoom(joinCode)}
                disabled={!joinCode.trim()}
                className="px-5 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-white font-medium rounded-xl text-sm transition"
              >
                Join
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-cinema-bg text-zinc-100 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-cinema-border bg-cinema-surface/80 backdrop-blur sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Film className="w-5 h-5 text-cinema-accent shrink-0" />
            <span className="font-semibold tracking-tight hidden sm:inline">VelvetSync</span>
            <span className="font-mono text-xs sm:text-sm bg-cinema-panel border border-cinema-border px-2.5 py-1 rounded-lg tracking-widest">
              {activeRoom}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-1.5 text-xs text-cinema-muted">
              {connected ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="hidden sm:inline">Connected</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Reconnecting…</span>
                </>
              )}
            </div>

            <button
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 bg-cinema-panel hover:bg-zinc-800 border border-cinema-border px-3 py-1.5 rounded-lg text-xs font-medium transition"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Invite
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1">
        {/* Left: Theater Stage (Phone + Desktop) & Controls */}
        <div className="lg:col-span-2 space-y-5">
          {/* Live Theater Player */}
          <section className="bg-cinema-surface border border-cinema-border rounded-2xl overflow-hidden">
            <div className="aspect-video bg-black relative flex items-center justify-center">
              {activeScreenStream ? (
                <video
                  ref={screenVideoRef}
                  autoPlay
                  playsInline
                  controls
                  muted={isSharingScreen}
                  className="w-full h-full object-contain bg-black"
                />
              ) : youtubeId ? (
                <iframe
                  src={`https://www.youtube.com/embed/${youtubeId}?autoplay=1&rel=0`}
                  title="YouTube Watch Party"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              ) : isDirectVideo && playback?.mediaUrl ? (
                <video
                  ref={directVideoRef}
                  src={playback.mediaUrl}
                  playsInline
                  controls
                  className="w-full h-full object-contain bg-black"
                  onPlay={(e) => {
                    if (applyingDirectSyncRef.current) return;
                    const v = e.currentTarget;
                    sendPlaybackEvent({
                      event: 'play',
                      isPlaying: true,
                      currentTime: v.currentTime,
                      playbackRate: v.playbackRate,
                    });
                  }}
                  onPause={(e) => {
                    if (applyingDirectSyncRef.current) return;
                    const v = e.currentTarget;
                    sendPlaybackEvent({
                      event: 'pause',
                      isPlaying: false,
                      currentTime: v.currentTime,
                      playbackRate: v.playbackRate,
                    });
                  }}
                  onSeeked={(e) => {
                    if (applyingDirectSyncRef.current) return;
                    const v = e.currentTarget;
                    sendPlaybackEvent({
                      event: 'seek',
                      isPlaying: !v.paused,
                      currentTime: v.currentTime,
                      playbackRate: v.playbackRate,
                    });
                  }}
                />
              ) : (
                <div className="p-6 text-center space-y-3 max-w-md">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-cinema-panel border border-cinema-border text-cinema-accent mx-auto">
                    <Smartphone className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-medium text-white">
                    Watch on Phone or Desktop
                  </h3>
                  <p className="text-xs text-cinema-muted leading-relaxed">
                    Stream your HBO Max / Netflix tab at 1080p from a laptop so friends
                    on phones can watch live here, or paste a YouTube / direct video URL
                    below.
                  </p>
                </div>
              )}
            </div>

            {/* Theater Action Bar */}
            <div className="p-4 border-t border-cinema-border space-y-3">
              {screenError && (
                <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg p-2.5">
                  {screenError}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5">
                {!isSharingScreen ? (
                  <button
                    onClick={startScreenShare}
                    className="inline-flex items-center justify-center gap-2 bg-cinema-accent hover:bg-cinema-accentHover text-white text-xs font-medium px-4 py-2.5 rounded-xl transition shrink-0"
                  >
                    <MonitorUp className="w-4 h-4" />
                    Stream Tab / Screen (1080p)
                  </button>
                ) : (
                  <button
                    onClick={stopScreenShare}
                    className="inline-flex items-center justify-center gap-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium px-4 py-2.5 rounded-xl transition shrink-0"
                  >
                    <MonitorOff className="w-4 h-4" />
                    Stop Streaming
                  </button>
                )}

                <form onSubmit={handleLoadUrl} className="flex flex-1 gap-2">
                  <div className="relative flex-1">
                    <Link2 className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="url"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="Paste YouTube or .mp4/.webm URL…"
                      className="w-full bg-cinema-panel border border-cinema-border rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-cinema-accent transition"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!urlInput.trim()}
                    className="px-4 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-white text-xs font-medium rounded-xl transition shrink-0"
                  >
                    Load
                  </button>
                </form>
              </div>
            </div>
          </section>

          {/* Extension Sync Status Card */}
          <section className="bg-cinema-surface border border-cinema-border rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-cinema-muted">
                Browser Extension Sync
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border ${
                  extensionConnected
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                    : 'bg-zinc-800/80 text-zinc-400 border-zinc-700'
                }`}
              >
                <Puzzle className="w-3.5 h-3.5" />
                {extensionConnected ? 'Extension Linked' : 'Optional for Desktop'}
              </span>
            </div>

            {playback && playback.mediaUrl && !youtubeId && !isDirectVideo ? (
              <div className="bg-cinema-panel border border-cinema-border rounded-xl p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    {playback.isPlaying ? (
                      <Play className="w-3.5 h-3.5 text-cinema-accent shrink-0" />
                    ) : (
                      <Pause className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    )}
                    <p className="text-xs font-medium text-white truncate">
                      {playback.mediaTitle || 'Synced Stream'}
                    </p>
                  </div>
                  <p className="text-[11px] text-cinema-muted">
                    {formatTime(playback.currentTime)} • {playback.playbackRate}x
                    {playback.updatedBy ? ` • ${playback.updatedBy}` : ''}
                  </p>
                </div>

                <a
                  href={playback.mediaUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 inline-flex items-center gap-1 bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-medium px-3 py-1.5 rounded-lg transition"
                >
                  Open
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            ) : (
              <p className="text-xs text-cinema-muted">
                On desktop, you can also sync HBO Max / Netflix tabs natively via the
                VelvetSync Chrome/Edge extension using room code{' '}
                <span className="font-mono text-white">{activeRoom}</span> (server:{' '}
                <code className="text-zinc-400">{wsUrl}</code>).
              </p>
            )}
          </section>
        </div>

        {/* Right: Voice Lounge & Participants */}
        <div className="space-y-5">
          <section className="bg-cinema-surface border border-cinema-border rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-cinema-muted" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-cinema-muted">
                  Voice Lounge ({participants.length})
                </h2>
              </div>
            </div>

            {voiceError && (
              <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg p-3">
                {voiceError}
              </div>
            )}

            {!inVoice ? (
              <button
                onClick={joinVoice}
                className="w-full inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium py-2.5 rounded-xl text-sm transition"
              >
                <PhoneCall className="w-4 h-4" />
                Join Voice Chat
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  onClick={toggleMute}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-medium border transition ${
                    muted
                      ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                      : 'bg-cinema-panel text-zinc-200 border-cinema-border hover:bg-zinc-800'
                  }`}
                >
                  {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  {muted ? 'Muted' : 'Mic On'}
                </button>
                <button
                  onClick={toggleDeafen}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-medium border transition ${
                    deafened
                      ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                      : 'bg-cinema-panel text-zinc-200 border-cinema-border hover:bg-zinc-800'
                  }`}
                >
                  {deafened ? (
                    <HeadphoneOff className="w-4 h-4" />
                  ) : (
                    <Headphones className="w-4 h-4" />
                  )}
                  {deafened ? 'Deafened' : 'Audio On'}
                </button>
                <button
                  onClick={leaveVoice}
                  title="Leave Voice"
                  className="p-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white transition"
                >
                  <PhoneOff className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="space-y-2">
              {participants.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between px-3 py-2.5 rounded-xl bg-cinema-panel border transition ${
                    p.speaking
                      ? 'border-emerald-500/70 shadow-[0_0_12px_rgba(16,185,129,0.2)]'
                      : 'border-cinema-border'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        p.speaking
                          ? 'bg-emerald-400'
                          : p.inVoice
                            ? 'bg-emerald-600'
                            : 'bg-zinc-600'
                      }`}
                    />
                    <span className="text-sm text-zinc-100 truncate">
                      {p.nickname}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                      {p.isSharingScreen
                        ? 'Live'
                        : p.clientType === 'extension'
                          ? 'Tab'
                          : 'Web'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 text-zinc-400">
                    {p.inVoice && p.muted && <MicOff className="w-3.5 h-3.5 text-rose-400" />}
                    {p.inVoice && p.deafened && (
                      <HeadphoneOff className="w-3.5 h-3.5 text-rose-400" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

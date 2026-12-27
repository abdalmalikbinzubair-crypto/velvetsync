import { useCallback, useEffect, useRef, useState } from 'react';
import type { Participant, PlaybackState } from '../types';

function getDefaultWsUrl() {
  if (import.meta.env.VITE_WS_URL) return import.meta.env.VITE_WS_URL;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

const DEFAULT_WS_URL = getDefaultWsUrl();

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export function useWatchParty(roomId: string | null, nickname: string) {
  const [connected, setConnected] = useState(false);
  const [clientId, setClientId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [playback, setPlayback] = useState<PlaybackState | null>(null);
  const [inVoice, setInVoice] = useState(false);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // 1080p Screen / Tab Share state (for watching on phones & laptops)
  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteScreenStream, setRemoteScreenStream] = useState<MediaStream | null>(null);
  const [screenError, setScreenError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  const localScreenRef = useRef<MediaStream | null>(null);
  const screenOutPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const screenInPeerRef = useRef<RTCPeerConnection | null>(null);
  const screenHostIdRef = useRef<string | null>(null);

  const inVoiceRef = useRef(false);
  const deafenedRef = useRef(false);
  const clientIdRef = useRef<string | null>(null);
  const participantsRef = useRef<Participant[]>([]);
  const speakingTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const sendPlaybackEvent = useCallback(
    (payload: {
      event: string;
      isPlaying: boolean;
      currentTime: number;
      playbackRate?: number;
      mediaUrl?: string;
      mediaTitle?: string;
    }) => {
      sendWs({
        type: 'playback_event',
        ...payload,
      });
    },
    [sendWs]
  );

  const cleanupPeer = useCallback((peerId: string) => {
    const pc = peersRef.current.get(peerId);
    if (pc) {
      pc.close();
      peersRef.current.delete(peerId);
    }
    const audio = audioElsRef.current.get(peerId);
    if (audio) {
      audio.srcObject = null;
      audio.remove();
      audioElsRef.current.delete(peerId);
    }
    const screenOut = screenOutPeersRef.current.get(peerId);
    if (screenOut) {
      screenOut.close();
      screenOutPeersRef.current.delete(peerId);
    }
    if (screenHostIdRef.current === peerId) {
      screenInPeerRef.current?.close();
      screenInPeerRef.current = null;
      screenHostIdRef.current = null;
      setRemoteScreenStream(null);
    }
  }, []);

  const createPeerConnection = useCallback(
    (peerId: string) => {
      const existing = peersRef.current.get(peerId);
      if (existing) existing.close();
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'rtc_ice',
            targetId: peerId,
            payload: event.candidate,
          });
        }
      };

      pc.ontrack = (event) => {
        let audio = audioElsRef.current.get(peerId);
        if (!audio) {
          audio = document.createElement('audio');
          audio.autoplay = true;
          audio.muted = deafenedRef.current;
          document.body.appendChild(audio);
          audioElsRef.current.set(peerId, audio);
        }
        audio.srcObject = event.streams[0];
      };

      peersRef.current.set(peerId, pc);
      return pc;
    },
    [sendWs]
  );

  const sendScreenOfferToPeer = useCallback(
    async (peerId: string) => {
      const stream = localScreenRef.current;
      if (!stream || peerId === clientIdRef.current) return;

      const existing = screenOutPeersRef.current.get(peerId);
      if (existing) existing.close();

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'screen_ice',
            targetId: peerId,
            payload: event.candidate,
          });
        }
      };

      screenOutPeersRef.current.set(peerId, pc);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendWs({
        type: 'screen_offer',
        targetId: peerId,
        payload: offer,
      });
    },
    [sendWs]
  );

  const stopScreenShare = useCallback(() => {
    if (localScreenRef.current) {
      for (const track of localScreenRef.current.getTracks()) {
        track.stop();
      }
      localScreenRef.current = null;
    }
    setLocalScreenStream(null);
    setIsSharingScreen(false);

    for (const pc of screenOutPeersRef.current.values()) {
      pc.close();
    }
    screenOutPeersRef.current.clear();

    sendWs({ type: 'screen_state', isSharingScreen: false });
  }, [sendWs]);

  const startScreenShare = useCallback(async () => {
    setScreenError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError('Screen sharing is only supported on desktop browsers.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 60 },
        },
        audio: true,
      });

      localScreenRef.current = stream;
      setLocalScreenStream(stream);
      setIsSharingScreen(true);

      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        stopScreenShare();
      });

      sendWs({ type: 'screen_state', isSharingScreen: true });

      for (const p of participantsRef.current) {
        if (p.id !== clientIdRef.current && p.clientType === 'web') {
          await sendScreenOfferToPeer(p.id);
        }
      }
    } catch (err) {
      setScreenError(
        err instanceof Error ? err.message : 'Screen share was cancelled.'
      );
    }
  }, [sendScreenOfferToPeer, sendWs, stopScreenShare]);

  const leaveVoice = useCallback(() => {
    inVoiceRef.current = false;
    setInVoice(false);
    setMuted(false);
    setDeafened(false);
    deafenedRef.current = false;

    if (speakingTimerRef.current) {
      window.clearInterval(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }

    for (const peerId of Array.from(peersRef.current.keys())) {
      const pc = peersRef.current.get(peerId);
      pc?.close();
      peersRef.current.delete(peerId);
      const audio = audioElsRef.current.get(peerId);
      if (audio) {
        audio.srcObject = null;
        audio.remove();
        audioElsRef.current.delete(peerId);
      }
    }

    sendWs({
      type: 'voice_state',
      inVoice: false,
      muted: false,
      deafened: false,
      speaking: false,
    });
  }, [sendWs]);

  const joinVoice = useCallback(async () => {
    setVoiceError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setVoiceError(
        'Microphone access requires HTTPS. Open this page via https:// instead of http://.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      localStreamRef.current = stream;
      inVoiceRef.current = true;
      setInVoice(true);
      setMuted(false);
      setDeafened(false);
      deafenedRef.current = false;

      try {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        let wasSpeaking = false;

        speakingTimerRef.current = window.setInterval(() => {
          if (!localStreamRef.current) return;
          const track = localStreamRef.current.getAudioTracks()[0];
          if (!track || !track.enabled) {
            if (wasSpeaking) {
              wasSpeaking = false;
              sendWs({ type: 'voice_state', speaking: false });
            }
            return;
          }
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length;
          const isSpeaking = avg > 18;
          if (isSpeaking !== wasSpeaking) {
            wasSpeaking = isSpeaking;
            sendWs({ type: 'voice_state', speaking: isSpeaking });
          }
        }, 180);
      } catch {
        // Optional
      }

      sendWs({
        type: 'voice_state',
        inVoice: true,
        muted: false,
        deafened: false,
        speaking: false,
      });

      for (const p of participantsRef.current) {
        if (p.id !== clientIdRef.current && p.inVoice) {
          const pc = createPeerConnection(p.id);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendWs({
            type: 'rtc_offer',
            targetId: p.id,
            payload: offer,
          });
        }
      }
    } catch (err) {
      setVoiceError(
        err instanceof Error ? err.message : 'Microphone permission denied.'
      );
    }
  }, [createPeerConnection, sendWs]);

  const toggleMute = useCallback(() => {
    if (!localStreamRef.current) return;
    const nextMuted = !muted;
    for (const track of localStreamRef.current.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    setMuted(nextMuted);
    sendWs({ type: 'voice_state', muted: nextMuted, speaking: false });
  }, [muted, sendWs]);

  const toggleDeafen = useCallback(() => {
    const nextDeafened = !deafened;
    deafenedRef.current = nextDeafened;
    setDeafened(nextDeafened);
    for (const audio of audioElsRef.current.values()) {
      audio.muted = nextDeafened;
    }
    sendWs({ type: 'voice_state', deafened: nextDeafened });
  }, [deafened, sendWs]);

  useEffect(() => {
    if (!roomId) return;

    const ws = new WebSocket(DEFAULT_WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      ws.send(
        JSON.stringify({
          type: 'join',
          roomId,
          nickname: nickname || 'Guest',
          clientType: 'web',
        })
      );
    };

    ws.onmessage = async (event) => {
      let msg: Record<string, any>;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      switch (msg.type) {
        case 'joined': {
          clientIdRef.current = msg.clientId;
          setClientId(msg.clientId);
          const list: Participant[] = msg.participants || [];
          participantsRef.current = list;
          setParticipants(list);
          setPlayback(msg.playback || null);

          // If someone is already sharing their 1080p screen, request the stream automatically
          const activeSharer = list.find(
            (p) => p.isSharingScreen && p.id !== msg.clientId
          );
          if (activeSharer) {
            sendWs({ type: 'screen_request', targetId: activeSharer.id });
          }
          break;
        }

        case 'participants_updated': {
          const list: Participant[] = msg.participants || [];
          participantsRef.current = list;
          setParticipants(list);

          // If the current screen host stopped sharing, clear remote stream
          if (screenHostIdRef.current) {
            const host = list.find((p) => p.id === screenHostIdRef.current);
            if (!host || !host.isSharingScreen) {
              screenInPeerRef.current?.close();
              screenInPeerRef.current = null;
              screenHostIdRef.current = null;
              setRemoteScreenStream(null);
            }
          }
          break;
        }

        case 'peer_left': {
          cleanupPeer(msg.clientId);
          const list: Participant[] = msg.participants || [];
          participantsRef.current = list;
          setParticipants(list);
          break;
        }

        case 'playback_sync':
          setPlayback(msg.playback || null);
          break;

        case 'rtc_offer': {
          if (!inVoiceRef.current) break;
          const pc = createPeerConnection(msg.senderId);
          await pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendWs({
            type: 'rtc_answer',
            targetId: msg.senderId,
            payload: answer,
          });
          break;
        }

        case 'rtc_answer': {
          const pc = peersRef.current.get(msg.senderId);
          if (pc) {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
          }
          break;
        }

        case 'rtc_ice': {
          const pc = peersRef.current.get(msg.senderId);
          if (pc && msg.payload) {
            await pc.addIceCandidate(new RTCIceCandidate(msg.payload)).catch(() => {});
          }
          break;
        }

        case 'screen_request': {
          if (localScreenRef.current) {
            await sendScreenOfferToPeer(msg.senderId);
          }
          break;
        }

        case 'screen_offer': {
          screenInPeerRef.current?.close();
          const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
          screenInPeerRef.current = pc;
          screenHostIdRef.current = msg.senderId;

          pc.onicecandidate = (e) => {
            if (e.candidate) {
              sendWs({
                type: 'screen_ice',
                targetId: msg.senderId,
                payload: e.candidate,
              });
            }
          };

          pc.ontrack = (e) => {
            setRemoteScreenStream(e.streams[0]);
          };

          await pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendWs({
            type: 'screen_answer',
            targetId: msg.senderId,
            payload: answer,
          });
          break;
        }

        case 'screen_answer': {
          const pc = screenOutPeersRef.current.get(msg.senderId);
          if (pc) {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
          }
          break;
        }

        case 'screen_ice': {
          const outPc = screenOutPeersRef.current.get(msg.senderId);
          if (outPc && msg.payload) {
            await outPc.addIceCandidate(new RTCIceCandidate(msg.payload)).catch(() => {});
          }
          if (screenHostIdRef.current === msg.senderId && screenInPeerRef.current && msg.payload) {
            await screenInPeerRef.current
              .addIceCandidate(new RTCIceCandidate(msg.payload))
              .catch(() => {});
          }
          break;
        }

        default:
          break;
      }
    };

    ws.onclose = () => {
      setConnected(false);
    };

    return () => {
      leaveVoice();
      stopScreenShare();
      screenInPeerRef.current?.close();
      screenInPeerRef.current = null;
      setRemoteScreenStream(null);
      ws.close();
      wsRef.current = null;
    };
  }, [
    roomId,
    nickname,
    cleanupPeer,
    createPeerConnection,
    leaveVoice,
    sendScreenOfferToPeer,
    sendWs,
    stopScreenShare,
  ]);

  return {
    connected,
    clientId,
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
    wsUrl: DEFAULT_WS_URL,
  };
}

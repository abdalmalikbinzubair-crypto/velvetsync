export interface Participant {
  id: string;
  nickname: string;
  clientType: 'web' | 'extension';
  inVoice: boolean;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
  isSharingScreen: boolean;
}

export interface PlaybackState {
  isPlaying: boolean;
  currentTime: number;
  playbackRate: number;
  mediaUrl: string;
  mediaTitle: string;
  updatedAt: number;
  updatedBy: string;
}

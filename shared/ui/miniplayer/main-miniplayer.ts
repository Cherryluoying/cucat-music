export const mainMiniPlayerProps = {
  current: { type: Object, default: null },
  queue: { type: Array, default: () => [] },
  position: { type: Number, default: 0 },
  duration: { type: Number, default: 0 },
  playing: Boolean,
  mode: { type: String, default: "list" },
  modeLabel: { type: String, default: "播放模式" },
  queueOpen: Boolean,
  playerOpen: Boolean,
  immersive: Boolean,
  library: Boolean,
  playbackError: { type: String, default: "" },
  volume: { type: Number, default: 0.85 },
  volumeOpen: Boolean,
  isPhone: Boolean,
};

export const mainMiniPlayerEmits = [
  "open",
  "open-track",
  "artist",
  "favorite",
  "seek",
  "cycle-mode",
  "previous",
  "toggle",
  "next",
  "queue-toggle",
  "lyric-toggle",
  "immersive",
  "toggle-volume",
  "volume-change",
];

export function progressPercent(position: number, duration: number) {
  if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0) return 0;
  return Math.max(0, Math.min(100, (position / duration) * 100));
}

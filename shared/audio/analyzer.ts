import {
  type MaybeRef, type Ref,
  onBeforeUnmount,
  ref,
  shallowRef,
  unref,
  watch
} from "vue";

const isIOS =
  typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
type Subscriber = {
  frequencyData: Ref<Float32Array>; timeDomainData: Ref<Float32Array>;
  rms: Ref<number>; peak: Ref<number>; currentTime: Ref<number>; duration: Ref<number>;
  isPlaying: Ref<boolean>;
};
type AnalyzerState = {
  audio: HTMLMediaElement;
  context: AudioContext | null;
  source: MediaElementAudioSourceNode | null;
  node: AnalyserNode | null;
  frequency: Uint8Array<ArrayBuffer>;
  timeDomain: Uint8Array<ArrayBuffer>;
  frequencySnapshots: Float32Array[];
  timeDomainSnapshots: Float32Array[];
  snapshotIndex: number;
  rms: number; peak: number; frame: number;
  subscribers: Set<Subscriber>;
  failed: boolean;
  decayStart: number;
  decayFrequency: Uint8Array | null;
  decayTimeDomain: Uint8Array | null;
  frequencyEnvelope: Float32Array;
  connect: () => void;
  resume: () => void;
};
const analyzers = new WeakMap<HTMLMediaElement, AnalyzerState>();

function requestPlaybackAudioSession() {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";
  } catch {
    // The platform may expose the API without allowing this session type.
  }
}

function canAnalyzeAudio(audio: HTMLMediaElement) {
  if (typeof window === "undefined" || !audio) return false;
  const source = audio.currentSrc || audio.src;
  if (!source) return false;
  let url;
  try {
    url = new URL(source, window.location.href);
  } catch {
    return false;
  }
  if (url.origin !== window.location.origin) return audio.crossOrigin === "anonymous";
  return !url.pathname.startsWith("/internal/library/play/");
}

function createAnalyzer(audio: HTMLMediaElement) {
  if (!canAnalyzeAudio(audio)) return null;
  const existing = analyzers.get(audio);
  if (existing) return existing;
  const state: AnalyzerState = {
    audio,
    context: null,
    source: null,
    node: null,
    frequency: new Uint8Array(128),
    timeDomain: new Uint8Array(128),
    frequencySnapshots: [new Float32Array(128), new Float32Array(128)],
    timeDomainSnapshots: [new Float32Array(128), new Float32Array(128)],
    snapshotIndex: 0,
    rms: 0,
    peak: 0,
    frame: 0,
    subscribers: new Set(),
    failed: false,
    decayStart: 0,
    decayFrequency: null,
    decayTimeDomain: null,
    frequencyEnvelope: new Float32Array(128),
    connect: () => {},
    resume: () => {},
  };
  try {
    const Context = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) throw new Error("AudioContext unavailable");
    const context = state.context = new Context();
    const node = state.node = context.createAnalyser();
    // Keep enough bins for the contour envelope to show distinct peaks.
    state.node.fftSize = isIOS ? 1024 : 2048;
    state.node.smoothingTimeConstant = 0;
    state.frequency = new Uint8Array(state.node.frequencyBinCount);
    state.timeDomain = new Uint8Array(state.node.fftSize);
    state.frequencySnapshots = [
      new Float32Array(state.node.frequencyBinCount),
      new Float32Array(state.node.frequencyBinCount),
    ];
    state.timeDomainSnapshots = [
      new Float32Array(state.node.fftSize),
      new Float32Array(state.node.fftSize),
    ];
    state.frequencyEnvelope = new Float32Array(state.node.frequencyBinCount);
    state.node.connect(state.context.destination);
    // Routing a playing element into a suspended context would silence it.
    const connectWhenRunning = () => {
      if (context.state !== "running" || state.source || !canAnalyzeAudio(audio)) return;
      try {
        state.source = context.createMediaElementSource(audio);
        state.source.connect(node);
      } catch {
        state.failed = true;
      }
    };
    state.connect = connectWhenRunning;
    const resumeForPlayback = () => {
      if (state.audio && !state.audio.paused && context.state === "suspended") {
        context.resume().then(connectWhenRunning).catch(() => {});
      } else {
        connectWhenRunning();
      }
    };
    state.resume = resumeForPlayback;
    state.context.onstatechange = resumeForPlayback;
    document.addEventListener("visibilitychange", resumeForPlayback);
    window.addEventListener("pageshow", resumeForPlayback);
    window.addEventListener("focus", resumeForPlayback);
    connectWhenRunning();
  } catch {
    state.failed = true;
  }
  analyzers.set(audio, state);
  return state;
}

export function releaseAudioAnalyzer(audio: HTMLMediaElement) {
  const state = analyzers.get(audio);
  if (!state) return;
  analyzers.delete(audio);
  cancelAnimationFrame(state.frame);
  if (state.context) {
    state.context.onstatechange = null;
    document.removeEventListener("visibilitychange", state.resume);
    window.removeEventListener("pageshow", state.resume);
    window.removeEventListener("focus", state.resume);
    state.context.close().catch(() => {});
  }
}

function resumeContext(state: AnalyzerState) {
  requestPlaybackAudioSession();
  if (state?.context?.state === "suspended") {
    return state.context
      .resume()
      .then(() => state.connect?.())
      .catch(() => {});
  }
  state?.connect?.();
  return Promise.resolve();
}

function tickState(state: AnalyzerState) {
  if (!state) return;
  if (!state.subscribers.size) {
    state.frame = 0;
    return;
  }
  const now = performance.now();
  const playing = Boolean(state.audio && !state.audio.paused);
  const current = Number(state.audio?.currentTime || 0);
  const total = Number(state.audio?.duration || 0);
  const freqSnapshot = state.frequencySnapshots[state.snapshotIndex];
  const timeSnapshot = state.timeDomainSnapshots[state.snapshotIndex];
  if (!state.failed && state.node) {
    state.node.getByteFrequencyData(state.frequency);
    state.node.getByteTimeDomainData(state.timeDomain);
    let square = 0;
    let max = 0;
    for (const value of state.timeDomain) {
      const sample = (value - 128) / 128;
      square += sample * sample;
      max = Math.max(max, Math.abs(sample));
    }
    state.rms = Math.sqrt(square / state.timeDomain.length);
    state.peak = max;

    const pausedDecay = state.audio?.paused
      ? Math.max(0, 1 - (now - state.decayStart) / 180)
      : 1;
    const attack = isIOS ? 0.92 : 0.82;
    const release = isIOS ? 0.22 : 0.18;
    for (let index = 0; index < freqSnapshot.length; index += 1) {
      const target = pausedDecay < 1
        ? (state.decayFrequency?.[index] || 0) * pausedDecay
        : state.frequency[index];
      const previous = state.frequencyEnvelope[index] || 0;
      const rate = target >= previous ? attack : release;
      state.frequencyEnvelope[index] = previous + (target - previous) * rate;
      freqSnapshot[index] = state.frequencyEnvelope[index];
    }
    for (let index = 0; index < timeSnapshot.length; index += 1) {
      timeSnapshot[index] = pausedDecay < 1
        ? 128 + ((state.decayTimeDomain?.[index] ?? 128) - 128) * pausedDecay
        : state.timeDomain[index];
    }
  } else {
    state.rms = 0;
    state.peak = 0;
    freqSnapshot.fill(0);
    timeSnapshot.fill(128);
    state.frequencyEnvelope.fill(0);
  }
  for (const sub of state.subscribers) {
    sub.isPlaying.value = playing;
    sub.currentTime.value = current;
    sub.duration.value = total;
    sub.frequencyData.value = freqSnapshot;
    sub.timeDomainData.value = timeSnapshot;
    sub.rms.value = state.rms;
    sub.peak.value = state.peak;
  }
  state.snapshotIndex = state.snapshotIndex ? 0 : 1;
  if (state.audio && (!state.audio.paused || now - state.decayStart < 180))
    state.frame = requestAnimationFrame(() => tickState(state));
  else state.frame = 0;
}

export function warmAudioAnalyzer(audio: MaybeRef<HTMLMediaElement | null>) {
  const element = unref(audio);
  if (!element) return null;
  const state = createAnalyzer(element);
  if (!state) return null;
  resumeContext(state);
  return state;
}

export function useAudioAnalyzer(audio: MaybeRef<HTMLMediaElement | null>, options: { enabled?: MaybeRef<boolean> } = {}) {
  const frequencyData = shallowRef(new Float32Array(0));
  const timeDomainData = shallowRef(new Float32Array(0));
  const rms = ref(0);
  const peak = ref(0);
  const isPlaying = ref(false);
  const currentTime = ref(0);
  const duration = ref(0);
  const enabled = options.enabled;
  const subscriber = {
    frequencyData,
    timeDomainData,
    rms,
    peak,
    isPlaying,
    currentTime,
    duration,
  };
  let state: AnalyzerState | null = null;
  let attachedAudio: HTMLMediaElement | null = null;

  function attach(element: HTMLMediaElement | null) {
    detach();
    if (!element) return;
    if (enabled !== undefined && !unref(enabled)) return;
    attachedAudio = element;
    element.addEventListener("play", start);
    element.addEventListener("pause", stop);
    element.addEventListener("ended", stop);
    // 仅在音频已开始播放时立即创建 AudioContext / MediaElementSource，
    // 否则延后到首次 play 事件（用户手势上下文中）再接管，避免提前将音频绑到
    // 尚未获得手势激活的 AudioContext 上。
    if (!element.paused) {
      ensureState();
    }
  }

  function ensureState() {
    if (!attachedAudio) return null;
    if (!state) {
      state = createAnalyzer(attachedAudio);
      if (!state) return null;
      state.subscribers.add(subscriber);
    }
    resumeContext(state);
    if (!state.frame) tickState(state);
    return state;
  }

  function detach() {
    if (attachedAudio) {
      attachedAudio.removeEventListener("play", start);
      attachedAudio.removeEventListener("pause", stop);
      attachedAudio.removeEventListener("ended", stop);
    }
    if (state) {
      state.subscribers.delete(subscriber);
      if (!state.subscribers.size && state.frame) {
        cancelAnimationFrame(state.frame);
        state.frame = 0;
      }
    }
    state = null;
    attachedAudio = null;
  }

  function start() {
    if (!attachedAudio) return;
    const activeState = ensureState();
    if (!activeState) return;
    activeState.decayStart = 0;
  }

  function stop() {
    if (!state) return;
    if (state.frame) {
      cancelAnimationFrame(state.frame);
      state.frame = 0;
    }
    if (state.node) {
      state.decayStart = performance.now();
      state.decayFrequency = state.frequency.slice();
      state.decayTimeDomain = state.timeDomain.slice();
      tickState(state);
    }
  }

  watch(() => unref(audio), attach, {
    immediate: true
  });
  if (enabled) {
    watch(() => unref(enabled), (active) => {
      if (active) attach(unref(audio));
      else detach();
    });
  }
  onBeforeUnmount(() => {
    detach();
  });

  return {
    frequencyData,
    timeDomainData,
    rms,
    peak,
    isPlaying,
    currentTime,
    duration
  };
}

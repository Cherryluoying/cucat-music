export type AudioAnalysisFrame = {
  timestamp: number;
  rms: number;
  /** Byte amplitudes (0–255), including when stored in Float32Array. */
  spectrum: Float32Array;
  /** Byte PCM, centred at 128. */
  timeDomain?: Float32Array;
};

export type AudioAnalysisApi = {
  subscribe(handler: (frame: AudioAnalysisFrame) => void): { dispose(): void };
  getLatest(): AudioAnalysisFrame | null;
};

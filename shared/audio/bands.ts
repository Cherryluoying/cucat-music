import { clamp, sampleInterpolatedBin } from "./contour-envelope-visualizer.ts";

export function extractDetailedSpectrumBands(values: ArrayLike<number>, bandCount = 112) {
  if (!values.length) return new Array(bandCount).fill(0);
  const minFreq = 65;
  const maxFreq = 16000;
  const nyquist = 22050;
  const useDirectSpan = values.length < 96;

  let maxRaw = 0;
  const tilted = Array.from({ length: bandCount }, (_, b) => {
    const t = bandCount === 1 ? 0 : b / (bandCount - 1);
    let raw = 0;
    if (useDirectSpan) {
      raw = sampleInterpolatedBin(values, t * (values.length - 1));
    } else {
      const tLow = Math.max(0, t - 0.36 / (bandCount - 1));
      const tHigh = Math.min(1, t + 0.36 / (bandCount - 1));
      const binLow = ((minFreq * (maxFreq / minFreq) ** tLow) / nyquist) * (values.length - 1);
      const binHigh = ((minFreq * (maxFreq / minFreq) ** tHigh) / nyquist) * (values.length - 1);
      let peak = 0;
      let sum = 0;
      const samples = 4;
      for (let s = 0; s < samples; s += 1) {
        const val = sampleInterpolatedBin(
          values,
          binLow + ((binHigh - binLow) * s) / (samples - 1)
        );
        if (val > peak) peak = val;
        sum += val;
      }
      raw = peak * 0.84 + (sum / samples) * 0.16;
    }
    const tilt = 0.92 + 0.18 * Math.sin(t * Math.PI);
    const val = raw * tilt;
    if (val > maxRaw) maxRaw = val;
    return val;
  });

  const activity = clamp((maxRaw - 18) / 86, 0, 1);
  if (activity <= 0.01) return new Array(bandCount).fill(0);

  const sorted = tilted.slice().sort((a, b) => a - b);
  const lowRef = sorted[Math.floor(sorted.length * 0.28)] || 0;
  const highRef = sorted[Math.floor(sorted.length * 0.95)] || 1;
  const span = Math.max(14, highRef - lowRef);

  const contrasted = tilted.map((val) => {
    const norm = clamp((val - lowRef) / span, 0, 1);
    return Math.pow(norm, 1.65) * activity;
  });

  const neighborWeights = [0.1, 0.22, 0.18, 0, 0.18, 0.22, 0.1];
  const prominent = contrasted.map((energy, b) => {
    let localFloor = 0;
    let weightSum = 0;
    for (let offset = -3; offset <= 3; offset += 1) {
      const idx = b + offset;
      if (idx >= 0 && idx < bandCount) {
        const w = neighborWeights[offset + 3];
        localFloor += contrasted[idx] * w;
        weightSum += w;
      }
    }
    const bed = weightSum > 0 ? localFloor / weightSum : 0;
    const diff = Math.max(0, energy - bed * 0.56);
    const scale = Math.max(0.2, 1 - bed * 0.44);
    const comb = b % 3 === 0 ? 1.12 : b % 2 === 0 ? 0.64 : 0.32;
    return clamp((diff / scale) * 1.28 * comb, 0, 1);
  });

  return prominent.map((val, b) => {
    const left = b > 0 ? prominent[b - 1] : 0;
    const right = b < bandCount - 1 ? prominent[b + 1] : 0;
    const neighborMax = Math.max(left, right);
    if (neighborMax > val && neighborMax > 0.03) {
      return val * 0.18;
    }
    return val;
  });
}


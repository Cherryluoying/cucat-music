/**
 * 核心音频可视化库
 * 包含频谱、波形、光谱分析的基础类
 * 支持 Blue-Bloom 主题和未来扩展
 */

/**
 * 通用波形可视化类
 * 支持多种渲染模式：平滑线条、柱状、快速衰减
 */
export type WaveformVisualizerOptions = {
  variant?: "smooth" | "bars" | "fast";
  packetCount?: number;
  height?: number;
  color?: string;
};

export type SpectrumVisualizerOptions = {
  direction?: "horizontal" | "vertical";
  barCount?: number;
  barWidth?: number;
  barGap?: number;
  color?: string;
  smoothing?: number;
};

export function toGpuSpectrum(values: ArrayLike<number> | null | undefined, target = new Float32Array(512)): Float32Array {
  const count = Math.min(target.length, values?.length || 0);
  target.fill(0);
  for (let index = 0; index < count; index += 1) {
    target[index] = Math.max(0, Math.min(1, Number(values?.[index] || 0) / 255));
  }
  return target;
}

export class WaveformVisualizer {
  variant: "smooth" | "bars" | "fast";
  packetCount: number;
  height: number;
  color: string;
  smoothedPackets: number[];
  frameId: number;

  constructor(options: WaveformVisualizerOptions = {}) {
    this.variant = options.variant ?? 'smooth'; // 'smooth' | 'bars' | 'fast'
    this.packetCount = options.packetCount ?? 16;
    this.height = options.height ?? 52;
    this.color = options.color ?? 'rgba(236, 249, 255, 0.75)';
    this.smoothedPackets = new Array(this.packetCount).fill(0);
    this.frameId = 0;
  }

  /**
   * 频率域采样：从连续频率数据中提取离散"数据包"
   * 模拟 Blue-Bloom 的频域分析
   */
  extractWavePackets(frequencyData: ArrayLike<number>, isPlaying: boolean): number[] {
    if (!isPlaying || !frequencyData.length) {
      return new Array(this.packetCount).fill(0);
    }

    const minFreq = 70;
    const maxFreq = 6400;
    const nyquist = 22050;
    const direct = frequencyData.length < 96;

    let maxRaw = 0;
    const tilted = Array.from({ length: this.packetCount }, (_, b) => {
      const t = b / (this.packetCount - 1);
      let raw = 0;

      if (direct) {
        raw = this._sampleBin(frequencyData, t * (frequencyData.length - 1));
      } else {
        const freq = minFreq * Math.pow(maxFreq / minFreq, t);
        const bin = (freq / nyquist) * (frequencyData.length - 1);
        raw =
          this._sampleBin(frequencyData, bin - 1) * 0.2 +
          this._sampleBin(frequencyData, bin) * 0.6 +
          this._sampleBin(frequencyData, bin + 1) * 0.2;
      }

      const val = raw * (0.82 + 0.42 * t);
      if (val > maxRaw) maxRaw = val;
      return val;
    });

    const activity = this._clamp((maxRaw - 12) / 70, 0, 1);
    if (activity <= 0.01) return new Array(this.packetCount).fill(0);

    const sorted = tilted.slice().sort((a, b) => a - b);
    const low = sorted[Math.floor(sorted.length * 0.28)] || 0;
    const high = sorted[Math.floor(sorted.length * 0.92)] || 1;
    const span = Math.max(16, high - low);

    const contrasted = tilted.map((v) =>
      Math.pow(this._clamp((v - low) / span, 0, 1), 1.2) * activity
    );

    // 参考 3.png：在局部波包爆发之间刻出平坦的谷值
    return contrasted.map((val, b) => {
      const prev = b > 0 ? contrasted[b - 1] : 0;
      const next = b < this.packetCount - 1 ? contrasted[b + 1] : 0;
      const localAvg = (prev + next) * 0.5;
      const prominent = Math.max(0, val - localAvg * 0.42);
      if (Math.max(prev, next) > val) return prominent * 0.22;
      return this._clamp(prominent * 1.35, 0, 1);
    });
  }

  /**
   * 在波包信封中评估特定位置的幅度
   * 用于绘制平滑的频谱覆盖线
   */
  evaluatePacketEnvelope(u: number, packets: readonly number[]): number {
    const radius = 0.058;
    let sum = 0;

    for (let i = 0; i < packets.length; i += 1) {
      const amp = packets[i];
      if (amp <= 0.005) continue;

      const center = 0.06 + 0.88 * (i / (packets.length - 1));
      const dist = Math.abs(u - center);
      if (dist >= radius) continue;

      const lobe = Math.cos((Math.PI * 0.5 * dist) / radius);
      const shaped = amp * Math.pow(lobe, 2.4);
      sum += shaped * shaped * shaped;
    }

    return Math.cbrt(sum);
  }

  /**
   * 绘制平滑波形（Blue-Bloom progress 模式）
   */
  drawSmoothWaveform(context: CanvasRenderingContext2D, width: number, height: number, _progress: number, smoothedPackets: readonly number[]): void {
    const mid = height / 2;
    const totalSamples = Math.max(720, width);
    const maxPacketAmp = height * 0.45;
    const active = smoothedPackets.some((v) => v > 0);
    const slowBridgeAmp = active ? height * 0.032 : 0;

    context.strokeStyle = this.color;
    context.lineWidth = Math.max(1, (window.devicePixelRatio || 1) * 1.12);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();

    for (let i = 0; i <= totalSamples; i += 1) {
      const u = i / totalSamples;
      const x = u * width;
      const edgeFade = Math.pow(Math.sin(Math.PI * u), 0.68);
      const packetEnv = this.evaluatePacketEnvelope(u, smoothedPackets);
      const carrier = Math.sin(u * 395.2) * (0.82 + 0.18 * Math.cos(u * 98.8));
      const bridgeWave =
        Math.sin(u * Math.PI * 13 + 0.5) * 0.62 +
        Math.sin(u * Math.PI * 25 + 1.7) * 0.38;
      const yOffset =
        (packetEnv * maxPacketAmp * carrier +
          (1 - Math.min(1, packetEnv * 2.0)) * slowBridgeAmp * bridgeWave) *
        edgeFade;
      const y = mid + yOffset;

      if (i === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }

    context.stroke();
  }

  /**
   * 绘制简化波形（快速衰减模式）
   */
  drawFastWaveform(context: CanvasRenderingContext2D, width: number, height: number, frequencyData: ArrayLike<number>): void {
    const values = frequencyData.length ? frequencyData : [128, 128];
    const points = values.length;
    const mid = height / 2;

    let peak = 0;
    for (let index = 0; index < values.length; index += 1) {
      peak = Math.max(peak, Math.abs((Number(values[index] ?? 128) - 128) / 128));
    }

    const amplitudeScale =
      peak > 0.012 ? Math.min(8, 0.48 / peak) : 0;

    context.strokeStyle = this.color;
    context.lineWidth = Math.max(1, (window.devicePixelRatio || 1) * 1.6);
    context.lineCap = 'round';
    context.beginPath();

    for (let index = 0; index < points; index += 1) {
      const x = points === 1 ? 0 : (index / (points - 1)) * width;
      const value = (Number(values[index] ?? 128) - 128) / 128;
      const y = mid + value * height * 0.42 * amplitudeScale;

      index ? context.lineTo(x, y) : context.moveTo(x, y);
    }

    context.stroke();
  }

  /**
   * 绘制柱状频谱（新增，用于 3.png 风格）
   */
  drawBarSpectrum(context: CanvasRenderingContext2D, width: number, height: number, frequencyData: ArrayLike<number>, variant: "horizontal" | "vertical" = 'horizontal'): void {
    const bars = Math.min(32, frequencyData.length / 4);
    const barWidth = width / bars;
    const barGap = Math.max(1, barWidth * 0.15);

    context.fillStyle = this.color;

    for (let i = 0; i < bars; i += 1) {
      const startIdx = Math.floor((i / bars) * (frequencyData.length - 1));
      const endIdx = Math.floor(((i + 1) / bars) * frequencyData.length);
      let sum = 0;

      for (let j = startIdx; j < endIdx; j += 1) {
        sum += Number(frequencyData[j] ?? 128);
      }

      const avg = sum / (endIdx - startIdx);
      const normalized = Math.max(0, (avg - 128) / 128);

      if (variant === 'horizontal') {
        const barHeight = normalized * height * 0.8;
        const y = height - barHeight;
        context.fillRect(
          i * barWidth + barGap * 0.5,
          y,
          barWidth - barGap,
          barHeight
        );
      } else {
        // 竖直模式
        const barHeight = normalized * width * 0.8;
        context.fillRect(
          0,
          i * barWidth + barGap * 0.5,
          barHeight,
          barWidth - barGap
        );
      }
    }
  }

  // 工具方法
  _sampleBin(values: ArrayLike<number>, floatIndex: number): number {
    const idx = this._clamp(floatIndex, 0, values.length - 1);
    const low = Math.floor(idx);
    const high = Math.min(values.length - 1, low + 1);
    const frac = idx - low;
    return (Number(values[low]) || 0) * (1 - frac) + (Number(values[high]) || 0) * frac;
  }

  _clamp(val: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, val));
  }

  /**
   * 平滑数据包幅度（用于动画）
   */
  smoothPackets(current: readonly number[], target: readonly number[], _isPlaying: boolean): number[] {
    return current.map((curr, idx) => {
      const tgt = target[idx] || 0;
      const rate = tgt > curr ? 0.9 : 0.2;
      const next = curr + (tgt - curr) * rate;
      return next < 0.004 ? 0 : next;
    });
  }
}

/**
 * 频谱可视化类
 * 支持水平/竖直柱状、环形等多种布局
 */
export class SpectrumVisualizer {
  direction: "horizontal" | "vertical";
  barCount: number;
  barWidth: number;
  barGap: number;
  color: string;
  smoothing: number;
  previousBars: number[];

  constructor(options: SpectrumVisualizerOptions = {}) {
    this.direction = options.direction ?? 'horizontal'; // 'horizontal' | 'vertical'
    this.barCount = options.barCount ?? 32;
    this.barWidth = options.barWidth ?? 4;
    this.barGap = options.barGap ?? 2;
    this.color = options.color ?? 'rgba(236, 249, 255, 0.75)';
    this.smoothing = options.smoothing ?? 0.7;
    this.previousBars = new Array(this.barCount).fill(0);
  }

  /**
   * 从频率数据生成柱状高度数组
   */
  generateBars(frequencyData: ArrayLike<number>): number[] {
    const bars = new Array(this.barCount).fill(0);
    if (!frequencyData.length) {
      this.previousBars.fill(0);
      return bars;
    }
    const minFreq = 60;
    const maxFreq = 6400;
    const nyquist = 22050;
    const direct = frequencyData.length < 96;

    for (let i = 0; i < this.barCount; i += 1) {
      const tLow = i / this.barCount;
      const tHigh = (i + 1) / this.barCount;
      let startIdx;
      let endIdx;
      if (direct) {
        startIdx = Math.floor(tLow * frequencyData.length);
        endIdx = Math.max(startIdx + 1, Math.floor(tHigh * frequencyData.length));
      } else {
        const freqLow = minFreq * Math.pow(maxFreq / minFreq, tLow);
        const freqHigh = minFreq * Math.pow(maxFreq / minFreq, tHigh);
        startIdx = Math.floor((freqLow / nyquist) * (frequencyData.length - 1));
        endIdx = Math.max(
          startIdx + 1,
          Math.ceil((freqHigh / nyquist) * (frequencyData.length - 1))
        );
      }

      let peak = 0;
      let sum = 0;
      let count = 0;
      for (let j = startIdx; j < Math.min(frequencyData.length, endIdx); j += 1) {
        const val = Number(frequencyData[j] ?? 0);
        if (val > peak) peak = val;
        sum += val;
        count += 1;
      }

      const raw = count ? peak * 0.65 + (sum / count) * 0.35 : 0;
      const tilt = 0.85 + 0.35 * tLow;
      bars[i] = Math.min(1, Math.max(0, (raw * tilt) / 255));
    }

    if (this.previousBars.length !== this.barCount) {
      this.previousBars = new Array(this.barCount).fill(0);
    }
    // 应用平滑
    for (let i = 0; i < this.barCount; i += 1) {
      this.previousBars[i] =
        (this.previousBars[i] || 0) * (1 - this.smoothing) +
        bars[i] * this.smoothing;
    }

    return this.previousBars.slice();
  }

  /**
   * 绘制水平柱状频谱
   */
  drawHorizontalBars(context: CanvasRenderingContext2D, width: number, height: number, bars: readonly number[]): void {
    const barHeight = height / this.barCount;

    context.fillStyle = this.color;

    for (let i = 0; i < this.barCount; i += 1) {
      const barLength = bars[i] * width * 0.95;
      const y = i * barHeight + this.barGap;
      context.fillRect(this.barGap, y, barLength, barHeight - this.barGap * 2);
    }
  }

  /**
   * 绘制竖直柱状频谱
   */
  drawVerticalBars(context: CanvasRenderingContext2D, width: number, height: number, bars: readonly number[]): void {
    const barWidth = width / this.barCount;

    context.fillStyle = this.color;

    for (let i = 0; i < this.barCount; i += 1) {
      const barHeight = bars[i] * height * 0.95;
      const x = i * barWidth + this.barGap;
      const y = height - barHeight;
      context.fillRect(x, y, barWidth - this.barGap * 2, barHeight);
    }
  }

  /**
   * 绘制方法（自动选择方向）
   */
  draw(context: CanvasRenderingContext2D, width: number, height: number, frequencyData: ArrayLike<number>): void {
    const bars = this.generateBars(frequencyData);

    if (this.direction === 'vertical') {
      this.drawVerticalBars(context, width, height, bars);
    } else {
      this.drawHorizontalBars(context, width, height, bars);
    }
  }
}

/**
 * 预设配置
 */
export const visualizationPresets = {
  blueBlooomSmoothWave: {
    variant: 'smooth',
    packetCount: 16,
    height: 52,
    color: 'rgba(236, 249, 255, 0.75)',
  },
  blueBlooomInner: {
    variant: 'fast',
    packetCount: 128,
    height: 32,
    color: 'rgba(239, 248, 255, 0.9)',
  },
  spectrum32Vertical: {
    direction: 'vertical',
    barCount: 32,
    barWidth: 3,
    barGap: 1,
    color: 'rgba(236, 249, 255, 0.75)',
  },
  spectrum32Horizontal: {
    direction: 'horizontal',
    barCount: 32,
    barWidth: 4,
    barGap: 2,
    color: 'rgba(236, 249, 255, 0.75)',
  },
};

export default {
  WaveformVisualizer,
  SpectrumVisualizer,
  visualizationPresets,
};

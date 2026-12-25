import { AudioVisualizerBase, type AudioVisualizationFrame, type AudioVisualizationInstance, type AudioVisualizationModeId, type AudioVisualizationOptions } from "./index.ts";
import { SpectrumVisualizer, WaveformVisualizer, toGpuSpectrum } from "../../shared/audio-visualizations.ts";
import { extractDetailedSpectrumBands } from "../../shared/audio/bands.ts";
import { buildHorizontalEnvelope } from "../../shared/audio/horizontal-envelope-visualizer.ts";
import type { PixiAudioMode, PixiAudioRenderer } from "../../shared/audio/pixi-webgl2.ts";

const modes: Record<AudioVisualizationModeId, PixiAudioMode> = {
  "wave-line": "wave",
  "wave-packet": "wave-packet",
  "wave-pulse": "wave-pulse",
  "spectrum-bars": "spectrum-bars-vertical",
  "spectrum-horizontal": "spectrum-bars-horizontal",
  "spectrum-mirror": "spectrum-mirror",
  "spectrum-ring": "spectrum-ring",
  "spectrum-dots": "spectrum-dots",
  "envelope-fill": "envelope-fill",
  "envelope-upper": "envelope-fill-upper",
  "envelope-lower": "envelope-fill-lower",
  "envelope-stroke": "envelope",
  "envelope-outline": "envelope-stroke-both",
};

const empty = new Float32Array();
const silence = new Float32Array([128,128]);

/** Each surface owns its envelope history. Never feed an already normalised band back through the FFT path. */
export class VisualizationBands {
  readonly wave = new WaveformVisualizer();
  readonly bars = new SpectrumVisualizer({ smoothing: .9 });
  private packets: number[] = this.wave.smoothedPackets;
  private bands = new Float32Array(112);
  private line = new Float32Array(0);

  sample(frame: AudioVisualizationFrame, mode: AudioVisualizationModeId, count: number): ArrayLike<number> {
    const values = frame.playing ? frame.spectrum : empty;
    if (mode === "wave-packet") {
      this.packets = this.wave.smoothPackets(this.packets, this.wave.extractWavePackets(values, frame.playing), frame.playing);
      return this.packets;
    }
    if (mode === "wave-line") {
      const samples = frame.playing && frame.timeDomain?.length ? frame.timeDomain : values.length ? values : silence;
      if (this.line.length !== samples.length) this.line = new Float32Array(samples.length);
      return toGpuSpectrum(samples, this.line);
    }
    if (mode.startsWith("envelope-")) {
      const target = extractDetailedSpectrumBands(values);
      for (let i=0; i<this.bands.length; i++) {
        const previous = this.bands[i];
        const next = previous + (target[i]-previous) * (target[i] > previous ? .9 : .22);
        this.bands[i] = next < .004 ? 0 : next;
      }
      return this.bands;
    }
    this.bars.barCount = count;
    return this.bars.generateBars(values);
  }
}

function paint2D(ctx: CanvasRenderingContext2D, options: AudioVisualizationOptions, data: ArrayLike<number>, wave: WaveformVisualizer) {
  const { width: w, height: h } = ctx.canvas;
  const { mode, color } = options;
  ctx.clearRect(0,0,w,h);
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.2, window.devicePixelRatio || 1);
  if (mode === "wave-packet") {
    wave.color = color;
    wave.drawSmoothWaveform(ctx,w,h,0,Array.from(data));
    return;
  }
  if (mode === "wave-line") {
    ctx.beginPath();
    for (let i=0; i<data.length; i++) ctx.lineTo(i*w/Math.max(1,data.length-1),h*(.95-data[i]*.9));
    ctx.stroke();
    return;
  }
  if (mode.startsWith("envelope-") || mode === "wave-pulse") {
    const up = mode === "envelope-upper", down = mode === "envelope-lower";
    const path = buildHorizontalEnvelope(data, {
      width: w, height: h, baselineY: up ? h : down ? 0 : h/2,
      maxAmplitude: h*(up || down ? .94 : .46), radius: 1.25/data.length,
    });
    if (mode === "envelope-stroke" || mode === "envelope-outline") {
      ctx.stroke(new Path2D(path.stroke));
      if (mode === "envelope-outline") ctx.stroke(new Path2D(path.lowerStroke));
    } else ctx.fill(new Path2D(up ? path.upperFill : down ? path.lowerFill : path.fill));
    return;
  }
  const dx = w/data.length, dy = h/data.length;
  for (let i=0; i<data.length; i++) {
    const level = data[i];
    if (!level) continue;
    const x = (i+.5)*dx, size = h*.96*level;
    if (mode === "spectrum-horizontal") ctx.fillRect(0,(i+.14)*dy,w*.96*level,.72*dy);
    else if (mode === "spectrum-ring") {
      const r = Math.min(w,h);
      ctx.save();
      ctx.translate(w/2,h/2);
      ctx.rotate((i+.5)*Math.PI*2/data.length);
      ctx.fillRect(.22*r,-.65*r/data.length,.26*level*r,1.3*r/data.length);
      ctx.restore();
    } else if (mode === "spectrum-dots") {
      const step = Math.max(4,h/9);
      for (let y=step/2; y<size; y+=step) {
        ctx.beginPath();
        ctx.arc(x,h-y,.38*Math.min(step,dx),0,2*Math.PI);
        ctx.fill();
      }
    } else ctx.fillRect(x-.36*dx,mode === "spectrum-mirror" ? (h-size)/2 : h-size,.72*dx,size);
  }
}

export class PixiAudioVisualizer extends AudioVisualizerBase {
  readonly id: string = "core.pixi-webgl2";
  readonly title: string = "PixiJS · WebGL2";
  readonly engine = "pixi-webgl2" as const;
  readonly modes = Object.freeze(Object.keys(modes) as AudioVisualizationModeId[]);

  async create(host: HTMLElement, initial: AudioVisualizationOptions): Promise<AudioVisualizationInstance> {
    const makeCanvas = () => {
      const element = document.createElement("canvas");
      element.className = "cucat-audio-visualizer";
      element.style.cssText = "width:100%;height:100%;display:block;pointer-events:none";
      element.setAttribute("aria-hidden","true");
      return element;
    };
    let canvas = makeCanvas();
    let gpu: PixiAudioRenderer | null = null;
    let ctx: CanvasRenderingContext2D | null = null;
    let disposed = false;
    let options = initial;
    let samples = new VisualizationBands();
    let data: ArrayLike<number> = empty;
    let width = 1, height = 1;
    let decay = 0;
    const count = () => Math.min(128, Math.max(1, Math.round(options.barCount || 32) || 32));
    const fallback = () => {
      canvas.removeEventListener("webglcontextlost", lost);
      const replacement = makeCanvas();
      canvas.replaceWith(replacement);
      canvas = replacement;
      const previous = gpu;
      gpu = null;
      ctx = canvas.getContext("2d");
      canvas.dataset.engine = "canvas2d";
      previous?.destroy();
    };
    function lost(event: Event) {
      event.preventDefault();
      if (disposed) return;
      fallback();
      paint();
    }
    function paint() {
      if (disposed) return;
      canvas.dataset.mode = options.mode;
      if (gpu) {
        try {
          gpu.draw(data,width,height,options.color,modes[options.mode],count(),true);
          return;
        } catch { fallback(); }
      }
      if (!ctx) return;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      paint2D(ctx,options,data,samples.wave);
    }
    try {
      const { createPixiAudioRenderer } = await import("../../shared/audio/pixi-webgl2.ts");
      gpu = await createPixiAudioRenderer(canvas);
    } catch { /* Optional GPU runtime. A 2D context needs a fresh canvas. */ }
    if (gpu) {
      canvas.dataset.engine = "pixi-webgl2";
      canvas.addEventListener("webglcontextlost", lost);
    } else fallback();
    host.append(canvas);
    function resize(w: number, h: number, ratio: number) {
      if (disposed) return;
      const scale = Math.min(3, Math.max(1,ratio || 1));
      width = Math.max(1, Math.round(w*scale));
      height = Math.max(1, Math.round(h*scale));
      paint();
    }
    function update(frame: AudioVisualizationFrame) {
      if (disposed) return;
      cancelAnimationFrame(decay);
      data = samples.sample(frame, options.mode, count());
      paint();
      if (!frame.playing && (options.mode === "wave-packet" || options.mode.startsWith("envelope-"))
        && Array.prototype.some.call(data, (v: number) => v > 0)) {
        decay = requestAnimationFrame(() => update(frame));
      }
    }
    resize(host.clientWidth,host.clientHeight,window.devicePixelRatio);
    return {
      update, resize,
      configure(next) {
        if (disposed) return;
        if (next.mode !== options.mode) {
          cancelAnimationFrame(decay);
          samples = new VisualizationBands();
          data = empty;
        }
        options = next;
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        cancelAnimationFrame(decay);
        canvas.removeEventListener("webglcontextlost", lost);
        canvas.remove();
        gpu?.destroy();
      },
    };
  }
}

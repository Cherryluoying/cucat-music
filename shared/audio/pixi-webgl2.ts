import { Buffer, BufferImageSource, BufferUsage, Color, Geometry, Mesh, Shader, Texture, UniformGroup, WebGLRenderer } from "pixi.js";

const modes = {
  "wave": 0, "spectrum-bars-vertical": 1, "envelope": 2, "envelope-fill-upper": 3,
  "envelope-fill-lower": 4, "spectrum-bars-horizontal": 5, "wave-packet": 6,
  "wave-pulse": 7, "spectrum-mirror": 8, "spectrum-dots": 9, "spectrum-ring": 10,
  "envelope-fill": 11, "envelope-stroke-both": 12,
} as const;
export type PixiAudioMode = keyof typeof modes;
export type PixiAudioRenderer = {
  draw(input: ArrayLike<number>, width: number, height: number, color: string, mode?: PixiAudioMode, barCount?: number, normalized?: boolean): void;
  resize(width: number, height: number): void;
  destroy(): void;
};

const vertex = `#version 300 es
precision highp float;
in vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0., 1.); }
`;

const fragment = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform sampler2D uValuesTex;
uniform float uCount;
uniform float uMode;
uniform float uBarCount;
uniform vec4 uTint;
out vec4 outColor;

float readValue(float i) {
  return texelFetch(uValuesTex, ivec2(int(clamp(i, 0., uCount - 1.)), 0), 0).r;
}
float curve(float x) {
  float p = x * (uCount - 1.);
  float i = floor(p);
  float t = fract(p);
  float s = 1. - t;
  return (s*s*s*readValue(i-1.) + (4.-6.*t*t+3.*t*t*t)*readValue(i)
    + (4.-6.*s*s+3.*s*s*s)*readValue(i+1.) + t*t*t*readValue(i+2.)) / 6.;
}
float stroke(float d) {
  float slope = max(1., length(vec2(dFdx(d), dFdy(d))));
  return 1. - smoothstep(.2, 1.25, abs(d)/slope);
}
float packetY(float x) {
  float pos = (x - .06) * (15. / .88);
  float sum = 0.;
  // The support of each cosine lobe is narrower than one packet interval.
  for (int k = 0; k < 2; k++) {
    float i = floor(pos) + float(k);
    if (i < 0. || i > 15.) continue;
    float weight = cos(1.57079633 * min(1., abs(pos-i) * (.88 / 15. / .058)));
    float a = readValue(i) * pow(max(0., weight), 2.4);
    sum += a*a*a;
  }
  float amp = pow(sum, 1./3.);
  float edge = pow(max(0., sin(3.14159265*x)), .68);
  float carrier = sin(x*395.2) * (.82 + .18*cos(x*98.8));
  float bridge = .62*sin(x*40.84+.5) + .38*sin(x*78.54+1.7);
  return uResolution.y * (.5 - edge * (.45*amp*carrier + .032*bridge*(1.-min(1.,amp*2.))*step(.001,amp)));
}
void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 uv = p / uResolution;
  float mid = uResolution.y * .5;
  float alpha = 0.;
  int mode = int(uMode);
  if (mode == 6) {
    // Sample both sides of a pixel so narrow crests stay connected.
    float a = packetY((p.x-.5)/uResolution.x);
    float b = packetY((p.x+.5)/uResolution.x);
    float d = (p.y - (a+b)*.5) * inversesqrt(1. + (a-b)*(a-b));
    alpha = 1. - smoothstep(.12, 1.18, abs(d));
  } else if (mode == 1 || mode == 5 || mode == 8 || mode == 9 || mode == 10) {
    bool horizontal = mode == 5;
    float axis = horizontal ? 1.-uv.y : uv.x;
    float span = horizontal ? uResolution.y : uResolution.x;
    vec2 v = p - uResolution*.5;
    if (mode == 10) {
      axis = atan(v.y,v.x)/6.2831853 + .5;
      span = 6.2831853*length(v);
    }
    float i = floor(axis*uBarCount);
    float level = readValue(floor((i+.5)*uCount/uBarCount));
    float side = abs(fract(axis*uBarCount)-.5);
    float edge = (.36-side)*span/uBarCount;
    float depth = horizontal ? uResolution.x*.96*level-p.x : uResolution.y*.96*level-p.y;
    if (mode == 8) depth = mid*.94*level-abs(p.y-mid);
    if (mode == 9) {
      float stepY = max(4., uResolution.y/9.);
      vec2 offset = vec2(side*span/uBarCount, (fract(p.y/stepY)-.5)*stepY);
      edge = min(span/uBarCount, stepY)*.38-length(offset);
    }
    if (mode == 10) {
      float radius = min(uResolution.x,uResolution.y);
      depth = min(length(v)-radius*.22, radius*(.22+.26*level)-length(v));
    }
    alpha = smoothstep(-.6,.6,min(edge,depth))*step(.001,level);
  } else {
    float h = curve(uv.x)*uResolution.y;
    if (mode == 0) alpha = stroke(p.y-(mid+(h-mid)*.9));
    else if (mode == 2) alpha = stroke(p.y-mid-h*.45);
    else if (mode == 12) alpha = stroke(abs(p.y-mid)-h*.45);
    else {
      float d = h*.46 - abs(p.y-mid);
      if (mode == 3) d = h*.94-p.y;
      if (mode == 4) d = h*.94-(uResolution.y-p.y);
      float aa = max(.65,fwidth(d)*.55);
      alpha = smoothstep(-aa,aa,d)*min(1.,h);
      if (mode == 7) alpha *= .72;
    }
  }
  // Pixi's normal blend mode expects premultiplied colour.
  outColor = vec4(uTint.rgb,1.) * (uTint.a * alpha);
}
`;

export async function createPixiAudioRenderer(canvas: HTMLCanvasElement | null): Promise<PixiAudioRenderer | null> {
  const context = canvas?.getContext("webgl2", { alpha: true, antialias: true, stencil: true });
  if (!context || !canvas) return null;
  const renderer = new WebGLRenderer();
  try {
    await renderer.init({ canvas, context, backgroundAlpha: 0, resolution: 1, antialias: true });
    const positions = new Buffer({
      data: new Float32Array([-1,-1, 1,-1, 1,1, -1,1]),
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
    });
    const geometry = new Geometry({
      attributes: { aPosition: { buffer: positions, format: "float32x2" } },
      indexBuffer: [0,1,2, 0,2,3],
    });
    const bytes = new Uint8Array(2048);
    const texture = new BufferImageSource({
      resource: bytes, width: bytes.length, height: 1, format: "r8unorm", scaleMode: "nearest",
    });
    const uniforms = new UniformGroup({
      uResolution: { value: [1,1], type: "vec2<f32>" },
      uCount: { value: 1, type: "f32" },
      uMode: { value: 0, type: "f32" },
      uBarCount: { value: 32, type: "f32" },
      uTint: { value: [1,1,1,1], type: "vec4<f32>" },
    });
    const shader = Shader.from({ gl: { vertex, fragment }, resources: { uniforms, uValuesTex: texture } });
    const mesh = new Mesh({ geometry, shader });
    let disposed = false;
    let lastColor = "";
    function resize(width: number, height: number) {
      if (disposed || (width === renderer.width && height === renderer.height && uniforms.uniforms.uResolution[0] === width && uniforms.uniforms.uResolution[1] === height)) return;
      renderer.resize(width, height);
      uniforms.uniforms.uResolution = [width, height];
    }
    return {
      resize,
      draw(input, width, height, color, mode = "wave", barCount = 32, normalized = false) {
        if (disposed || context.isContextLost()) return;
        resize(width, height);
        const count = Math.min(input.length, bytes.length);
        const scale = !normalized && (mode === "wave" || mode === "wave-pulse" || mode === "spectrum-mirror") ? 1 : 255;
        for (let i=0; i<count; i++) bytes[i] = Math.round(Math.max(0, Math.min(255, input[i]*scale)));
        if (!count) bytes[0] = 0;
        texture.update();
        uniforms.uniforms.uCount = Math.max(1,count);
        uniforms.uniforms.uBarCount = Math.max(1,Math.min(128,Math.round(barCount) || 32));
        uniforms.uniforms.uMode = modes[mode];
        if (color !== lastColor) {
          try { uniforms.uniforms.uTint = Array.from(new Color(color).toArray()); }
          catch { uniforms.uniforms.uTint = [1,1,1,1]; }
          lastColor = color;
        }
        renderer.render({ container: mesh, clear: true });
      },
      destroy() {
        if (disposed) return;
        disposed = true;
        mesh.destroy();
        shader.resources.uValuesTex = Texture.EMPTY.source;
        shader.destroy();
        geometry.destroy(true);
        texture.destroy();
        renderer.destroy();
      },
    };
  } catch (error) {
    renderer.destroy();
    console.warn("WebGL2 初始化失败", error);
    return null;
  }
}

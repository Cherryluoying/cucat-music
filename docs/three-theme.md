# Three.js 与 WebGL 3D 主题

Three.js 是可选渲染能力。Core 通过 `shared/three` 提供经过验证的共享运行时，申请 `graphics.webgl` 权限并在清单声明 `rendering.engine: "three"` 的主题才能使用它。

普通主题和 Core 默认 UI 不依赖 Three.js。只有启用 3D 主题时才加载渲染运行时代码，避免增加普通启动路径的体积和初始化成本。ABI 锁定 Three.js 主版本范围，防止每个插件打包不同版本的渲染器。

## 清单

```json
{
  "types": ["theme"],
  "permissions": ["ui.theme", "graphics.webgl"],
  "rendering": {
    "engine": "three",
    "versionRange": "^0.180.0",
    "preferredContext": "webgl2"
  }
}
```

## 宿主门面

```ts
import type * as THREE from "three";

export interface ThreeSurfaceOptions {
  antialias?: boolean;
  alpha?: boolean;
  powerPreference?: "default" | "low-power" | "high-performance";
  preferredContext?: "webgl2" | "webgl";
}

export interface GraphicsApi {
  createThreeSurface(
    root: HTMLElement,
    options?: ThreeSurfaceOptions,
  ): Promise<ThreeSurface>;
}

export interface ThreeSurface {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  resize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}
```

插件使用 Three.js 公共 API 创建自己的场景、相机、材质和几何体。Core 不把默认主题的 renderer、WebGL context 或场景对象交给插件。不同插件拥有各自的渲染实例。

## 生命周期

主题必须处理宿主通知的尺寸、设备像素比、页面可见性和 WebGL 上下文丢失。页面隐藏时暂停动画循环，并限制像素比和帧率以控制 GPU 与电量。

停用和热更新时必须释放 renderer、几何体、材质、纹理、监听器和动画循环。WebGL 上下文不可用、丢失或初始化失败时，主题挂载失败，Core 直接切回内置默认主题。3D 插件故障不能停止播放、破坏队列或阻塞设置页。

隔离 iframe 不能把 `THREE` 对象通过 RPC 传给 Core。隔离主题可以在自己的 iframe 内加载 Three.js，通过普通 DTO 接收播放快照。后端插件不能接收 WebGL 对象。

## 性能边界

主题应优先使用 WebGL2，声明允许时再回退到 WebGL。渲染循环使用 `requestAnimationFrame`，避免在页面隐藏时持续运行。音频频谱数据通过 `audio.analyze` 订阅传入，主题不得直接访问 Core 音频元素或 AudioContext。

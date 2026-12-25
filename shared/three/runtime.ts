import * as THREE from "three";

export type ThreeThemeHandle = {
  scene: THREE.Scene;
  camera: THREE.Camera;
  renderer: THREE.WebGLRenderer;
  dispose(): void;
};

export function supportsWebGL2() {
  if (typeof document === "undefined") return false;
  const canvas = document.createElement("canvas");
  return Boolean(canvas.getContext("webgl2"));
}

export function mountThreeTheme(
  host: HTMLElement,
  createScene: (context: { scene: THREE.Scene; camera: THREE.PerspectiveCamera }) => void,
): ThreeThemeHandle {
  if (!supportsWebGL2()) throw new Error("当前设备不支持 WebGL2");
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  host.replaceChildren(renderer.domElement);

  const resize = () => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  createScene({ scene, camera });
  resize();

  let frame = 0;
  const render = () => {
    renderer.render(scene, camera);
    frame = requestAnimationFrame(render);
  };
  render();

  return {
    scene,
    camera,
    renderer,
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((item) => item.dispose());
        else material?.dispose();
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

import interact from "interactjs";

export type TouchSurfaceOptions = {
  onSwipe?: (direction: "left" | "right" | "up" | "down", distance: number) => void;
  onTap?: () => void;
};

export function bindTouchSurface(element: HTMLElement | null, options: TouchSurfaceOptions = {}) {
  if (!element) return () => {};
  let startX = 0;
  let startY = 0;

  let startAt = 0;
  const interaction = interact(element).draggable({
    inertia: false,
    ignoreFrom: "button,input,a,select,textarea,[contenteditable=true],.settings-backdrop,.queue-panel,.mini-player,.main-miniplayer,.player-header",
    listeners: {
      start(event) {
        startAt = performance.now();
        startX = event.clientX;
        startY = event.clientY;
      },
      end(event) {
        const deltaX = event.clientX - startX;
        const deltaY = event.clientY - startY;
        const distance = Math.max(Math.abs(deltaX), Math.abs(deltaY));
        if (distance < 12 && performance.now() - startAt < 600) {
          options.onTap?.();
          return;
        }
        if (distance < 32 || !options.onSwipe) return;
        const direction = Math.abs(deltaX) > Math.abs(deltaY)
          ? deltaX > 0 ? "right" : "left"
          : deltaY > 0 ? "down" : "up";
        options.onSwipe(direction, distance);
      },
    },
  });

  return () => interaction.unset();
}

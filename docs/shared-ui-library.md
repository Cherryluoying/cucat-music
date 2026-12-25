# Shared UI library

Reusable player UI lives under `shared/ui`. It includes the shared icon and artwork components, the glass mini-player implementation, global theme styles, and the public re-exports in `shared/ui/index.ts`.

Audio analysis, PixiJS WebGL2 rendering, and Vue visualizer components live under `shared/audio`. Theme and plugin integration contracts remain in `base/ui-api`, which is the supported extension boundary.

`core/fallback-player` keeps only the Core adapter that connects Core-owned player props and events to the shared mini-player. The fallback theme imports the shared styles and components. It does not own copies of the shared mini-player, artwork, or icon implementations. The console remains isolated from player global-theme styles.

Built-in themes and plugins can import the shared Vue components directly, or implement `MiniPlayerBase`, `AudioVisualizerBase`, and `GlobalThemeBase` through the Base UI API.

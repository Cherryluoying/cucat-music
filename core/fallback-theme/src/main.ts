// Kept as a Core-only entry for recovery mode. Optional theme packs are loaded
// by the outer bootstrap layer and are absent from this fallback bundle.
import { createApp } from "vue";
import App from "./App.vue";
import "./style.scss";
import "./modern.scss";
import "./player-layout.scss";
import "../../../shared/ui/miniplayer/main-miniplayer.scss";
import "./collections.scss";
import "../../../shared/ui/liquid-glass.scss";
import "../../../shared/ui/global-theme.scss";

createApp(App).mount("#app");

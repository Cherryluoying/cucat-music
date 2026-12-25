import { PluginProcess, type PluginProcessOptions } from "./plugin-process.ts";

export class PluginSupervisor {
  readonly process = new PluginProcess();
  #restarts = 0;
  #disabled = false;

  constructor(private readonly maxRestarts = 3) {}

  get disabled() { return this.#disabled; }

  async start(options: PluginProcessOptions) {
    if (this.#disabled) throw new Error("插件已被禁用");
    try {
      await this.process.start(options);
      this.#restarts = 0;
    } catch (error) {
      this.#restarts += 1;
      if (this.#restarts > this.maxRestarts) this.#disabled = true;
      throw error;
    }
  }

  async restart(options: PluginProcessOptions) {
    await this.process.stop();
    return this.start(options);
  }

  async stop() {
    await this.process.stop();
  }
}

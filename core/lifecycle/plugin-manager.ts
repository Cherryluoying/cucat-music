import { validatePluginManifest } from "../../base/sdk/index.ts";
import type { PluginDefinition, PluginHandle } from "../../base/sdk/index.ts";

type PluginState = "installed" | "validating" | "starting" | "active" | "stopping" | "disabled" | "failed";

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("插件健康检查超时")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type PluginRuntime = {
  definition: PluginDefinition;
  handle: PluginHandle | null;
  state: PluginState;
  error?: string;
};

export class PluginManager {
  readonly #plugins = new Map<string, PluginRuntime>();
  readonly #locks = new Map<string, Promise<void>>();

  #withLock<T>(id: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.#locks.get(id) ?? Promise.resolve();
    const current = previous.then(operation, operation);
    this.#locks.set(id, current.then(() => undefined, () => undefined));
    return current;
  }

  register(definition: PluginDefinition) {
    validatePluginManifest(definition.manifest);
    if (this.#plugins.has(definition.manifest.id)) {
      throw new Error(`插件 ID 已注册：${definition.manifest.id}`);
    }
    this.#plugins.set(definition.manifest.id, {
      definition,
      handle: null,
      state: "installed",
    });
  }

  list() {
    return [...this.#plugins.values()].map(({ definition, handle, ...plugin }) => ({
      id: definition.manifest.id,
      version: definition.manifest.version,
      ...plugin,
      active: Boolean(handle),
    }));
  }

  async deactivate(id: string, reason: Parameters<PluginHandle["deactivate"]>[0]) {
    return this.#withLock(id, async () => {
      const runtime = this.#plugins.get(id);
      if (!runtime || !runtime.handle) return;
      runtime.state = "stopping";
      try {
        await runtime.handle.deactivate(reason);
      } finally {
        runtime.handle = null;
        runtime.state = "disabled";
      }
    });
  }

  async activate(
    id: string,
    api: Parameters<PluginDefinition["activate"]>[0],
    context: Parameters<PluginDefinition["activate"]>[1],
    timeoutMs = 10_000,
  ) {
    return this.#withLock(id, async () => {
      const runtime = this.#plugins.get(id);
      if (!runtime) throw new Error(`未知插件：${id}`);
      if (runtime.handle) return runtime.handle;

      runtime.state = "starting";
      let startedHandle: PluginHandle | null = null;
      try {
        const handle = await runtime.definition.activate(api, context);
        startedHandle = handle;
        if (!handle || typeof handle.deactivate !== "function") {
          throw new Error("插件没有返回有效的 deactivate 句柄");
        }
        if (handle.healthCheck) await withTimeout(handle.healthCheck(), timeoutMs);
        runtime.handle = handle;
        runtime.state = "active";
        runtime.error = undefined;
        return handle;
      } catch (error) {
        try {
          if (startedHandle) await startedHandle.deactivate("crash");
        } catch {
          // Keep the failed state even when a broken plugin cannot clean itself up.
        }
        runtime.handle = null;
        runtime.state = "failed";
        runtime.error = error instanceof Error ? error.message : String(error);
        throw error;
      }
    });
  }

  async replace(
    id: string,
    definition: PluginDefinition,
    api: Parameters<PluginDefinition["activate"]>[0],
    context: Parameters<PluginDefinition["activate"]>[1],
    lifecycle: { commit?: () => void; dispose?: () => void } = {},
    timeoutMs = 10_000,
  ) {
    return this.#withLock(id, async () => {
      validatePluginManifest(definition.manifest);
      const previous = this.#plugins.get(id);
      const previousHandle = previous?.handle ?? null;
      const candidate: PluginRuntime = { definition, handle: null, state: "starting" };
      this.#plugins.set(id, candidate);
      try {
        const rawHandle = await definition.activate(api, context);
        if (rawHandle.healthCheck) await withTimeout(rawHandle.healthCheck(), timeoutMs);
        lifecycle.commit?.();
        const handle: PluginHandle = {
          ...rawHandle,
          async deactivate(reason) {
            try { await rawHandle.deactivate(reason); }
            finally { lifecycle.dispose?.(); }
          },
        };
        candidate.handle = handle;
        candidate.state = "active";
        if (previousHandle) {
          try {
            await previousHandle.deactivate("upgrade");
          } catch (error) {
            if (previous) previous.error = `旧版本停用清理失败：${error instanceof Error ? error.message : String(error)}`;
          }
        }
        return handle;
      } catch (error) {
        try {
          if (candidate.handle) await candidate.handle.deactivate("crash");
        } catch {
          // The old runtime is still the recovery target even if cleanup fails.
        }
        this.#plugins.set(id, previous ?? candidate);
        lifecycle.dispose?.();
        if (previous) {
          previous.state = previousHandle ? "active" : "failed";
          previous.error = error instanceof Error ? error.message : String(error);
        }
        throw error;
      }
    });
  }
}

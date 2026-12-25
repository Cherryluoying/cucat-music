import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import readline from "node:readline";
import type { PluginError, RpcRequest, RpcResponse } from "../../base/sdk/index.ts";
import { validateRpcRequest, validateRpcResponse } from "../../base/sdk/index.ts";

export type PluginProcessOptions = {
  command: string;
  args?: string[];
  cwd: string;
  env?: Record<string, string>;
  startupTimeoutMs?: number;
};

export class PluginProcess {
  #child: ChildProcessWithoutNullStreams | null = null;
  #pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();

  async start(options: PluginProcessOptions) {
    if (this.#child) throw new Error("插件进程已经启动");
    const child = spawn(options.command, options.args ?? [], {
      cwd: options.cwd,
      env: { ...process.env, ...options.env, CUCAT_PLUGIN_PROTOCOL: "1" },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.#child = child;
    const lines = readline.createInterface({ input: child.stdout });
    lines.on("line", (line) => this.#receive(line));
    child.on("exit", (code, signal) => {
      const error = new Error(`插件进程退出：${code ?? signal ?? "unknown"}`);
      for (const pending of this.#pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(error);
      }
      this.#pending.clear();
      this.#child = null;
      lines.close();
    });
    await this.request("initialize", {}, options.startupTimeoutMs ?? 10_000);
  }

  request<T = unknown>(method: string, payload: unknown, timeoutMs = 10_000): Promise<T> {
    if (!this.#child) throw new Error("插件进程未启动");
    const request: RpcRequest = { apiVersion: "1", requestId: randomUUID(), method, payload };
    validateRpcRequest(request);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(request.requestId);
        reject(Object.assign(new Error(`插件 RPC 超时：${method}`), { code: "TIMEOUT" }));
      }, timeoutMs);
      this.#pending.set(request.requestId, { resolve: (value) => resolve(value as T), reject, timer });
      this.#child?.stdin.write(`${JSON.stringify(request)}\n`);
    });
  }

  async stop() {
    if (!this.#child) return;
    try { await this.request("shutdown", {}, 2_000); } catch { /* process may already be gone */ }
    this.#child.kill();
    this.#child = null;
  }

  #receive(line: string) {
    try {
      const response = JSON.parse(line) as RpcResponse;
      validateRpcResponse(response, response.requestId);
      const pending = this.#pending.get(response.requestId);
      if (!pending) return;
      this.#pending.delete(response.requestId);
      clearTimeout(pending.timer);
      if (response.ok === true) pending.resolve(response.result);
      else pending.reject(errorFromRpc(response.error));
    } catch {
      // Ignore malformed stdout. The health timeout will terminate the instance.
    }
  }
}

function errorFromRpc(error: PluginError) {
  return Object.assign(new Error(error.message), error);
}

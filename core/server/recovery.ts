import type { FastifyInstance } from "fastify";
import crypto from "node:crypto";
import { PluginRuntime } from "../lifecycle/plugin-runtime.ts";
import { runtimeConfig } from "./runtime-config.ts";

export function registerRecoveryRoutes(app: FastifyInstance, runtime: PluginRuntime) {
  app.get("/manage/recovery", async (_request, reply) => {
    reply.header("Cache-Control", "no-store, private");
    return reply.type("text/html; charset=utf-8").send(`<!doctype html>
      <title>CucatMusic Recovery</title>
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <h1>CucatMusic Recovery</h1>
      <p>此入口只依赖 Core 和 Data。插件出现问题时可以从这里禁用活动版本。</p>
      <pre id="status">loading...</pre>
      <script>
        fetch('/internal/recovery/status').then(r => r.json()).then(v => {
          document.querySelector('#status').textContent = JSON.stringify(v, null, 2)
        })
      </script>`);
  });

  app.get("/internal/recovery/status", async () => ({
    ok: true,
    plugins: runtime.list().map(({ directory, ...plugin }) => ({ ...plugin, directory: Boolean(directory) })),
  }));

  app.post<{ Params: { id: string } }>("/internal/recovery/plugins/:id/disable", async (request, reply) => {
    const expected = runtimeConfig.adminEntryKey || runtimeConfig.pluginApiKey;
    const supplied = String(request.headers["x-recovery-key"] || "");
    const valid = expected && Buffer.byteLength(expected) === Buffer.byteLength(supplied) && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(supplied));
    if (!valid) {
      return reply.code(404).send({ error: "Not Found" });
    }
    try {
      runtime.catalog.disable(request.params.id);
      await runtime.manager.deactivate(request.params.id, "user-disabled");
      return { ok: true, id: request.params.id };
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });
}

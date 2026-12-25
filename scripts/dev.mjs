import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const node = process.execPath;
const children = [
  spawn(node, [path.join(root, "node_modules/tsx/dist/cli.mjs"), "watch", "core/server/server.ts"], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  }),
  spawn(node, [path.join(root, "node_modules/vite/bin/vite.js"), "--host", "0.0.0.0", "--bypass-lock"], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  }),
];

let stopping = false;
function stop(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
  }
  setTimeout(() => process.exit(exitCode), 250).unref();
}

for (const child of children) {
  child.on("error", (error) => {
    console.error("Failed to start development process:", error);
    stop(1);
  });
  child.on("exit", (code, signal) => {
    if (stopping) return;
    const exitCode = code ?? (signal ? 1 : 0);
    if (exitCode !== 0) console.error(`Development process exited with code ${exitCode}${signal ? ` (${signal})` : ""}`);
    stop(exitCode);
  });
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

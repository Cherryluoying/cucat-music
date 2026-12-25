import { cpSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";

// Run the actual server modules against a fresh project root. Close SQLite by
// exiting the child before removing its temporary directory on Windows.
export function runIsolated(script) {
  const root = fileURLToPath(new URL("../",import.meta.url));
  const folder = path.join(root,"test-results");
  mkdirSync(folder,{recursive:true});
  const tmp = mkdtempSync(path.join(folder,"management-"));
  try {
    for (const dir of ["core/server","data","shared"]) {
      cpSync(path.join(root,dir),path.join(tmp,dir),{ recursive:true,
        filter: file => statSync(file).isDirectory() || file.endsWith(".ts") });
    }
    const result = spawnSync(process.execPath,[path.join(root,"test",script),tmp],{
      cwd:root,encoding:"utf8",timeout:90000
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stdout + result.stderr);
    if (result.stdout) console.log(result.stdout.trim());
  } finally {
    rmSync(tmp,{recursive:true,force:true});
  }
}

export async function fixture() {
  const tmp = process.argv[2];
  if (!tmp || !path.basename(tmp).startsWith("management-")) throw Error("Run with runIsolated");
  const {pathToFileURL} = await import("node:url");
  const {writeFileSync} = await import("node:fs");
  const load = name => import(pathToFileURL(path.join(tmp,name)).href);
  const {registerLibraryRoutes} = await load("core/server/library.ts");
  const {registerAdminRoutes} = await load("core/server/admin.ts");
  const {config} = await load("core/server/config.ts");
  const store = await load("data/repositories/store.ts");
  const music = path.join(tmp,"music");
  mkdirSync(music);
  for (const song of ["First","Second"]) writeFileSync(path.join(music,"Demo - "+song+".mp3"),"");
  const app = Fastify();
  const player = path.resolve("dist/player");
  await app.register(fastifyStatic,{root:player,serve:process.argv[1].endsWith("browser.mjs"),wildcard:false});
  const {deploymentSettings} = await load("core/server/runtime-config.ts");
  await deploymentSettings.update({storageType:"local",localRoot:music,libraryEntryKey:"test-library-key"});
  const library = await registerLibraryRoutes(app,config,
    {...store,deployment:deploymentSettings},path.join(player,"core/fallback-theme"));
  await registerAdminRoutes(app,path.resolve("dist/admin"),library);
  return app;
}

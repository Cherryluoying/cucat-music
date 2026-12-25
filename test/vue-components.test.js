import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import test from "node:test";
import { compileScript, compileTemplate, parse } from "vue/compiler-sfc";

test("Vue sources are valid UTF-8 and compile, including plugin and shared entries", () => {
  const files = globSync("{base,core,plugins,shared}/**/*.vue", {
    exclude: ["**/node_modules/**", "**/dist/**", "**/vendor/**"],
  });
  assert.ok(files.length);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (const filename of files) {
    const source = decoder.decode(readFileSync(filename));
    const { descriptor, errors } = parse(source, { filename });
    assert.deepEqual(errors.map(String), [], filename);
    if (descriptor.scriptSetup || descriptor.script) compileScript(descriptor, { id: filename });
    if (descriptor.template) {
      const template = compileTemplate({
        filename, id: filename, source: descriptor.template.content,
        compilerOptions: { expressionPlugins: ["typescript"] },
      });
      assert.deepEqual(template.errors.map(String), [], filename);
    }
  }
});

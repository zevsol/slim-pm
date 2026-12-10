import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { withTempDir } from "./helpers.mjs";

const checkUrl = new URL("../tools/check.mjs", import.meta.url).href;

function checkModules(sources) {
  return withTempDir((root) => {
    for (const [file, source] of Object.entries(sources)) {
      const target = path.join(root, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, source);
    }
    const code = `import { checkUiModules } from ${JSON.stringify(checkUrl)};
      process.stdout.write(JSON.stringify(checkUiModules(process.argv[1])));`;
    return JSON.parse(execFileSync(process.execPath, [
      "--experimental-vm-modules", "--no-warnings", "--input-type=module", "-e", code, root
    ], { encoding: "utf8" }));
  });
}

test("UI module gate parses side-effect imports and re-exports without evaluating modules", () => {
  const result = checkModules({
    "app.js": 'import "./views/stages.js"; throw new Error("never executed");\n',
    "views/stages.js": 'export { label } from\n /* comment */ "./stage-card.js";\n',
    "views/stage-card.js": 'export { label } from "../base/constants.js";\n',
    "base/constants.js": 'export const label = "local";\n'
  });
  assert.deepEqual(result, { errors: [], warnings: [] });
});

test("UI module gate rejects invalid syntax, dependencies and dynamic imports", () => {
  const { errors } = checkModules({
    "app.js": 'import "./views/stages"; import "node:path"; export * from "./views/missing.js";\n',
    "base/constants.js": 'import "../app.js";\n',
    "views/docs.js": 'const lazy = () => import /* comment with * */ ("../base/constants.js");\n',
    "views/focus.js": 'const lazy = () => import // comment\n ("../base/constants.js");\n',
    "views/stages.js": 'import "../../outside.js";\n',
    "model/api.js": 'export const invalid = ;\n'
  });
  assert.deepEqual(errors.map((message) => message.split(": ")[0]), [
    "app.js", "app.js", "app.js", "base/constants.js", "model/api.js", "views/docs.js", "views/focus.js", "views/stages.js"
  ]);
  assert.match(errors.join("\n"), /disallowed layer dependency/);
  assert.match(errors.join("\n"), /dynamic import\(\) is forbidden/);
  assert.match(errors.join("\n"), /import must resolve inside the UI module tree/);
});

test("UI module gate reports cycles even in modules unreachable from app and counts physical lines", () => {
  const { errors, warnings } = checkModules({
    "app.js": "// content\n".repeat(400),
    "views/stages.js": 'import "./stage-card.js";\n',
    "views/stage-card.js": 'export * from "./stages.js";\n',
    "views/by-tag.js": "// content\n".repeat(401),
    "views/decisions.js": "// content\n".repeat(600),
    "views/docs.js": "// content\n".repeat(601)
  });
  assert.deepEqual(warnings, ["views/by-tag.js: 401 lines exceeds the 400-line guideline", "views/decisions.js: 600 lines exceeds the 400-line guideline"]);
  assert.ok(errors.includes("views/docs.js: 601 lines exceeds the 600-line limit"));
  assert.ok(errors.includes("UI import cycle: views/stage-card.js -> views/stages.js -> views/stage-card.js"));
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT, withTempDir, withTempDirAsync, withUiServer, runCli, runCliJson } from "./helpers.mjs";

function resourceFiles(dir, relativeDir = "") {
  return fs.readdirSync(path.join(dir, relativeDir), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".") || entry.name.endsWith(".tmp")) return [];
    const relativePath = path.join(relativeDir, entry.name);
    if (entry.isDirectory()) return resourceFiles(dir, relativePath);
    return entry.isFile() ? [relativePath] : [];
  });
}

test("install supports dry-run, all targets, idempotency, --force, auto detection, global cursor warning, and standalone execution", () => {
  withTempDir((root) => {
    const tmp1 = path.join(root, "w1");
    const tmp2 = path.join(root, "w2");
    const tmp3 = path.join(root, "w3");
    const tmp4 = path.join(root, "w4");
    fs.mkdirSync(tmp1, { recursive: true });
    fs.mkdirSync(tmp2, { recursive: true });
    fs.mkdirSync(path.join(tmp3, ".claude"), { recursive: true });
    fs.mkdirSync(tmp4, { recursive: true });

    const resourceNames = resourceFiles(path.join(REPO_ROOT, "resources"));
    const scriptFiles = ["pm.mjs", ...fs.readdirSync(path.join(REPO_ROOT, "scripts", "lib"))
      .filter((name) => name.endsWith(".mjs"))
      .map((name) => path.join("lib", name))];
    assert.ok(scriptFiles.includes(path.join("lib", "cli.mjs")));
    const expectedAll = (1 + scriptFiles.length + resourceNames.length) * 2 + 1;

    // Dry run writes nothing
    const dry = runCliJson(["install", "--target", "all", "--root", tmp1, "--dry-run", "--json"]);
    assert.equal(dry.dryRun, true);
    assert.deepEqual(dry.targets, ["agents", "claude", "cursor"]);
    assert.equal(dry.created.length, expectedAll);
    assert.equal(fs.existsSync(path.join(tmp1, ".agents")), false);

    // Install all
    const inst = runCliJson(["install", "--target", "all", "--root", tmp1, "--json"]);
    assert.equal(inst.created.length, expectedAll);
    assert.deepEqual(inst.created, dry.created);
    for (const filePath of inst.created) {
      assert.equal(fs.existsSync(filePath), true);
    }
    const mdc = fs.readFileSync(path.join(tmp1, ".cursor", "rules", "slim-pm.mdc"), "utf8");
    assert.ok(mdc.includes("alwaysApply: false"));
    assert.ok(mdc.includes("npx slim-pm"));
    assert.equal(mdc.includes("<skill-dir>"), false);

    // Idempotent skip
    const skip = runCliJson(["install", "--target", "all", "--root", tmp1, "--json"]);
    assert.equal(skip.created.length, 0);
    assert.equal(skip.updated.length, 0);
    assert.equal(skip.skipped.length, expectedAll);

    // Forced overwrite with --key=val syntax
    const forced = runCliJson(["install", "--target=all", `--root=${tmp1}`, "--force", "--json"]);
    assert.equal(forced.updated.length, expectedAll);

    // Auto detection: empty non-TTY defaults to agents; .claude detected when present
    const autoEmpty = runCliJson(["install", "--target", "auto", "--root", tmp2, "--json"]);
    assert.deepEqual(autoEmpty.targets, ["agents"]);
    const autoClaude = runCliJson(["install", "--target", "auto", "--root", tmp3, "--json"]);
    assert.deepEqual(autoClaude.targets, ["claude"]);

    // Global cursor warns & skips without touching home dir
    const globalCursor = runCliJson(["install", "--target", "cursor", "--global", "--json"]);
    assert.deepEqual(globalCursor.targets, []);
    assert.equal(globalCursor.warnings.length, 1);

    // Both installed skills carry the full runtime and work from another directory.
    for (const target of [".agents", ".claude"]) {
      const installedSkill = path.join(tmp1, target, "skills", "slim-pm");
      const installedScripts = path.join(installedSkill, "scripts");
      assert.equal(fs.existsSync(path.join(installedSkill, "tools")), false);
      assert.equal(fs.existsSync(path.join(installedScripts, "check.mjs")), false);
      for (const scriptFile of scriptFiles) {
        assert.deepEqual(
          fs.readFileSync(path.join(installedScripts, scriptFile)),
          fs.readFileSync(path.join(REPO_ROOT, "scripts", scriptFile))
        );
      }
      for (const relativePath of resourceNames) {
        assert.deepEqual(
          fs.readFileSync(path.join(installedSkill, "resources", relativePath)),
          fs.readFileSync(path.join(REPO_ROOT, "resources", relativePath)),
          `${target}: ${relativePath}`
        );
      }
      const copiedPm = path.join(installedScripts, "pm.mjs");
      if (process.platform !== "win32") assert.ok(fs.statSync(copiedPm).mode & 0o111);
      const workspace = path.join(tmp4, target);
      fs.mkdirSync(workspace);
      const options = { cwd: workspace };
      runCli(["init", "--project", "Portable Smoke"], copiedPm, options);
      assert.equal(runCliJson(["next", "--json"], copiedPm, options).next.id, "P1.1");
    }
  });
});

test("fresh and upgraded skills serve the module entry and nested assets", async () => {
  await withTempDirAsync(async (tmp) => {
    const source = path.join(tmp, "source");
    const dest = path.join(tmp, "destination");
    for (const dir of [source, dest]) fs.mkdirSync(dir);
    runCli(["install", "--target", "agents", "--root", source]);
    const sourceSkill = path.join(source, ".agents", "skills", "slim-pm");
    const sourcePm = path.join(sourceSkill, "scripts", "pm.mjs");
    const fixture = path.join(sourceSkill, "resources", "ui", "js", "nested");
    fs.mkdirSync(path.join(fixture, ".hidden"), { recursive: true });
    fs.writeFileSync(path.join(fixture, "fixture.js"), "export const bundled = true;\n");
    fs.writeFileSync(path.join(fixture, "ignored.tmp"), "ignored\n");
    fs.writeFileSync(path.join(fixture, ".hidden", "ignored.js"), "ignored\n");

    runCli(["init", "--root", dest]);
    const oldResources = path.join(dest, ".agents", "skills", "slim-pm", "resources");
    fs.mkdirSync(oldResources, { recursive: true });
    const oldShell = path.join(oldResources, "ui.html");
    const legacyHtml = "<!doctype html><title>Legacy UI shell</title>\n";
    fs.writeFileSync(oldShell, legacyHtml);
    const entry = path.join(oldResources, "ui", "js", "app.js");
    const args = ["install", "--target", "agents,claude", "--root", dest, "--force", "--json"];
    const preview = runCliJson([...args, "--dry-run"], sourcePm);
    assert.ok(preview.updated.includes(oldShell));
    assert.ok(preview.created.includes(entry));
    assert.equal(fs.readFileSync(oldShell, "utf8"), legacyHtml);
    assert.equal(fs.existsSync(entry), false);
    const applied = runCliJson(args, sourcePm);
    assert.deepEqual(applied.updated, preview.updated);
    assert.deepEqual(applied.created, preview.created);
    for (const target of [".agents", ".claude"]) {
      const skill = path.join(dest, target, "skills", "slim-pm");
      const installedFixture = path.join(skill, "resources", "ui", "js", "nested");
      assert.deepEqual(fs.readdirSync(installedFixture), ["fixture.js"]);
      await withUiServer(dest, async (baseUrl) => {
        const asset = await fetch(`${baseUrl}/assets/ui/js/nested/fixture.js`);
        assert.equal(asset.status, 200);
        assert.equal(await asset.text(), "export const bundled = true;\n");
        const html = await (await fetch(`${baseUrl}/`)).text();
        assert.match(html, /data-csrf="[a-f0-9]+"/);
        const entryUrl = /<script type="module" src="([^"]+)"><\/script>/.exec(html)?.[1];
        assert.equal(entryUrl, "/assets/ui/js/app.js");
        const module = await fetch(baseUrl + entryUrl);
        assert.equal(module.status, 200);
        assert.match(module.headers.get("content-type"), /^application\/javascript/);
        assert.equal(await module.text(), fs.readFileSync(path.join(REPO_ROOT, "resources", "ui", "js", "app.js"), "utf8"));
        const css = await fetch(`${baseUrl}/assets/ui/styles/tokens.css`);
        assert.equal(css.status, 200);
        assert.match(await css.text(), /\[data-theme="dark"\]/);
      }, path.join(skill, "scripts", "pm.mjs"));
    }
  });
});

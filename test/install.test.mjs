import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT, withTempDir, runCli, runCliJson } from "./helpers.mjs";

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

    const resourceNames = fs
      .readdirSync(path.join(REPO_ROOT, "resources"))
      .filter((n) => !n.startsWith(".") && !n.endsWith(".tmp") && fs.statSync(path.join(REPO_ROOT, "resources", n)).isFile());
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
    for (const rName of resourceNames) {
      const srcBuf = fs.readFileSync(path.join(REPO_ROOT, "resources", rName));
      const dstBuf = fs.readFileSync(path.join(tmp1, ".agents", "skills", "slim-pm", "resources", rName));
      assert.equal(Buffer.compare(srcBuf, dstBuf), 0, `Copied resource ${rName} must match source`);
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

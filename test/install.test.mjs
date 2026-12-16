import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { withTempDir, runCliJson } from "./helpers.mjs";

test("install writes thin SKILL.md and cursor rules across all targets with dry-run, idempotency, --force, auto detection, and global cursor warning", () => {
  withTempDir((root) => {
    const tmp1 = path.join(root, "w1");
    const tmp2 = path.join(root, "w2");
    const tmp3 = path.join(root, "w3");
    fs.mkdirSync(tmp1, { recursive: true });
    fs.mkdirSync(tmp2, { recursive: true });
    fs.mkdirSync(path.join(tmp3, ".claude"), { recursive: true });

    const expectedAll = 3;

    // Dry run writes nothing
    const dry = runCliJson(["install", "--target", "all", "--root", tmp1, "--dry-run", "--json"]);
    assert.equal(dry.dryRun, true);
    assert.deepEqual(dry.targets, ["agents", "claude", "cursor"]);
    assert.equal(dry.created.length, expectedAll);
    assert.deepEqual(dry.removed, []);
    assert.equal(fs.existsSync(path.join(tmp1, ".agents")), false);

    // Install all creates exactly 1 thin file per target
    const inst = runCliJson(["install", "--target", "all", "--root", tmp1, "--json"]);
    assert.equal(inst.created.length, expectedAll);
    assert.deepEqual(inst.created, dry.created);
    assert.deepEqual(inst.removed, []);
    assert.deepEqual(inst.warnings, []);
    for (const filePath of inst.created) {
      assert.equal(fs.existsSync(filePath), true);
    }

    for (const targetDir of [".agents", ".claude"]) {
      const skillDir = path.join(tmp1, targetDir, "skills", "slim-pm");
      assert.deepEqual(fs.readdirSync(skillDir), ["SKILL.md"]);
      assert.equal(fs.existsSync(path.join(skillDir, "scripts")), false);
      assert.equal(fs.existsSync(path.join(skillDir, "resources")), false);
      const skillText = fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8");
      assert.ok(skillText.includes("npx slim-pm"));
      assert.equal(skillText.includes("<skill-dir>"), false);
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
    assert.deepEqual(skip.removed, []);

    // Forced overwrite with --key=val syntax
    const forced = runCliJson(["install", "--target=all", `--root=${tmp1}`, "--force", "--json"]);
    assert.equal(forced.updated.length, expectedAll);
    assert.deepEqual(forced.removed, []);

    // Auto detection: empty non-TTY defaults to agents; .claude detected when present
    const autoEmpty = runCliJson(["install", "--target", "auto", "--root", tmp2, "--json"]);
    assert.deepEqual(autoEmpty.targets, ["agents"]);
    const autoClaude = runCliJson(["install", "--target", "auto", "--root", tmp3, "--json"]);
    assert.deepEqual(autoClaude.targets, ["claude"]);

    // Global cursor warns & skips without touching home dir
    const globalCursor = runCliJson(["install", "--target", "cursor", "--global", "--json"]);
    assert.deepEqual(globalCursor.targets, []);
    assert.equal(globalCursor.warnings.length, 1);
  });
});

test("install warns on legacy portable copies without --force, safely cleans them on --force, and never removes symlinks", () => {
  withTempDir((tmp) => {
    const skillDir = path.join(tmp, ".agents", "skills", "slim-pm");
    const legacySkill = path.join(skillDir, "SKILL.md");
    const legacyScripts = path.join(skillDir, "scripts");
    const legacyResources = path.join(skillDir, "resources");
    fs.mkdirSync(legacyScripts, { recursive: true });
    fs.mkdirSync(legacyResources, { recursive: true });
    fs.writeFileSync(legacySkill, "# Old Skill\nnode <skill-dir>/scripts/pm.mjs next\n", "utf8");
    fs.writeFileSync(path.join(legacyScripts, "pm.mjs"), "// legacy runtime\n", "utf8");
    fs.writeFileSync(path.join(legacyResources, "ui.html"), "<!doctype html>\n", "utf8");

    // Without --force: skips SKILL.md, keeps legacy dirs, emits warnings
    const nonForce = runCliJson(["install", "--target", "agents", "--root", tmp, "--json"]);
    assert.deepEqual(nonForce.skipped, [legacySkill]);
    assert.deepEqual(nonForce.removed, []);
    assert.equal(nonForce.warnings.length, 2);
    assert.ok(nonForce.warnings.some((w) => w.includes(legacyScripts)));
    assert.ok(nonForce.warnings.some((w) => w.includes(legacyResources)));
    assert.equal(fs.existsSync(legacyScripts), true);
    assert.equal(fs.existsSync(legacyResources), true);

    // With --force --dry-run: previews SKILL.md update + legacy dir removals without modifying disk
    const preview = runCliJson(["install", "--target", "agents", "--root", tmp, "--force", "--dry-run", "--json"]);
    assert.deepEqual(preview.updated, [legacySkill]);
    assert.deepEqual(preview.removed, [legacyScripts, legacyResources]);
    assert.equal(fs.existsSync(legacyScripts), true);
    assert.equal(fs.existsSync(legacyResources), true);
    assert.ok(fs.readFileSync(legacySkill, "utf8").includes("<skill-dir>"));

    // With --force: updates SKILL.md and removes legacy scripts/ and resources/
    const applied = runCliJson(["install", "--target", "agents", "--root", tmp, "--force", "--json"]);
    assert.deepEqual(applied.updated, preview.updated);
    assert.deepEqual(applied.removed, preview.removed);
    assert.equal(fs.existsSync(legacyScripts), false);
    assert.equal(fs.existsSync(legacyResources), false);
    assert.deepEqual(fs.readdirSync(skillDir), ["SKILL.md"]);
    const updatedSkill = fs.readFileSync(legacySkill, "utf8");
    assert.ok(updatedSkill.includes("npx slim-pm"));
    assert.equal(updatedSkill.includes("<skill-dir>"), false);

    // Symlink safety: a symlinked scripts/ dir is never deleted even with --force
    const outsideDir = path.join(tmp, "external-scripts");
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(path.join(outsideDir, "keep.txt"), "do not delete\n", "utf8");
    let symlinkCreated = false;
    try {
      fs.symlinkSync(outsideDir, legacyScripts, process.platform === "win32" ? "junction" : "dir");
      symlinkCreated = true;
    } catch (err) {
      if (process.platform !== "win32" || err.code !== "EPERM") throw err;
    }
    if (symlinkCreated) {
      const symRes = runCliJson(["install", "--target", "agents", "--root", tmp, "--force", "--json"]);
      assert.deepEqual(symRes.removed, []);
      assert.equal(symRes.warnings.length, 1);
      assert.match(symRes.warnings[0], /symbolic links/i);
      assert.equal(fs.existsSync(path.join(outsideDir, "keep.txt")), true);
    }
  });
});

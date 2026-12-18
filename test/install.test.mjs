import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT, withTempDir, runCli, runCliJson } from "./helpers.mjs";

function tryDirSymlink(target, linkPath) {
  try {
    fs.symlinkSync(target, linkPath, process.platform === "win32" ? "junction" : "dir");
    return true;
  } catch (err) {
    if (process.platform === "win32" && err.code === "EPERM") return false;
    throw err;
  }
}

function tryFileSymlink(target, linkPath) {
  try {
    fs.symlinkSync(target, linkPath, "file");
    return true;
  } catch (err) {
    if (process.platform === "win32" && err.code === "EPERM") return false;
    throw err;
  }
}

test("install writes thin SKILL.md and cursor rules across all targets with dry-run path preview, idempotency, --force, auto detection, and global cursor warning", () => {
  withTempDir((root) => {
    const tmp1 = path.join(root, "w1");
    const tmp2 = path.join(root, "w2");
    const tmp3 = path.join(root, "w3");
    fs.mkdirSync(tmp1, { recursive: true });
    fs.mkdirSync(tmp2, { recursive: true });
    fs.mkdirSync(path.join(tmp3, ".claude"), { recursive: true });

    const expectedAll = 3;

    // Human-readable dry-run lists exact planned paths without writing to disk
    const dryText = runCli(["install", "--target", "all", "--root", tmp1, "--dry-run"]);
    assert.match(dryText, /\+ create: .*SKILL\.md/);
    assert.match(dryText, /\+ create: .*slim-pm\.mdc/);
    assert.equal(fs.existsSync(path.join(tmp1, ".agents")), false);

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
      assert.ok(skillText.includes("./node_modules/.bin/slim-pm"));
      assert.ok(skillText.includes("slim-pm <cmd>"));
      assert.ok(skillText.includes("npx slim-pm"));
      assert.ok(skillText.includes("npm i -g slim-pm"));
      assert.ok(skillText.includes("npm i -D slim-pm"));
      assert.match(skillText, /Never hand-edit.*tasks\.json/i);
      assert.equal(skillText.includes("<skill-dir>"), false);
      assert.equal(skillText.includes("If installed via npm, you can also invoke"), false);
    }

    const mdc = fs.readFileSync(path.join(tmp1, ".cursor", "rules", "slim-pm.mdc"), "utf8");
    assert.ok(mdc.includes("alwaysApply: false"));
    assert.ok(mdc.includes("./node_modules/.bin/slim-pm"));
    assert.ok(mdc.includes("slim-pm <cmd>"));
    assert.ok(mdc.includes("npx slim-pm"));
    assert.ok(mdc.includes("npm i -g slim-pm"));
    assert.ok(mdc.includes("npm i -D slim-pm"));
    assert.match(mdc, /Never hand-edit.*tasks\.json/i);
    assert.equal(mdc.includes("<skill-dir>"), false);
    assert.equal(mdc.includes("If installed via npm, you can also invoke"), false);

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

test("install never deletes legacy directories, user files, or same-named regular files even with --force", () => {
  withTempDir((tmp) => {
    // Case A: legacy scripts/ & resources/ dirs containing user-added and modified files
    const w1 = path.join(tmp, "legacy-dirs");
    const skillDir = path.join(w1, ".agents", "skills", "slim-pm");
    const legacySkill = path.join(skillDir, "SKILL.md");
    const legacyScripts = path.join(skillDir, "scripts");
    const legacyResources = path.join(skillDir, "resources");
    fs.mkdirSync(legacyScripts, { recursive: true });
    fs.mkdirSync(legacyResources, { recursive: true });
    fs.writeFileSync(legacySkill, "# Old Skill\nnode <skill-dir>/scripts/pm.mjs next\n", "utf8");
    fs.writeFileSync(path.join(legacyScripts, "pm.mjs"), "// modified by user\n", "utf8");
    fs.writeFileSync(path.join(legacyScripts, "custom.js"), "// user helper\n", "utf8");
    fs.writeFileSync(path.join(legacyResources, "custom.css"), "/* user style */\n", "utf8");

    const nonForce = runCliJson(["install", "--target", "agents", "--root", w1, "--json"]);
    assert.deepEqual(nonForce.skipped, [legacySkill]);
    assert.deepEqual(nonForce.removed, []);
    assert.equal(nonForce.warnings.length, 2);
    assert.ok(nonForce.warnings.every((w) => w.includes("never auto-deletes")));

    // --force --dry-run touches nothing on disk
    const dryForce = runCliJson(["install", "--target", "agents", "--root", w1, "--force", "--dry-run", "--json"]);
    assert.deepEqual(dryForce.updated, [legacySkill]);
    assert.deepEqual(dryForce.removed, []);
    assert.ok(fs.readFileSync(legacySkill, "utf8").includes("<skill-dir>"));

    // --force updates SKILL.md only and preserves all legacy/user files intact
    const applied = runCliJson(["install", "--target", "agents", "--root", w1, "--force", "--json"]);
    assert.deepEqual(applied.updated, [legacySkill]);
    assert.deepEqual(applied.removed, []);
    assert.equal(applied.warnings.length, 2);
    assert.equal(fs.readFileSync(path.join(legacyScripts, "pm.mjs"), "utf8"), "// modified by user\n");
    assert.equal(fs.readFileSync(path.join(legacyScripts, "custom.js"), "utf8"), "// user helper\n");
    assert.equal(fs.readFileSync(path.join(legacyResources, "custom.css"), "utf8"), "/* user style */\n");
    assert.ok(fs.readFileSync(legacySkill, "utf8").includes("npx slim-pm"));

    // Case B: scripts and resources are regular files (not directories)
    const w2 = path.join(tmp, "regular-files");
    const skillDir2 = path.join(w2, ".agents", "skills", "slim-pm");
    fs.mkdirSync(skillDir2, { recursive: true });
    fs.writeFileSync(path.join(skillDir2, "scripts"), "regular file scripts\n", "utf8");
    fs.writeFileSync(path.join(skillDir2, "resources"), "regular file resources\n", "utf8");

    const fileRes = runCliJson(["install", "--target", "agents", "--root", w2, "--force", "--json"]);
    assert.equal(fileRes.created.length, 1);
    assert.deepEqual(fileRes.removed, []);
    assert.equal(fileRes.warnings.length, 2);
    assert.ok(fileRes.warnings.every((w) => w.includes("non-directory")));
    assert.equal(fs.readFileSync(path.join(skillDir2, "scripts"), "utf8"), "regular file scripts\n");
    assert.equal(fs.readFileSync(path.join(skillDir2, "resources"), "utf8"), "regular file resources\n");
  });
});

test("install blocks ancestor symlinks/junctions and unsafe target file types even with --force", () => {
  withTempDir((tmp) => {
    const outside = path.join(tmp, "outside");
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, "sentinel.txt"), "keep\n", "utf8");

    // Ancestor directory symlinks / Windows Junctions across agents, claude, skills, slim-pm, cursor
    const ancestorCases = [
      { name: "agents-root", target: "agents", parentRel: [], linkName: ".agents" },
      { name: "claude-root", target: "claude", parentRel: [], linkName: ".claude" },
      { name: "skills-dir", target: "agents", parentRel: [".agents"], linkName: "skills" },
      { name: "slim-pm-dir", target: "agents", parentRel: [".agents", "skills"], linkName: "slim-pm" },
      { name: "cursor-root", target: "cursor", parentRel: [], linkName: ".cursor" },
      { name: "cursor-rules", target: "cursor", parentRel: [".cursor"], linkName: "rules" }
    ];

    for (const c of ancestorCases) {
      const ws = path.join(tmp, c.name);
      const linkParent = path.join(ws, ...c.parentRel);
      fs.mkdirSync(linkParent, { recursive: true });
      const linked = tryDirSymlink(outside, path.join(linkParent, c.linkName));
      if (!linked) continue;

      const res = runCliJson(["install", "--target", c.target, "--root", ws, "--force", "--json"]);
      assert.deepEqual(res.created, [], c.name);
      assert.deepEqual(res.updated, [], c.name);
      assert.equal(res.skipped.length, 1, c.name);
      assert.ok(res.warnings.some((w) => /symbolic link or junction/i.test(w)), c.name);
      assert.equal(fs.existsSync(path.join(outside, "SKILL.md")), false, c.name);
      assert.equal(fs.existsSync(path.join(outside, "slim-pm.mdc")), false, c.name);
      assert.equal(fs.readFileSync(path.join(outside, "sentinel.txt"), "utf8"), "keep\n", c.name);
    }

    // Target file is a directory (must skip safely even with --force)
    const dirTargetWs = path.join(tmp, "dir-target");
    fs.mkdirSync(path.join(dirTargetWs, ".agents", "skills", "slim-pm", "SKILL.md"), { recursive: true });
    fs.mkdirSync(path.join(dirTargetWs, ".cursor", "rules", "slim-pm.mdc"), { recursive: true });
    const dirTargetRes = runCliJson(["install", "--target", "agents,cursor", "--root", dirTargetWs, "--force", "--json"]);
    assert.deepEqual(dirTargetRes.created, []);
    assert.deepEqual(dirTargetRes.updated, []);
    assert.equal(dirTargetRes.skipped.length, 2);
    assert.ok(dirTargetRes.warnings.every((w) => /not a regular file/i.test(w)));

    // Target file is a live symlink or broken symlink (when file symlinks are permitted)
    const symFileWs = path.join(tmp, "sym-file");
    const symSkillDir = path.join(symFileWs, ".agents", "skills", "slim-pm");
    fs.mkdirSync(symSkillDir, { recursive: true });
    const externalFile = path.join(outside, "external.md");
    fs.writeFileSync(externalFile, "external content\n", "utf8");
    const liveLink = path.join(symSkillDir, "SKILL.md");
    if (tryFileSymlink(externalFile, liveLink)) {
      const liveRes = runCliJson(["install", "--target", "agents", "--root", symFileWs, "--force", "--json"]);
      assert.deepEqual(liveRes.updated, []);
      assert.deepEqual(liveRes.skipped, [liveLink]);
      assert.ok(liveRes.warnings.some((w) => /symbolic link/i.test(w)));
      assert.equal(fs.readFileSync(externalFile, "utf8"), "external content\n");

      // Broken symlink
      fs.unlinkSync(externalFile);
      const brokenRes = runCliJson(["install", "--target", "agents", "--root", symFileWs, "--force", "--json"]);
      assert.deepEqual(brokenRes.updated, []);
      assert.deepEqual(brokenRes.skipped, [liveLink]);
      assert.ok(brokenRes.warnings.some((w) => /symbolic link/i.test(w)));
    }
  });
});

test("install protects active PACKAGE_ROOT when invoked from an old portable copy", () => {
  withTempDir((tmp) => {
    const portableDir = path.join(tmp, ".agents", "skills", "slim-pm");
    fs.mkdirSync(portableDir, { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, "package.json"), path.join(portableDir, "package.json"));
    fs.copyFileSync(path.join(REPO_ROOT, "SKILL.md"), path.join(portableDir, "SKILL.md"));
    fs.cpSync(path.join(REPO_ROOT, "scripts"), path.join(portableDir, "scripts"), { recursive: true });
    fs.cpSync(path.join(REPO_ROOT, "resources"), path.join(portableDir, "resources"), { recursive: true });

    const portablePm = path.join(portableDir, "scripts", "pm.mjs");
    const res = runCliJson(["install", "--target", "agents", "--root", tmp, "--force", "--json"], portablePm);
    assert.deepEqual(res.created, []);
    assert.deepEqual(res.updated, []);
    assert.deepEqual(res.removed, []);
    assert.deepEqual(res.skipped, [path.join(portableDir, "SKILL.md")]);
    assert.ok(res.warnings.some((w) => /overlaps active slim-pm runtime/i.test(w)));
    assert.equal(fs.existsSync(portablePm), true);
    assert.equal(fs.existsSync(path.join(portableDir, "resources", "ui.html")), true);
  });
});

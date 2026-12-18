import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PM_SCRIPT, PKG_VERSION, REPO_ROOT, withTempDir, runCli, runCliJson, runCliCapture, readTasks, writeTasks } from "./helpers.mjs";
import {
  parseSemver,
  compareSemver,
  injectSkillMetadataVersion,
  formatCursorRuleHeader,
  parseInstalledSkillMeta
} from "../scripts/lib/skill-meta.mjs";

function isolatedHomeEnv(homeDir) {
  return { ...process.env, HOME: homeDir, USERPROFILE: homeDir };
}

test("doctor reports a healthy project as JSON and does not modify files", () => {
  withTempDir((tmp) => {
    const workspace = path.join(tmp, "workspace");
    const fakeHome = path.join(tmp, "home");
    fs.mkdirSync(workspace, { recursive: true });
    fs.mkdirSync(fakeHome, { recursive: true });
    const env = isolatedHomeEnv(fakeHome);

    runCli(["init", "--root", workspace], PM_SCRIPT, { env });
    const projectDir = path.join(workspace, "docs", "project");
    const before = new Map(
      ["tasks.json", "roadmap.markmap.md", "overview.md", "decisions.md"].map((name) => [
        name,
        fs.readFileSync(path.join(projectDir, name), "utf8")
      ])
    );

    const result = runCliCapture(["doctor", "--json", "--root", workspace], PM_SCRIPT, { env });
    assert.equal(result.status, 0);
    const report = JSON.parse(result.stdout);
    assert.equal(report.ok, true);
    assert.deepEqual(report.runtime, { node: process.version, minNodeMajor: 18 });
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.warnings, []);
    assert.deepEqual(report.checks.map((check) => check.id), [
      "tasks-valid",
      "doc-line-caps",
      "doc-links",
      "decisions-format",
      "markmap-sync",
      "skill-version"
    ]);
    assert.ok(report.checks.slice(0, 5).every((check) => check.status === "pass"));
    assert.equal(report.checks.find((check) => check.id === "skill-version").status, "skipped");
    for (const [name, contents] of before) {
      assert.equal(fs.readFileSync(path.join(projectDir, name), "utf8"), contents);
    }
    assert.equal(JSON.parse(runCli(["doctor", "--json", "--root", workspace, "--dir", "docs/project"], PM_SCRIPT, { env })).ok, true);
    const textReport = runCli(["doctor", "--root", workspace], PM_SCRIPT, { env });
    assert.match(textReport, new RegExp(`\\[slim-pm\\] Runtime: Node\\.js ${process.version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\(requires >=18\\)`));
    assert.match(textReport, /✅ tasks-valid/);
  });
});

test("doctor exempts long reports from line caps and checks task links to them", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const dir = path.join(tmp, "docs", "project", "reports");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "review.md"), "evidence\n".repeat(800));
    const data = readTasks(tmp);
    data.tasks.find((task) => task.id === "P1.1").doc = "docs/project/reports/review.md";
    data.tasks.find((task) => task.id === "P1.2").doc = "docs/project/reports/missing.md";
    writeTasks(tmp, data);
    const { checks } = runCliJson(["doctor", "--json", "--root", tmp]);
    assert.equal(checks.find((check) => check.id === "doc-line-caps").status, "pass");
    const links = checks.find((check) => check.id === "doc-links");
    assert.equal(links.status, "warning");
    assert.deepEqual(links.broken.map((entry) => entry.doc), ["docs/project/reports/missing.md"]);
  });
});

test("doctor warns on doc guard issues and --strict makes warnings fail", () => {
  withTempDir((tmp) => {
    const workspace = path.join(tmp, "workspace");
    const fakeHome = path.join(tmp, "home");
    fs.mkdirSync(workspace, { recursive: true });
    fs.mkdirSync(fakeHome, { recursive: true });
    const env = isolatedHomeEnv(fakeHome);

    runCli(["init", "--root", workspace], PM_SCRIPT, { env });
    const projectDir = path.join(workspace, "docs", "project");
    const data = readTasks(workspace);
    data.tasks.find((task) => task.id === "P1.1").doc = "DEC-999";
    data.tasks.find((task) => task.id === "P1.2").doc = "../../outside.md";
    writeTasks(workspace, data);
    fs.writeFileSync(path.join(projectDir, "overview.md"), `${Array(81).fill("line").join("\n")}\n`, "utf8");
    fs.writeFileSync(path.join(projectDir, "notes", "long.md"), `${Array(51).fill("line").join("\n")}\n`, "utf8");
    fs.appendFileSync(
      path.join(projectDir, "decisions.md"),
      "\n### DEC-001 | 2026-12-02 | Duplicate\n- **Decision**: Duplicate ID.\n",
      "utf8"
    );
    fs.appendFileSync(path.join(projectDir, "roadmap.markmap.md"), "\n# stale\n", "utf8");

    const result = runCliCapture(["doctor", "--json", "--root", workspace], PM_SCRIPT, { env });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.ok, true);
    assert.deepEqual(report.warnings.map((check) => check.id), [
      "doc-line-caps",
      "doc-links",
      "decisions-format",
      "markmap-sync"
    ]);
    const lineCaps = report.checks.find((check) => check.id === "doc-line-caps");
    assert.deepEqual(lineCaps.overLimit, [
      { path: "docs/project/overview.md", lineCount: 81, cap: 80 },
      { path: "docs/project/notes/long.md", lineCount: 51, cap: 50 }
    ]);
    assert.doesNotMatch(lineCaps.message, /restore missing docs/i);
    assert.ok(report.checks.find((check) => check.id === "doc-links").broken.some((item) => item.reason.includes("escapes")));
    assert.deepEqual(report.checks.find((check) => check.id === "decisions-format").duplicates, ["DEC-001"]);

    const strict = runCliCapture(["doctor", "--json", "--strict", "--root", workspace], PM_SCRIPT, { env });
    assert.equal(strict.status, 1);
    const strictReport = JSON.parse(strict.stdout);
    assert.equal(strictReport.ok, false);
    assert.equal(strictReport.warnings.length, 4);
  });
});

test("doctor returns an error for invalid tasks and skips dependent checks", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    fs.writeFileSync(path.join(tmp, "docs", "project", "tasks.json"), "{\n", "utf8");

    const result = runCliCapture(["doctor", "--json", "--root", tmp]);
    assert.equal(result.status, 1);
    const report = JSON.parse(result.stdout);
    assert.equal(report.ok, false);
    assert.equal(report.errors[0].id, "tasks-valid");
    assert.equal(report.checks.find((check) => check.id === "doc-links").status, "skipped");
    assert.equal(report.checks.find((check) => check.id === "markmap-sync").status, "skipped");
  });
});

test("doctor rejects task doc links whose symlink target escapes the workspace", (t) => {
  withTempDir((tmp) => {
    const root = path.join(tmp, "workspace");
    runCli(["init", "--root", root]);
    const outsidePath = path.join(tmp, "outside.md");
    const linkPath = path.join(root, "docs", "project", "outside-link.md");
    fs.writeFileSync(outsidePath, "outside\n", "utf8");
    try {
      fs.symlinkSync(outsidePath, linkPath, "file");
    } catch (err) {
      t.skip(`File symlinks unavailable: ${err.message}`);
      return;
    }
    const data = readTasks(root);
    data.tasks.find((task) => task.id === "P1.1").doc = "docs/project/outside-link.md";
    writeTasks(root, data);

    const report = runCliJson(["doctor", "--json", "--root", root]);
    const docLinks = report.checks.find((check) => check.id === "doc-links");
    assert.equal(docLinks.status, "warning");
    assert.match(docLinks.broken[0].reason, /resolved file escapes/);
  });
});

test("doctor normalizes CRLF Markmap and supports a project dir outside the workspace root", () => {
  withTempDir((tmp) => {
    const root = path.join(tmp, "workspace");
    const projectDir = path.join(tmp, "external", "docs", "project");
    const fakeHome = path.join(tmp, "home");
    fs.mkdirSync(root, { recursive: true });
    fs.mkdirSync(fakeHome, { recursive: true });
    const env = isolatedHomeEnv(fakeHome);
    runCli(["init", "--root", root, "--dir", projectDir], PM_SCRIPT, { env });

    const markmapPath = path.join(projectDir, "roadmap.markmap.md");
    const markmap = fs.readFileSync(markmapPath, "utf8");
    fs.writeFileSync(markmapPath, markmap.replace(/\n/g, "\r\n"), "utf8");

    const report = runCliJson(["doctor", "--json", "--root", root, "--dir", projectDir], PM_SCRIPT, { env });
    assert.equal(report.ok, true);
    assert.deepEqual(report.warnings, []);
    assert.equal(report.checks.find((check) => check.id === "markmap-sync").status, "pass");

    fs.rmSync(path.join(projectDir, "decisions.md"));
    fs.rmSync(markmapPath);
    const missing = runCliJson(["doctor", "--json", "--root", root, "--dir", projectDir], PM_SCRIPT, { env });
    const decisionWarning = missing.checks.find((check) => check.id === "decisions-format").message;
    const markmapWarning = missing.checks.find((check) => check.id === "markmap-sync").message;
    assert.ok(decisionWarning.includes(path.relative(root, path.join(projectDir, "decisions.md")).replace(/\\/g, "/")));
    assert.ok(markmapWarning.includes(path.relative(root, markmapPath).replace(/\\/g, "/")));
    assert.doesNotMatch(decisionWarning, /\\/);
    assert.doesNotMatch(markmapWarning, /\\/);
  });
});

test("doctor keeps line cap symlinks inside the project directory", (t) => {
  withTempDir((tmp) => {
    const root = path.join(tmp, "workspace");
    runCli(["init", "--root", root]);
    const overviewPath = path.join(root, "docs", "project", "overview.md");
    const targetPath = path.join(root, "docs", "overview-outside-project.md");
    fs.writeFileSync(targetPath, "inside workspace, outside project\n", "utf8");
    fs.rmSync(overviewPath);
    try {
      fs.symlinkSync(targetPath, overviewPath, "file");
    } catch (err) {
      t.skip(`File symlinks unavailable: ${err.message}`);
      return;
    }

    const report = runCliJson(["doctor", "--json", "--root", root]);
    const lineCaps = report.checks.find((check) => check.id === "doc-line-caps");
    assert.equal(lineCaps.status, "warning");
    assert.equal(lineCaps.missing[0].message, "resolves outside the project directory");
  });
});

test("pm.mjs rejects Node.js < 18 before loading cli.mjs and allows >= 18", () => {
  withTempDir((tmp) => {
    const preloadPath = path.join(tmp, "mock-node-version.cjs");
    const standaloneEntry = path.join(tmp, "pm.mjs");
    fs.writeFileSync(
      preloadPath,
      'Object.defineProperty(process.versions, "node", { value: process.env.SLIM_PM_TEST_NODE_VERSION, configurable: true });\n',
      "utf8"
    );
    fs.copyFileSync(PM_SCRIPT, standaloneEntry);

    for (const [unsupported, expectedLabel] of [
      ["16.20.2", "v16.20.2"],
      ["17.9.0", "v17.9.0"],
      ["", "unknown"],
      ["18abc.0.0", "v18abc.0.0"]
    ]) {
      const res = spawnSync(process.execPath, ["-r", preloadPath, standaloneEntry, "--version"], {
        cwd: REPO_ROOT,
        encoding: "utf8",
        env: { ...process.env, SLIM_PM_TEST_NODE_VERSION: unsupported }
      });
      assert.equal(res.status, 1);
      assert.equal(res.stdout, "");
      assert.match(res.stderr, /\[slim-pm\] Error: Node\.js >= 18 is required/);
      assert.match(res.stderr, new RegExp(`current: ${expectedLabel.replace(/\./g, "\\.")}\\)`));
    }

    const okRes = spawnSync(process.execPath, ["-r", preloadPath, PM_SCRIPT, "--version"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      env: { ...process.env, SLIM_PM_TEST_NODE_VERSION: "18.0.0" }
    });
    assert.equal(okRes.status, 0, okRes.stderr);
    assert.equal(okRes.stdout.trim(), PKG_VERSION);
  });
});

test("skill-meta SemVer precedence and marker injection/parsing helpers", () => {
  // SemVer 2.0.0 precedence ordering
  const ordered = [
    "0.0.9",
    "0.1.0-alpha",
    "0.1.0-alpha.1",
    "0.1.0-alpha.beta",
    "0.1.0-beta",
    "0.1.0-beta.2",
    "0.1.0-beta.11",
    "0.1.0-rc.1",
    "0.1.0",
    "0.1.1",
    "0.1.10",
    "1.0.0"
  ];
  for (let i = 0; i < ordered.length; i++) {
    assert.equal(compareSemver(ordered[i], ordered[i]), 0);
    for (let j = i + 1; j < ordered.length; j++) {
      assert.equal(compareSemver(ordered[i], ordered[j]), -1, `${ordered[i]} < ${ordered[j]}`);
      assert.equal(compareSemver(ordered[j], ordered[i]), 1, `${ordered[j]} > ${ordered[i]}`);
    }
  }
  // Build metadata is ignored in precedence comparison
  assert.equal(compareSemver("1.0.0+build.1", "1.0.0+build.99"), 0);
  // Invalid / unknown versions cannot be compared
  assert.equal(parseSemver("unknown"), null);
  assert.equal(parseSemver("01.0.0"), null);
  assert.equal(compareSemver("unknown", "0.1.0"), null);

  // Inject into frontmatter without metadata, with existing metadata, and skip unknown
  const baseSkill =
    "---\nname: slim-pm\ndescription: test\n---\n\n# slim-pm: Lightweight PM & Doc Guard\n\n## 1. Read Less, Save Tokens\n\n## 2. Single-Source Routing & Line Caps\n";
  const injected = injectSkillMetadataVersion(baseSkill, "0.2.0");
  assert.match(injected, /metadata:\n  version: "0\.2\.0"/);
  const meta = parseInstalledSkillMeta(injected, "skill");
  assert.equal(meta.owned, true);
  assert.equal(meta.version, "0.2.0");

  // Same name + version field with custom body (even mentioning slim-pm next) must not be treated as official
  for (const customBody of ["# Team rules only\n", "# slim-pm team workflow\n\nRun slim-pm next before standup.\n"]) {
    const customSameName =
      `---\nname: slim-pm\ndescription: Team custom workflow\nmetadata:\n  version: "0.0.1"\n---\n\n${customBody}`;
    const customMeta = parseInstalledSkillMeta(customSameName, "skill");
    assert.equal(customMeta.owned, false);
    assert.equal(customMeta.ownershipReason, "insufficient-ownership-evidence");
    assert.equal(customMeta.version, "0.0.1");
  }

  const updated = injectSkillMetadataVersion(injected, "0.3.0-rc.1");
  assert.equal(parseInstalledSkillMeta(updated, "skill").version, "0.3.0-rc.1");

  const skippedUnknown = injectSkillMetadataVersion(baseSkill, "unknown");
  assert.equal(skippedUnknown, baseSkill);

  // Cursor header symmetry
  const cursorHeader = formatCursorRuleHeader("1.2.3");
  assert.equal(cursorHeader, "<!-- AUTO-GENERATED BY slim-pm install v1.2.3 FROM SKILL.md -->");
  const cursorMeta = parseInstalledSkillMeta(`---\ndescription: d\nalwaysApply: false\n---\n\n${cursorHeader}\n`, "cursor");
  assert.equal(cursorMeta.owned, true);
  assert.equal(cursorMeta.version, "1.2.3");
  assert.equal(formatCursorRuleHeader("unknown"), "<!-- AUTO-GENERATED BY slim-pm install FROM SKILL.md -->");
});

test("doctor skill-version checks installed, outdated, higher, legacy, global, and unrecognized files without modifying them", () => {
  withTempDir((tmp) => {
    const workspace = path.join(tmp, "workspace");
    const fakeHome = path.join(tmp, "home");
    fs.mkdirSync(workspace, { recursive: true });
    fs.mkdirSync(fakeHome, { recursive: true });
    const env = isolatedHomeEnv(fakeHome);

    runCli(["init", "--root", workspace], PM_SCRIPT, { env });

    // 1. Installed at current CLI version -> pass
    runCli(["install", "--target", "all", "--root", workspace], PM_SCRIPT, { env });
    let report = runCliJson(["doctor", "--json", "--root", workspace], PM_SCRIPT, { env });
    let check = report.checks.find((c) => c.id === "skill-version");
    assert.equal(check.status, "pass");
    assert.equal(check.installed.length, 3);

    // 2. Installed version higher than current CLI -> pass
    const agentsSkill = path.join(workspace, ".agents", "skills", "slim-pm", "SKILL.md");
    const claudeSkill = path.join(workspace, ".claude", "skills", "slim-pm", "SKILL.md");
    const cursorMdc = path.join(workspace, ".cursor", "rules", "slim-pm.mdc");
    fs.writeFileSync(
      agentsSkill,
      fs.readFileSync(agentsSkill, "utf8").replace(`version: "${PKG_VERSION}"`, 'version: "9.9.9"'),
      "utf8"
    );
    report = runCliJson(["doctor", "--json", "--root", workspace], PM_SCRIPT, { env });
    check = report.checks.find((c) => c.id === "skill-version");
    assert.equal(check.status, "pass");
    assert.equal(check.ahead.length, 1);

    // 3. Project agents (prerelease behind 0.1.0) & cursor (0.0.9) behind + global claude (0.0.8) behind -> warning with scoped commands
    const behindAgents = fs.readFileSync(agentsSkill, "utf8").replace('version: "9.9.9"', `version: "${PKG_VERSION}-rc.1"`);
    const behindCursor = fs.readFileSync(cursorMdc, "utf8").replace(`v${PKG_VERSION}`, "v0.0.9");
    fs.writeFileSync(agentsSkill, behindAgents, "utf8");
    fs.writeFileSync(cursorMdc, behindCursor, "utf8");

    const globalClaude = path.join(fakeHome, ".claude", "skills", "slim-pm", "SKILL.md");
    fs.mkdirSync(path.dirname(globalClaude), { recursive: true });
    const behindGlobal = fs.readFileSync(claudeSkill, "utf8").replace(`version: "${PKG_VERSION}"`, 'version: "0.0.8"');
    fs.writeFileSync(globalClaude, behindGlobal, "utf8");

    const warnRes = runCliCapture(["doctor", "--json", "--root", workspace], PM_SCRIPT, { cwd: workspace, env });
    assert.equal(warnRes.status, 0);
    report = JSON.parse(warnRes.stdout);
    check = report.checks.find((c) => c.id === "skill-version");
    assert.equal(check.status, "warning");
    assert.deepEqual(check.commands, [
      "slim-pm install --target agents,cursor --force",
      "slim-pm install --target claude --global --force"
    ]);
    assert.ok(
      check.message.includes(
        "Run:\n  slim-pm install --target agents,cursor --force\n  slim-pm install --target claude --global --force"
      )
    );
    assert.doesNotMatch(check.message, / ; /);
    // doctor must not auto-update user files
    assert.equal(fs.readFileSync(agentsSkill, "utf8"), behindAgents);
    assert.equal(fs.readFileSync(cursorMdc, "utf8"), behindCursor);
    assert.equal(fs.readFileSync(globalClaude, "utf8"), behindGlobal);

    // --strict fails on warning
    const strictRes = runCliCapture(["doctor", "--json", "--strict", "--root", workspace], PM_SCRIPT, { cwd: workspace, env });
    assert.equal(strictRes.status, 1);

    // 4. Legacy unversioned files with confirmed ownership -> warning
    fs.rmSync(globalClaude);
    fs.rmSync(claudeSkill);
    fs.writeFileSync(
      agentsSkill,
      "---\nname: slim-pm\ndescription: Zero-dependency AI project management skill.\n---\n\n# slim-pm: Lightweight PM & Doc Guard\n\n## 1. Read Less, Save Tokens\n\n## 2. Single-Source Routing & Line Caps\n",
      "utf8"
    );
    fs.writeFileSync(
      cursorMdc,
      "---\ndescription: slim-pm\nalwaysApply: false\n---\n\n<!-- AUTO-GENERATED BY slim-pm install FROM SKILL.md -->\n\n# slim-pm\n",
      "utf8"
    );
    report = runCliJson(["doctor", "--json", "--root", workspace], PM_SCRIPT, { cwd: workspace, env });
    check = report.checks.find((c) => c.id === "skill-version");
    assert.equal(check.status, "warning");
    assert.deepEqual(check.outdated.map((item) => item.reason), ["missing-version", "missing-version"]);
    assert.deepEqual(check.commands, ["slim-pm install --target agents,cursor --force"]);

    // 5. Unrecognized custom files (cannot confirm slim-pm ownership) -> skipped (no warning)
    fs.writeFileSync(agentsSkill, "---\nname: my-custom-skill\ndescription: unrelated\n---\n\n# Custom\n", "utf8");
    fs.writeFileSync(cursorMdc, "---\ndescription: custom rule\nalwaysApply: false\n---\n\n# Custom rule\n", "utf8");
    const customStrict = runCliCapture(["doctor", "--json", "--strict", "--root", workspace], PM_SCRIPT, { cwd: workspace, env });
    assert.equal(customStrict.status, 0, customStrict.stderr);
    report = JSON.parse(customStrict.stdout);
    check = report.checks.find((c) => c.id === "skill-version");
    assert.equal(check.status, "skipped");
    assert.equal(check.unrecognized.length, 2);
  });
});

test("doctor preserves --root in cross-project update command (with spaces/special chars) so running it updates B without touching A", () => {
  withTempDir((tmp) => {
    const projectA = path.join(tmp, "project-A");
    const projectB = path.join(tmp, "project B (v1) & notes");
    const fakeHome = path.join(tmp, "home");
    fs.mkdirSync(projectA, { recursive: true });
    fs.mkdirSync(projectB, { recursive: true });
    fs.mkdirSync(fakeHome, { recursive: true });
    const env = isolatedHomeEnv(fakeHome);

    // Project A has a custom Skill that must never be overwritten
    const skillA = path.join(projectA, ".agents", "skills", "slim-pm", "SKILL.md");
    const customContentA = "---\nname: team-a\n---\n\n# Project A custom rules\n";
    fs.mkdirSync(path.dirname(skillA), { recursive: true });
    fs.writeFileSync(skillA, customContentA, "utf8");

    // Project B has an outdated slim-pm Skill
    runCli(["init", "--root", projectB], PM_SCRIPT, { cwd: projectA, env });
    runCli(["install", "--target", "agents", "--root", projectB], PM_SCRIPT, { cwd: projectA, env });
    const skillB = path.join(projectB, ".agents", "skills", "slim-pm", "SKILL.md");
    fs.writeFileSync(
      skillB,
      fs.readFileSync(skillB, "utf8").replace(`version: "${PKG_VERSION}"`, 'version: "0.0.1"'),
      "utf8"
    );

    // Run doctor against B from cwd = A
    const before = runCliJson(["doctor", "--json", "--root", projectB], PM_SCRIPT, { cwd: projectA, env });
    const checkBefore = before.checks.find((c) => c.id === "skill-version");
    assert.equal(checkBefore.status, "warning");
    assert.equal(checkBefore.commands.length, 1);
    const recommended = checkBefore.commands[0];
    assert.match(recommended, /--root /);
    assert.ok(recommended.includes(projectB));

    // Execute the exact recommended command from project A (substituting the slim-pm binary)
    const runnable = recommended.replace(/^slim-pm\b/, `"${process.execPath}" "${PM_SCRIPT}"`);
    const execRes = spawnSync(runnable, { cwd: projectA, env, shell: true, encoding: "utf8" });
    assert.equal(execRes.status, 0, `stdout=${execRes.stdout}\nstderr=${execRes.stderr}`);

    // A remains untouched; B is updated and passes doctor
    assert.equal(fs.readFileSync(skillA, "utf8"), customContentA);
    assert.match(
      fs.readFileSync(skillB, "utf8"),
      new RegExp(`^metadata:\\n  version: "${PKG_VERSION.replace(/\./g, "\\.")}"$`, "m")
    );
    const after = runCliJson(["doctor", "--json", "--root", projectB], PM_SCRIPT, { cwd: projectA, env });
    assert.equal(after.checks.find((c) => c.id === "skill-version").status, "pass");
  });
});

test("doctor does not recommend --force for custom SKILL.md with name: slim-pm and metadata.version", () => {
  withTempDir((tmp) => {
    const workspace = path.join(tmp, "workspace");
    const fakeHome = path.join(tmp, "home");
    fs.mkdirSync(workspace, { recursive: true });
    fs.mkdirSync(fakeHome, { recursive: true });
    const env = isolatedHomeEnv(fakeHome);

    runCli(["init", "--root", workspace], PM_SCRIPT, { cwd: workspace, env });

    const agentsSkill = path.join(workspace, ".agents", "skills", "slim-pm", "SKILL.md");
    fs.mkdirSync(path.dirname(agentsSkill), { recursive: true });
    for (const customBody of ["# Team rules only\n", "# slim-pm team workflow\n\nRun slim-pm next before standup.\n"]) {
      fs.writeFileSync(
        agentsSkill,
        `---\nname: slim-pm\ndescription: Team custom workflow\nmetadata:\n  version: "0.0.1"\n---\n\n${customBody}`,
        "utf8"
      );

      // Alone: skipped with diagnostic info, no --force recommendation
      const solo = runCliCapture(["doctor", "--json", "--strict", "--root", workspace], PM_SCRIPT, { cwd: workspace, env });
      assert.equal(solo.status, 0, solo.stderr);
      const soloReport = JSON.parse(solo.stdout);
      const soloCheck = soloReport.checks.find((c) => c.id === "skill-version");
      assert.equal(soloCheck.status, "skipped");
      assert.equal(soloCheck.commands, undefined);
      assert.doesNotMatch(soloCheck.message, /--force/);
      assert.equal(soloCheck.unrecognized.length, 1);
      assert.equal(soloCheck.unrecognized[0].reason, "insufficient-ownership-evidence");
      assert.equal(soloCheck.unrecognized[0].version, "0.0.1");
    }

    // Mixed with an outdated official Cursor rule: only cursor is recommended for --force
    runCli(["install", "--target", "cursor", "--root", workspace], PM_SCRIPT, { cwd: workspace, env });
    const cursorMdc = path.join(workspace, ".cursor", "rules", "slim-pm.mdc");
    fs.writeFileSync(cursorMdc, fs.readFileSync(cursorMdc, "utf8").replace(`v${PKG_VERSION}`, "v0.0.1"), "utf8");

    const mixed = runCliJson(["doctor", "--json", "--root", workspace], PM_SCRIPT, { cwd: workspace, env });
    const mixedCheck = mixed.checks.find((c) => c.id === "skill-version");
    assert.equal(mixedCheck.status, "warning");
    assert.deepEqual(mixedCheck.commands, ["slim-pm install --target cursor --force"]);
    assert.equal(mixedCheck.unrecognized.length, 1);
    assert.equal(mixedCheck.unrecognized[0].target, "agents");
    assert.equal(mixedCheck.unrecognized[0].reason, "insufficient-ownership-evidence");
  });
});

test("doctor handles real PowerShell execution for safe paths and omits --root for unsafe Windows paths ($ and smart quotes)", { skip: process.platform !== "win32" }, () => {
  withTempDir((tmp) => {
    const projectA = path.join(tmp, "project-A");
    const projectSafeB = path.join(tmp, "project B (v1) & notes");
    const projectSibling = path.join(tmp, "project");
    const fakeHome = path.join(tmp, "home");
    for (const dir of [projectA, projectSafeB, projectSibling, fakeHome]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const env = isolatedHomeEnv(fakeHome);

    const skillA = path.join(projectA, ".agents", "skills", "slim-pm", "SKILL.md");
    const skillSibling = path.join(projectSibling, ".agents", "skills", "slim-pm", "SKILL.md");
    const customA = "---\nname: team-a\n---\n\n# Project A custom\n";
    const customSibling = "---\nname: team-sibling\n---\n\n# Sibling project custom\n";
    fs.mkdirSync(path.dirname(skillA), { recursive: true });
    fs.mkdirSync(path.dirname(skillSibling), { recursive: true });
    fs.writeFileSync(skillA, customA, "utf8");
    fs.writeFileSync(skillSibling, customSibling, "utf8");

    // 1. Safe special-char path executed in real Windows PowerShell
    runCli(["init", "--root", projectSafeB], PM_SCRIPT, { cwd: projectA, env });
    runCli(["install", "--target", "agents", "--root", projectSafeB], PM_SCRIPT, { cwd: projectA, env });
    const skillSafeB = path.join(projectSafeB, ".agents", "skills", "slim-pm", "SKILL.md");
    fs.writeFileSync(skillSafeB, fs.readFileSync(skillSafeB, "utf8").replace(`version: "${PKG_VERSION}"`, 'version: "0.0.1"'), "utf8");

    const safeReport = runCliJson(["doctor", "--json", "--root", projectSafeB], PM_SCRIPT, { cwd: projectA, env });
    const safeCheck = safeReport.checks.find((c) => c.id === "skill-version");
    assert.equal(safeCheck.status, "warning");
    assert.equal(safeCheck.commands.length, 1);

    const psSafeCmd = safeCheck.commands[0].replace(/^slim-pm\b/, `& '${process.execPath.replace(/'/g, "''")}' '${PM_SCRIPT.replace(/'/g, "''")}'`);
    const psSafeRes = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", psSafeCmd], {
      cwd: projectA,
      env,
      encoding: "utf8"
    });
    assert.equal(psSafeRes.status, 0, `stdout=${psSafeRes.stdout}\nstderr=${psSafeRes.stderr}`);
    assert.equal(fs.readFileSync(skillA, "utf8"), customA);
    assert.equal(
      runCliJson(["doctor", "--json", "--root", projectSafeB], PM_SCRIPT, { cwd: projectA, env })
        .checks.find((c) => c.id === "skill-version").status,
      "pass"
    );

    // 2. Paths outside Windows safe allowlist (e.g. $TeamSuffix or Unicode smart quotes) must NOT emit --root --force
    for (const unsafeDirName of ["project$TeamSuffix", "project\u201CQ\u201D"]) {
      const projectUnsafeB = path.join(tmp, unsafeDirName);
      fs.mkdirSync(projectUnsafeB, { recursive: true });
      runCli(["init", "--root", projectUnsafeB], PM_SCRIPT, { cwd: projectA, env });
      runCli(["install", "--target", "agents", "--root", projectUnsafeB], PM_SCRIPT, { cwd: projectA, env });
      const skillUnsafeB = path.join(projectUnsafeB, ".agents", "skills", "slim-pm", "SKILL.md");
      fs.writeFileSync(skillUnsafeB, fs.readFileSync(skillUnsafeB, "utf8").replace(`version: "${PKG_VERSION}"`, 'version: "0.0.1"'), "utf8");

      const unsafeReport = runCliJson(["doctor", "--json", "--root", projectUnsafeB], PM_SCRIPT, { cwd: projectA, env });
      const unsafeCheck = unsafeReport.checks.find((c) => c.id === "skill-version");
      assert.equal(unsafeCheck.status, "warning", unsafeDirName);
      assert.deepEqual(unsafeCheck.commands, [], unsafeDirName);
      assert.equal(unsafeCheck.manualProjectGuidance.reason, "unsafe-shell-root-path", unsafeDirName);
      assert.equal(unsafeCheck.manualProjectGuidance.commandInTargetDir, "slim-pm install --target agents --force", unsafeDirName);
      assert.doesNotMatch(unsafeCheck.message, /--root\s+"/, unsafeDirName);
      assert.equal(fs.readFileSync(skillSibling, "utf8"), customSibling, unsafeDirName);

      // Running the advised command inside target dir in real PowerShell updates only target dir
      const psInDirCmd = unsafeCheck.manualProjectGuidance.commandInTargetDir.replace(
        /^slim-pm\b/,
        `& '${process.execPath.replace(/'/g, "''")}' '${PM_SCRIPT.replace(/'/g, "''")}'`
      );
      const psInDirRes = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", psInDirCmd], {
        cwd: projectUnsafeB,
        env,
        encoding: "utf8"
      });
      assert.equal(psInDirRes.status, 0, `${unsafeDirName}: stdout=${psInDirRes.stdout}\nstderr=${psInDirRes.stderr}`);
      assert.equal(fs.readFileSync(skillA, "utf8"), customA, unsafeDirName);
      assert.equal(fs.readFileSync(skillSibling, "utf8"), customSibling, unsafeDirName);
      assert.equal(
        runCliJson(["doctor", "--json", "--root", projectUnsafeB], PM_SCRIPT, { cwd: projectA, env })
          .checks.find((c) => c.id === "skill-version").status,
        "pass",
        unsafeDirName
      );
    }
  });
});

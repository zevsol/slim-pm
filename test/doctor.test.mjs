import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PM_SCRIPT, PKG_VERSION, REPO_ROOT, withTempDir, runCli, runCliJson, runCliCapture, readTasks, writeTasks } from "./helpers.mjs";

test("doctor reports a healthy project as JSON and does not modify files", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const projectDir = path.join(tmp, "docs", "project");
    const before = new Map(
      ["tasks.json", "roadmap.markmap.md", "overview.md", "decisions.md"].map((name) => [
        name,
        fs.readFileSync(path.join(projectDir, name), "utf8")
      ])
    );

    const result = runCliCapture(["doctor", "--json", "--root", tmp]);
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
      "markmap-sync"
    ]);
    assert.ok(report.checks.every((check) => check.status === "pass"));
    for (const [name, contents] of before) {
      assert.equal(fs.readFileSync(path.join(projectDir, name), "utf8"), contents);
    }
    assert.equal(JSON.parse(runCli(["doctor", "--json", "--root", tmp, "--dir", "docs/project"])).ok, true);
    const textReport = runCli(["doctor", "--root", tmp]);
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
    runCli(["init", "--root", tmp]);
    const projectDir = path.join(tmp, "docs", "project");
    const data = readTasks(tmp);
    data.tasks.find((task) => task.id === "P1.1").doc = "DEC-999";
    data.tasks.find((task) => task.id === "P1.2").doc = "../../outside.md";
    writeTasks(tmp, data);
    fs.writeFileSync(path.join(projectDir, "overview.md"), `${Array(81).fill("line").join("\n")}\n`, "utf8");
    fs.writeFileSync(path.join(projectDir, "notes", "long.md"), `${Array(51).fill("line").join("\n")}\n`, "utf8");
    fs.appendFileSync(
      path.join(projectDir, "decisions.md"),
      "\n### DEC-001 | 2026-12-02 | Duplicate\n- **Decision**: Duplicate ID.\n",
      "utf8"
    );
    fs.appendFileSync(path.join(projectDir, "roadmap.markmap.md"), "\n# stale\n", "utf8");

    const result = runCliCapture(["doctor", "--json", "--root", tmp]);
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

    const strict = runCliCapture(["doctor", "--json", "--strict", "--root", tmp]);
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
    fs.mkdirSync(root, { recursive: true });
    runCli(["init", "--root", root, "--dir", projectDir]);

    const markmapPath = path.join(projectDir, "roadmap.markmap.md");
    const markmap = fs.readFileSync(markmapPath, "utf8");
    fs.writeFileSync(markmapPath, markmap.replace(/\n/g, "\r\n"), "utf8");

    const report = runCliJson(["doctor", "--json", "--root", root, "--dir", projectDir]);
    assert.equal(report.ok, true);
    assert.deepEqual(report.warnings, []);
    assert.equal(report.checks.find((check) => check.id === "markmap-sync").status, "pass");

    fs.rmSync(path.join(projectDir, "decisions.md"));
    fs.rmSync(markmapPath);
    const missing = runCliJson(["doctor", "--json", "--root", root, "--dir", projectDir]);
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

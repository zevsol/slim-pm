import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const PM_SCRIPT = path.join(REPO_ROOT, "scripts", "pm.mjs");
const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")).version;

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "slim-pm-test-"));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function withTempDirAsync(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "slim-pm-test-"));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function runCli(args, script = PM_SCRIPT, options = {}) {
  return execFileSync(process.execPath, [script, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    ...options
  });
}

function runCliJson(args, script = PM_SCRIPT, options = {}) {
  return JSON.parse(runCli(args, script, options));
}

function runCliExpectFail(args, script = PM_SCRIPT, options = {}) {
  let err = null;
  try {
    runCli(args, script, options);
  } catch (e) {
    err = e;
  }
  assert.ok(err, `Expected command to fail: ${args.join(" ")}`);
  assert.notEqual(err.status, 0);
  return String(err.stderr || err.message || "");
}

function runCliCapture(args, script = PM_SCRIPT, options = {}) {
  try {
    return { status: 0, stdout: runCli(args, script, options), stderr: "" };
  } catch (err) {
    return {
      status: err.status ?? 1,
      stdout: String(err.stdout || ""),
      stderr: String(err.stderr || "")
    };
  }
}

function readTasks(rootDir) {
  return JSON.parse(fs.readFileSync(path.join(rootDir, "docs", "project", "tasks.json"), "utf8"));
}

function writeTasks(rootDir, data) {
  fs.writeFileSync(path.join(rootDir, "docs", "project", "tasks.json"), JSON.stringify(data, null, 2) + "\n", "utf8");
}

test("assignee CRUD, filtering, legacy data, and unique updatedAt versions", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const before = readTasks(tmp).updatedAt;
    runCli(["set", "P1.1", "doing", "--assignee", "Codex", "--expected-updated-at", before, "--root", tmp]);
    const first = readTasks(tmp);
    assert.equal(first.tasks.find((task) => task.id === "P1.1").assignee, "Codex");
    assert.notEqual(first.updatedAt, before);
    assert.ok(Date.parse(first.updatedAt) > Date.parse(before));
    assert.equal(runCliJson(["next", "--json", "--root", tmp]).next.assignee, "Codex");
    assert.match(runCli(["list", "--assignee", "Codex", "--root", tmp]), /P1\.1.*assignee: Codex/);
    assert.doesNotMatch(runCli(["list", "--assignee", "Other", "--root", tmp]), /P1\.1/);
    const spaced = readTasks(tmp);
    spaced.tasks.find((task) => task.id === "P1.1").assignee = " Codex ";
    writeTasks(tmp, spaced);
    assert.match(runCli(["list", "--assignee", "Codex", "--root", tmp]), /P1\.1.*assignee: Codex/);
    assert.match(runCli(["list", "--search", "Codex", "--root", tmp]), /P1\.1.*assignee: Codex/);

    runCli(["edit", "P1.1", "--assignee", "Claude", "--root", tmp]);
    assert.equal(readTasks(tmp).tasks.find((task) => task.id === "P1.1").assignee, "Claude");
    runCli(["edit", "P1.1", "--assignee", "none", "--root", tmp]);
    assert.equal(Object.hasOwn(readTasks(tmp).tasks.find((task) => task.id === "P1.1"), "assignee"), false);
    runCli(["add", "P1", "Owned", "--assignee", "@zevsol", "--root", tmp]);
    assert.equal(readTasks(tmp).tasks.find((task) => task.id === "P1.3").assignee, "@zevsol");
    runCli(["split", "P1.3", "One", "Two", "--root", tmp]);
    assert.equal(Object.hasOwn(readTasks(tmp).tasks.find((task) => task.id === "P1.3"), "assignee"), false);
    assert.match(runCliExpectFail(["edit", "P1", "--assignee", "Codex", "--root", tmp]), /cannot have an assignee/);
    assert.match(runCliExpectFail(["set", "--root", tmp]), /--assignee <name\|none>.*--expected-updated-at <iso>/);
    assert.ok(runCliJson(["next", "--json", "--root", tmp]).ready.every((task) => task.assignee === undefined));
  });
});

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
    assert.match(runCli(["doctor", "--root", tmp]), /✅ tasks-valid/);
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

test("CLI stale expected-updated-at rejects every task mutation without changing files", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const stale = readTasks(tmp).updatedAt;
    runCli(["set", "P1.1", "doing", "--root", tmp]);
    const tasksPath = path.join(tmp, "docs", "project", "tasks.json");
    const mapPath = path.join(tmp, "docs", "project", "roadmap.markmap.md");
    const beforeTasks = fs.readFileSync(tasksPath, "utf8");
    const beforeMap = fs.readFileSync(mapPath, "utf8");
    for (const args of [
      ["set", "P1.1", "done"],
      ["add", "P1", "Stale"],
      ["edit", "P1.1", "--title", "Stale"],
      ["remove", "P1.1"],
      ["split", "P1.1", "One", "Two"]
    ]) {
      assert.match(runCliExpectFail([...args, "--expected-updated-at", stale, "--root", tmp]), /Tasks changed on disk/);
      assert.equal(fs.readFileSync(tasksPath, "utf8"), beforeTasks);
      assert.equal(fs.readFileSync(mapPath, "utf8"), beforeMap);
    }
  });
});

test("init creates project skeleton, replaces placeholders, and respects --force", () => {
  withTempDir((tmp) => {
    const out = runCli(["init", "--root", tmp, "--project", "Demo App"]);
    assert.match(out, /created: 3, kept: 0/);

    const overview = fs.readFileSync(path.join(tmp, "docs", "project", "overview.md"), "utf8");
    const decisions = fs.readFileSync(path.join(tmp, "docs", "project", "decisions.md"), "utf8");
    const tasks = readTasks(tmp);
    const markmap = fs.readFileSync(path.join(tmp, "docs", "project", "roadmap.markmap.md"), "utf8");

    assert.ok(overview.length > 0);
    assert.equal(decisions.includes("{{DATE}}"), false);
    assert.equal(tasks.project, "Demo App");
    assert.equal(tasks.tasks.length, 3);
    assert.ok(fs.existsSync(path.join(tmp, "docs", "project", "notes")));
    assert.ok(markmap.includes("# Demo App (`0/2`)"));

    // Idempotent without --force
    fs.appendFileSync(path.join(tmp, "docs", "project", "overview.md"), "\nCustom line\n", "utf8");
    const out2 = runCli(["init", "--root", tmp, "--project", "Other Name"]);
    assert.match(out2, /created: 0, kept: 3/);
    assert.ok(fs.readFileSync(path.join(tmp, "docs", "project", "overview.md"), "utf8").includes("Custom line"));

    // Overwrites with --force
    const out3 = runCli(["init", "--root", tmp, "--project", "Forced App", "--force"]);
    assert.match(out3, /created: 3, kept: 0/);
    assert.equal(readTasks(tmp).project, "Forced App");
  });
});

test("add auto-increments IDs, converts leaf parent, and supports metadata flags", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp, "--project", "Add Test"]);
    runCli(["add", "root", "Core Features", "--root", tmp, "--note", "Stage 2"]);
    runCli([
      "add",
      "P2",
      "Implement engine",
      "--root",
      tmp,
      "--priority",
      "P0",
      "--depends",
      "P1.1,P1.2",
      "--note",
      "Engine + test",
      "--fold"
    ]);
    // Adding child under leaf P1.2 converts P1.2 into a parent with status: null
    runCli(["add", "P1.2", "Sub check", "--root", tmp, "--priority", "P1"]);

    const tasks = readTasks(tmp).tasks;
    const p2 = tasks.find((t) => t.id === "P2");
    const p21 = tasks.find((t) => t.id === "P2.1");
    const p12 = tasks.find((t) => t.id === "P1.2");
    const p121 = tasks.find((t) => t.id === "P1.2.1");

    assert.ok(p2);
    assert.equal(p2.parent, null);
    assert.equal(p21.parent, "P2");
    assert.equal(p21.priority, "P0");
    assert.deepEqual(p21.dependsOn, ["P1.1", "P1.2"]);
    assert.equal(p21.fold, true);
    assert.equal(p12.status, null);
    assert.equal(p121.parent, "P1.2");
  });
});

test("set updates leaf tasks, rejects parent/invalid input, and auto-folds completed Markmap branches", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp, "--project", "Set Test"]);
    runCli(["set", "P1.1", "done", "--root", tmp, "--note", "Locked"]);
    runCli(["set", "P1.2", "done", "--root", tmp, "--priority", "none", "--depends", "none"]);

    const markmap = fs.readFileSync(path.join(tmp, "docs", "project", "roadmap.markmap.md"), "utf8");
    assert.ok(markmap.includes("## ✅ P1 Setup & Scope Alignment (`2/2`) <!-- markmap: fold -->"));

    const p12 = readTasks(tmp).tasks.find((t) => t.id === "P1.2");
    assert.equal(p12.priority, undefined);
    assert.equal(p12.dependsOn, undefined);

    // Parent update must fail
    const parentErr = runCliExpectFail(["set", "P1", "done", "--root", tmp]);
    assert.match(parentErr, /parent node/);

    // Invalid status must fail
    const statusErr = runCliExpectFail(["set", "P1.1", "invalid", "--root", tmp]);
    assert.match(statusErr, /Invalid status/);
  });
});

test("review is incomplete, excluded from next, and keeps dependent tasks locked until done", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp, "--project", "Review Status Test"]);
    runCli(["add", "P1", "Task under review", "--id", "P1.3", "--root", tmp, "--status", "review", "--priority", "P0"]);
    runCli(["add", "P1", "Wait for review", "--id", "P1.4", "--root", tmp, "--depends", "P1.3", "--priority", "P0"]);

    const task = readTasks(tmp).tasks.find((item) => item.id === "P1.3");
    assert.equal(task.status, "review");
    const nextBeforeReview = runCliJson(["next", "--root", tmp, "--json"]);
    assert.equal(nextBeforeReview.progress, "0/4");
    assert.equal(nextBeforeReview.ready.some((item) => item.id === "P1.3"), false);
    assert.equal(nextBeforeReview.ready.some((item) => item.id === "P1.4"), false);
    assert.match(runCli(["list", "review", "--root", tmp]), /Task under review/);

    const markmap = fs.readFileSync(path.join(tmp, "docs", "project", "roadmap.markmap.md"), "utf8");
    assert.match(markmap, /🔍 \*\*P1\.3\*\*/);

    runCli(["set", "P1.3", "done", "--root", tmp]);
    const nextAfterApproval = runCliJson(["next", "--root", tmp, "--json"]);
    assert.equal(nextAfterApproval.ready.some((item) => item.id === "P1.4"), true);
  });
});

test("split converts leaf into numbered subtasks and rejects < 2 titles", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp, "--project", "Split Test"]);
    runCli(["split", "P1.2", "Write test", "Run CI", "--root", tmp]);

    const tasks = readTasks(tmp).tasks;
    const p12 = tasks.find((t) => t.id === "P1.2");
    const c1 = tasks.find((t) => t.id === "P1.2.1");
    const c2 = tasks.find((t) => t.id === "P1.2.2");
    assert.equal(p12.status, null);
    assert.equal(c1.title, "Write test");
    assert.equal(c2.title, "Run CI");

    const err = runCliExpectFail(["split", "P1.1", "Only one", "--root", tmp]);
    assert.match(err, /Usage: pm\.mjs split|at least 2/);
  });
});

test("next --json enforces doing > P0 > P1 > P2 ordering, dependency unlocking, and dropped exclusion", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp, "--project", "Next Test"]);
    runCli(["add", "P1", "Polish copy", "--root", tmp, "--priority", "P2"]);
    runCli(["add", "P1", "Doing medium", "--root", tmp, "--status", "doing", "--priority", "P1"]);
    runCli(["add", "P1", "Dropped task", "--root", tmp, "--status", "dropped", "--priority", "P0"]);
    runCli(["add", "P1", "Blocked task", "--root", tmp, "--status", "blocked", "--priority", "P0"]);

    const res1 = runCliJson(["next", "--root", tmp, "--json"]);
    // P1.2 depends on P1.1 so it is blocked; P1.4 is doing so it comes first; P1.1 is P0 todo; P1.3 is P2 todo.
    // Dropped P1.5 is excluded from totalCount (5 total instead of 6).
    assert.equal(res1.progress, "0/5");
    assert.deepEqual(
      res1.ready.map((t) => t.id),
      ["P1.4", "P1.1", "P1.3"]
    );
    assert.equal(res1.next.id, "P1.4");

    // Completing P1.1 unblocks P1.2 (P1) ahead of P1.3 (P2)
    runCli(["set", "P1.1", "done", "--root", tmp]);
    const res2 = runCliJson(["next", "--root", tmp, "--json"]);
    assert.deepEqual(
      res2.ready.map((t) => t.id),
      ["P1.4", "P1.2", "P1.3"]
    );
  });
});

test("validation rejects self-dependency, 2-node/3-node dep cycles, ancestor dependency, missing deps, and parent cycles", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp, "--project", "Cycle Test"]);
    runCli(["add", "P1", "Task C", "--root", tmp]);

    // 1. Self dependency via add
    const selfErr = runCliExpectFail(["add", "P1", "Self", "--id", "P1.4", "--depends", "P1.4", "--root", tmp]);
    assert.match(selfErr, /cannot depend on itself/);

    // 2. Ancestor dependency
    const ancErr = runCliExpectFail(["set", "P1.1", "todo", "--depends", "P1", "--root", tmp]);
    assert.match(ancErr, /cannot depend on its ancestor/);

    // 3. 2-node dependency cycle (P1.1 -> P1.2 -> P1.1)
    const twoCycleErr = runCliExpectFail(["set", "P1.1", "todo", "--depends", "P1.2", "--root", tmp]);
    assert.match(twoCycleErr, /Dependency cycle detected/);

    // 4. 3-node transitive dependency cycle (P1.3 -> P1.2 -> P1.1 -> P1.3)
    runCli(["set", "P1.3", "todo", "--depends", "P1.2", "--root", tmp]);
    const threeCycleErr = runCliExpectFail(["set", "P1.1", "todo", "--depends", "P1.3", "--root", tmp]);
    assert.match(threeCycleErr, /Dependency cycle detected/);

    // 5. Missing dependency
    const missErr = runCliExpectFail(["set", "P1.1", "todo", "--depends", "P9.9", "--root", tmp]);
    assert.match(missErr, /depends on missing task/);

    // 6. Corrupted parent cycle in tasks.json
    const data = readTasks(tmp);
    data.tasks[0].parent = "P1.1";
    writeTasks(tmp, data);
    const parentCycleErr = runCliExpectFail(["build", "--root", tmp]);
    assert.match(parentCycleErr, /Cycle detected involving task id/);
  });
});

test("CLI hygiene supports --version, -v, --help, -h, and fails cleanly on unknown command", () => {
  assert.equal(runCli(["--version"]).trim(), PKG_VERSION);
  assert.equal(runCli(["-v"]).trim(), PKG_VERSION);
  assert.match(runCli(["--help"]), /doctor \[--json\] \[--strict\]/);
  assert.match(runCli(["-h"]), /install \[--target/);
  assert.match(runCli(["install", "--help"]), /--dry-run/);
  assert.match(runCli(["--help"]), /import <file\|-> --parent <parentId\|root>/);
  assert.match(runCli(["--help"]), /import .*--expected-updated-at <iso>/);
  assert.match(fs.readFileSync(path.join(REPO_ROOT, "SKILL.md"), "utf8"), /`import <file\|-> --parent <parentId\|root>/);
  assert.match(fs.readFileSync(path.join(REPO_ROOT, "SKILL.md"), "utf8"), /`import .*--expected-updated-at <iso>/);

  const unknownErr = runCliExpectFail(["nonexistent"]);
  assert.match(unknownErr, /Unknown command/);
});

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
    const expectedAll = (2 + resourceNames.length) * 2 + 1;

    // Dry run writes nothing
    const dry = runCliJson(["install", "--target", "all", "--root", tmp1, "--dry-run", "--json"]);
    assert.equal(dry.dryRun, true);
    assert.deepEqual(dry.targets, ["agents", "claude", "cursor"]);
    assert.equal(dry.created.length, expectedAll);
    assert.equal(fs.existsSync(path.join(tmp1, ".agents")), false);

    // Install all
    const inst = runCliJson(["install", "--target", "all", "--root", tmp1, "--json"]);
    assert.equal(inst.created.length, expectedAll);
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

    // Copied standalone skill script executes init & next --json independently
    const copiedPm = path.join(tmp1, ".agents", "skills", "slim-pm", "scripts", "pm.mjs");
    runCli(["init", "--root", tmp4, "--project", "Portable Smoke"], copiedPm);
    const nxt = runCliJson(["next", "--root", tmp4, "--json"], copiedPm);
    assert.equal(nxt.next.id, "P1.1");
  });
});

test("ui server exposes HTML console and CRUD JSON APIs", async () => {
  await withTempDirAsync(async (tmp) => {
    runCli(["init", "--root", tmp, "--project", "UI Test"]);

    const child = spawn(process.execPath, [PM_SCRIPT, "ui", "--root", tmp, "--port", "0"], {
      cwd: REPO_ROOT,
      stdio: ["ignore", "pipe", "pipe"]
    });

    try {
      const baseUrl = await new Promise((resolve, reject) => {
        let out = "";
        let errOut = "";
        const timer = setTimeout(() => {
          reject(new Error(`Timed out waiting for ui server. stdout=${out} stderr=${errOut}`));
        }, 5000);

        child.stdout.on("data", (chunk) => {
          out += chunk.toString("utf8");
          const m = /http:\/\/127\.0\.0\.1:(\d+)/.exec(out);
          if (m) {
            clearTimeout(timer);
            resolve(`http://127.0.0.1:${m[1]}`);
          }
        });
        child.stderr.on("data", (chunk) => {
          errOut += chunk.toString("utf8");
        });
        child.on("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`ui server exited early (${code}). stderr=${errOut}`));
        });
      });

      const htmlRes = await fetch(`${baseUrl}/`);
      assert.equal(htmlRes.status, 200);
      const htmlText = await htmlRes.text();
      assert.ok(htmlText.includes("<title>slim-pm"));
      const csrfMatch = /data-csrf="([a-f0-9]+)"/i.exec(htmlText);
      assert.ok(csrfMatch, "Expected injected CSRF token in UI HTML");
      const csrfToken = csrfMatch[1];

      const tasksRes = await fetch(`${baseUrl}/api/tasks`);
      assert.equal(tasksRes.status, 200);
      const tasksJson = await tasksRes.json();
      assert.equal(tasksJson.project, "UI Test");
      assert.equal(tasksJson.projectTotal, 2);

      const post = async (endpoint, payload) => {
        const res = await fetch(`${baseUrl}${endpoint}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Slim-PM-Token": csrfToken },
          body: JSON.stringify(payload)
        });
        return { status: res.status, body: await res.json() };
      };

      const addRes = await post("/api/add", { parent: "P1", title: "UI Task", priority: "P0" });
      assert.equal(addRes.status, 200);
      assert.equal(addRes.body.projectTotal, 3);

      const reviewRes = await post("/api/set", { id: "P1.3", status: "review" });
      assert.equal(reviewRes.status, 200);
      assert.equal(reviewRes.body.counts.review, 1);
      assert.equal(reviewRes.body.projectDone, 0);

      const setRes = await post("/api/set", { id: "P1.3", status: "done", note: "Done via UI" });
      assert.equal(setRes.status, 200);
      assert.equal(setRes.body.projectDone, 1);

      const noteRes = await post("/api/note", { id: "P1.1", note: "Updated note" });
      assert.equal(noteRes.status, 200);
      assert.equal(noteRes.body.roots[0].children[0].note, "Updated note");

      const splitRes = await post("/api/split", { id: "P1.2", titles: ["Sub A", "Sub B"] });
      assert.equal(splitRes.status, 200);
      assert.equal(splitRes.body.projectTotal, 4);

      const buildRes = await post("/api/build", {});
      assert.equal(buildRes.status, 200);

      const badRes = await post("/api/set", { id: "P99", status: "done" });
      assert.equal(badRes.status, 400);

      const notFoundRes = await fetch(`${baseUrl}/api/unknown`);
      assert.equal(notFoundRes.status, 404);
    } finally {
      child.kill();
    }
  });
});

test("legacy tasks.json without tags/doc loads, runs next --json, and builds Markmap cleanly", () => {
  withTempDir((tmp) => {
    const projectDir = path.join(tmp, "docs", "project");
    fs.mkdirSync(projectDir, { recursive: true });
    writeTasks(tmp, {
      version: 1,
      project: "Legacy Repo",
      updatedAt: "2026-01-01T00:00:00+08:00",
      tasks: [
        { id: "P1", parent: null, title: "Legacy Stage", status: null, note: "Old format" },
        { id: "P1.1", parent: "P1", title: "Legacy Task", status: "todo", priority: "P0", note: "No tags/doc" }
      ]
    });

    const buildOut = runCli(["build", "--root", tmp]);
    assert.match(buildOut, /0\/1 done/);
    const nxt = runCliJson(["next", "--root", tmp, "--json"]);
    assert.equal(nxt.next.id, "P1.1");
    assert.equal(nxt.next.tags, undefined);
    assert.equal(nxt.next.doc, undefined);
    const markmap = fs.readFileSync(path.join(projectDir, "roadmap.markmap.md"), "utf8");
    assert.ok(markmap.includes("# Legacy Repo (`0/1`)"));
  });
});

test("add --tags/--doc, edit, next --json, and Markmap lightweight tags/doc rendering", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp, "--project", "Tag Doc Test"]);
    runCli([
      "add",
      "P1",
      "Scene rendering",
      "--root",
      tmp,
      "--priority",
      "P0",
      "--tags",
      "scene,ui,Scene",
      "--doc",
      "docs/design/scene.md",
      "--note",
      "Check FPS"
    ]);

    const nxt = runCliJson(["next", "--root", tmp, "--json"]);
    const p13 = nxt.ready.find((t) => t.id === "P1.3");
    assert.deepEqual(p13.tags, ["scene", "ui"]);
    assert.equal(p13.doc, "docs/design/scene.md");

    let markmap = fs.readFileSync(path.join(tmp, "docs", "project", "roadmap.markmap.md"), "utf8");
    assert.ok(markmap.includes("`#scene` `#ui`"));
    assert.ok(markmap.includes("Doc: `docs/design/scene.md`"));

    // Edit title, fold, and clear tags/doc with "none"
    runCli(["edit", "P1", "--root", tmp, "--title", "Updated Stage", "--tags", "core", "--fold"]);
    runCli(["edit", "P1.3", "--root", tmp, "--tags", "none", "--doc", "none", "--priority", "P1"]);
    runCli(["edit", "P1", "--root", tmp, "--unfold"]);

    const tasks = readTasks(tmp).tasks;
    const p1 = tasks.find((t) => t.id === "P1");
    const edited = tasks.find((t) => t.id === "P1.3");
    assert.equal(p1.title, "Updated Stage");
    assert.deepEqual(p1.tags, ["core"]);
    assert.equal(p1.fold, undefined);
    assert.equal(edited.tags, undefined);
    assert.equal(edited.doc, undefined);
    assert.equal(edited.priority, "P1");

    markmap = fs.readFileSync(path.join(tmp, "docs", "project", "roadmap.markmap.md"), "utf8");
    assert.equal(markmap.includes("Doc: `docs/design/scene.md`"), false);
  });
});

test("remove guards against subtrees/dependents and --force cleans subtree, dependsOn, and emptied parent", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp, "--project", "Remove Test"]);
    runCli(["add", "root", "Stage 2", "--root", tmp]);
    runCli(["add", "P2", "Sub A", "--root", tmp]);
    runCli(["add", "P2", "Sub B", "--root", tmp, "--depends", "P2.1"]);

    // Parent delete without --force fails
    const parentErr = runCliExpectFail(["remove", "P2", "--root", tmp]);
    assert.match(parentErr, /descendant\(s\)/);

    // Referenced dependency delete without --force fails
    const depErr = runCliExpectFail(["remove", "P2.1", "--root", tmp]);
    assert.match(depErr, /referenced in dependsOn by: P2\.2/);

    // Force delete P2.1 strips P2.2.dependsOn
    runCli(["remove", "P2.1", "--force", "--root", tmp]);
    let tasks = readTasks(tmp).tasks;
    const p22 = tasks.find((t) => t.id === "P2.2");
    assert.equal(p22.dependsOn, undefined);

    // Deleting last child P2.2 restores P2 back to leaf todo
    runCli(["remove", "P2.2", "--root", tmp]);
    tasks = readTasks(tmp).tasks;
    const p2 = tasks.find((t) => t.id === "P2");
    assert.equal(p2.status, "todo");

    // Force delete parent subtree
    runCli(["add", "P2", "Child 1", "--root", tmp]);
    runCli(["remove", "P2", "--force", "--root", tmp]);
    assert.equal(readTasks(tmp).tasks.some((t) => t.id.startsWith("P2")), false);
  });
});

test("list supports combinable --tag and --search filters while keeping ancestor context", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp, "--project", "Filter Test"]);
    runCli(["add", "root", "Frontend", "--root", tmp]);
    runCli(["add", "P2", "Build avatar card", "--root", tmp, "--priority", "P0", "--tags", "avatar,ui", "--doc", "docs/avatar.md"]);
    runCli(["add", "P2", "Setup audio", "--root", tmp, "--priority", "P2", "--tags", "audio"]);

    const tagOut = runCli(["list", "--tag", "avatar", "--root", tmp]);
    assert.match(tagOut, /P2 Frontend/);
    assert.match(tagOut, /P2\.1 \[P0\] Build avatar card \[#avatar,#ui\]/);
    assert.doesNotMatch(tagOut, /Setup audio/);

    const searchOut = runCli(["list", "todo", "--priority", "P0", "--search", "avatar.md", "--root", tmp]);
    assert.match(searchOut, /P2\.1/);
    assert.doesNotMatch(searchOut, /P1\.1/);
  });
});

test("ui HTML avoids native alert/confirm and new /api/edit & /api/remove endpoints work cleanly", async () => {
  await withTempDirAsync(async (tmp) => {
    runCli(["init", "--root", tmp, "--project", "UI v2 Test"]);

    const child = spawn(process.execPath, [PM_SCRIPT, "ui", "--root", tmp, "--port", "0"], {
      cwd: REPO_ROOT,
      stdio: ["ignore", "pipe", "pipe"]
    });

    try {
      const baseUrl = await new Promise((resolve, reject) => {
        let out = "";
        let errOut = "";
        const timer = setTimeout(() => {
          reject(new Error(`Timed out waiting for ui v2 server. stdout=${out} stderr=${errOut}`));
        }, 5000);

        child.stdout.on("data", (chunk) => {
          out += chunk.toString("utf8");
          const m = /http:\/\/127\.0\.0\.1:(\d+)/.exec(out);
          if (m) {
            clearTimeout(timer);
            resolve(`http://127.0.0.1:${m[1]}`);
          }
        });
        child.stderr.on("data", (chunk) => {
          errOut += chunk.toString("utf8");
        });
        child.on("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`ui server exited early (${code}). stderr=${errOut}`));
        });
      });

      const html = await (await fetch(`${baseUrl}/`)).text();
      const csrfMatch = /data-csrf="([a-f0-9]+)"/i.exec(html);
      assert.ok(csrfMatch, "Expected injected CSRF token in UI HTML");
      const csrfToken = csrfMatch[1];
      assert.equal(/\balert\s*\(/.test(html), false, "UI HTML must not use native alert()");
      assert.equal(/\bconfirm\s*\(/.test(html), false, "UI HTML must not use native confirm()");
      assert.equal(html.includes("cdn.tailwindcss.com"), false, "UI HTML must not load Tailwind CDN");
      assert.equal(html.includes("fonts.googleapis.com"), false, "UI HTML must not load Google Fonts");
      assert.equal(html.includes("lh3.googleusercontent.com"), false, "UI HTML must not load external Google image URLs");
      assert.equal(/https?:\/\//i.test(html), false, "UI HTML must be 100% offline with zero external HTTP URLs");
      const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
      assert.ok(scriptMatch, "Expected inline <script> in UI HTML");
      assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "UI inline script must parse cleanly");
      assert.ok(html.includes("Stage"));
      assert.ok(html.includes("Decisions"));

      const logoRes = await fetch(`${baseUrl}/assets/logo`);
      assert.equal(logoRes.status, 200);
      assert.match(logoRes.headers.get("content-type") || "", /^image\//);
      assert.ok((await logoRes.arrayBuffer()).byteLength > 50);

      const docsRes = await fetch(`${baseUrl}/api/docs`);
      assert.equal(docsRes.status, 200);
      const docsJson = await docsRes.json();
      assert.ok(docsJson.files.some((f) => f.name === "overview.md"));
      assert.ok(docsJson.files.some((f) => f.name === "decisions.md"));
      assert.ok(docsJson.decisions.some((d) => d.id === "DEC-001"));

      const docRes = await fetch(`${baseUrl}/api/doc?file=overview.md`);
      assert.equal(docRes.status, 200);
      const docJson = await docRes.json();
      assert.ok(docJson.content.includes("Project Overview"));

      const traversalRes = await fetch(`${baseUrl}/api/doc?file=../../package.json`);
      assert.equal(traversalRes.status, 400);

      const post = async (endpoint, payload) => {
        const res = await fetch(`${baseUrl}${endpoint}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Slim-PM-Token": csrfToken },
          body: JSON.stringify(payload)
        });
        return { status: res.status, body: await res.json() };
      };

      const addRes = await post("/api/add", {
        parent: "P1",
        title: "UI Tag Task",
        priority: "P0",
        tags: ["ui", "drawer"],
        doc: "docs/ui.md"
      });
      assert.equal(addRes.status, 200);
      assert.deepEqual(addRes.body.allTags, ["drawer", "ui"]);
      assert.equal(addRes.body.counts.todo, 3);

      const editRes = await post("/api/edit", {
        id: "P1.3",
        title: "UI Drawer Edited",
        status: "doing",
        tags: ["ui"],
        doc: "DEC-004",
        note: "Line 1\nLine 2"
      });
      assert.equal(editRes.status, 200);
      assert.equal(editRes.body.counts.doing, 1);
      const editedNode = editRes.body.roots[0].children.find((c) => c.id === "P1.3");
      assert.equal(editedNode.title, "UI Drawer Edited");
      assert.equal(editedNode.doc, "DEC-004");
      assert.deepEqual(editedNode.tags, ["ui"]);

      // Removing parent without force returns 400
      const rmFail = await post("/api/remove", { id: "P1", force: false });
      assert.equal(rmFail.status, 400);

      // Removing leaf P1.3 succeeds
      const rmOk = await post("/api/remove", { id: "P1.3", force: true });
      assert.equal(rmOk.status, 200);
      assert.equal(rmOk.body.projectTotal, 2);
    } finally {
      child.kill();
    }
  });
});

test("ui exits cleanly with helpful message when an explicit --port is already in use", async () => {
  await withTempDirAsync(async (tmp) => {
    runCli(["init", "--root", tmp, "--project", "Port Busy Test"]);
    const blocker = net.createServer();
    await new Promise((resolve) => blocker.listen(0, "127.0.0.1", resolve));
    try {
      const busyPort = blocker.address().port;
      const errMsg = runCliExpectFail(["ui", "--root", tmp, "--port", String(busyPort)]);
      assert.match(errMsg, new RegExp(`Port ${busyPort} is already in use`));
      assert.equal(errMsg.includes("Unhandled 'error' event"), false);
    } finally {
      await new Promise((resolve) => blocker.close(resolve));
    }
  });
});

async function withUiServer(tmp, fn) {
  const child = spawn(process.execPath, [PM_SCRIPT, "ui", "--root", tmp, "--port", "0"], {
    cwd: REPO_ROOT,
    stdio: ["ignore", "pipe", "pipe"]
  });
  try {
    const baseUrl = await new Promise((resolve, reject) => {
      let out = "";
      let errOut = "";
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for ui server. stdout=${out} stderr=${errOut}`));
      }, 5000);
      child.stdout.on("data", (chunk) => {
        out += chunk.toString("utf8");
        const m = /http:\/\/127\.0\.0\.1:(\d+)/.exec(out);
        if (m) {
          clearTimeout(timer);
          resolve(`http://127.0.0.1:${m[1]}`);
        }
      });
      child.stderr.on("data", (chunk) => {
        errOut += chunk.toString("utf8");
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`ui server exited early (${code}). stderr=${errOut}`));
      });
    });
    return await fn(baseUrl);
  } finally {
    child.kill();
  }
}

test("task APIs return 409 and current version for stale writes without disk changes", async () => {
  await withTempDirAsync(async (tmp) => {
    runCli(["init", "--root", tmp]);
    await withUiServer(tmp, async (baseUrl) => {
      const html = await (await fetch(`${baseUrl}/`)).text();
      const token = /data-csrf="([a-f0-9]+)"/i.exec(html)?.[1];
      assert.ok(token);
      const post = async (endpoint, body) => {
        const res = await fetch(`${baseUrl}${endpoint}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Slim-PM-Token": token },
          body: JSON.stringify(body)
        });
        return { status: res.status, body: await res.json() };
      };
      const oldVersion = readTasks(tmp).updatedAt;
      const success = await post("/api/set", { id: "P1.1", status: "doing", assignee: "Codex", expectedUpdatedAt: oldVersion });
      assert.equal(success.status, 200);
      assert.equal(success.body.roots[0].children[0].assignee, "Codex");
      const currentVersion = success.body.updatedAt;
      assert.notEqual(currentVersion, oldVersion);
      const tasksPath = path.join(tmp, "docs", "project", "tasks.json");
      const mapPath = path.join(tmp, "docs", "project", "roadmap.markmap.md");
      const beforeTasks = fs.readFileSync(tasksPath, "utf8");
      const beforeMap = fs.readFileSync(mapPath, "utf8");
      for (const [endpoint, body] of [
        ["/api/set", { id: "P1.1", status: "done" }],
        ["/api/note", { id: "P1.1", note: "stale" }],
        ["/api/add", { parent: "P1", title: "stale" }],
        ["/api/edit", { id: "P1.1", title: "stale" }],
        ["/api/remove", { id: "P1.1" }],
        ["/api/split", { id: "P1.1", titles: ["One", "Two"] }]
      ]) {
        const result = await post(endpoint, { ...body, expectedUpdatedAt: oldVersion });
        assert.equal(result.status, 409, endpoint);
        assert.equal(result.body.currentUpdatedAt, currentVersion);
        assert.equal(fs.readFileSync(tasksPath, "utf8"), beforeTasks);
        assert.equal(fs.readFileSync(mapPath, "utf8"), beforeMap);
      }
      const htmlNow = await (await fetch(`${baseUrl}/`)).text();
      assert.match(htmlNow, /expectedUpdatedAt: state\.updatedAt/);
      assert.match(htmlNow, /writeConflict/);
      assert.match(htmlNow, /id="dAssignee"/);
      assert.match(htmlNow, /id="dAssignee"[^>]*placeholder="@zevsol \/ Codex"/);
      assert.match(htmlNow, /const hay = \[node\.id, node\.title, node\.note, node\.doc, node\.assignee/);
    });
  });
});

test("POST /api/* rejects CSRF attempts (wrong Content-Type, foreign Origin, cross-site Sec-Fetch-Site, missing/bad token) with 403", async () => {
  await withTempDirAsync(async (tmp) => {
    runCli(["init", "--root", tmp, "--project", "CSRF Guard Test"]);
    await withUiServer(tmp, async (baseUrl) => {
      const html = await (await fetch(`${baseUrl}/`)).text();
      const csrfToken = /data-csrf="([a-f0-9]+)"/i.exec(html)?.[1] || "";
      assert.ok(csrfToken.length >= 32, "Expected non-empty hex CSRF token");

      const wrongCt = await fetch(`${baseUrl}/api/build`, {
        method: "POST",
        headers: { "Content-Type": "text/plain", "X-Slim-PM-Token": csrfToken },
        body: "{}"
      });
      assert.equal(wrongCt.status, 403);

      const foreignOrigin = await fetch(`${baseUrl}/api/build`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
          "X-Slim-PM-Token": csrfToken
        },
        body: "{}"
      });
      assert.equal(foreignOrigin.status, 403);

      const crossSite = await fetch(`${baseUrl}/api/build`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Sec-Fetch-Site": "cross-site",
          "X-Slim-PM-Token": csrfToken
        },
        body: "{}"
      });
      assert.equal(crossSite.status, 403);

      const missingToken = await fetch(`${baseUrl}/api/build`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: baseUrl,
          "Sec-Fetch-Site": "same-origin"
        },
        body: "{}"
      });
      assert.equal(missingToken.status, 403);

      const badToken = await fetch(`${baseUrl}/api/build`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: baseUrl,
          "Sec-Fetch-Site": "same-origin",
          "X-Slim-PM-Token": "0".repeat(csrfToken.length)
        },
        body: "{}"
      });
      assert.equal(badToken.status, 403);

      const validSameOrigin = await fetch(`${baseUrl}/api/build`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: baseUrl,
          "Sec-Fetch-Site": "same-origin",
          "X-Slim-PM-Token": csrfToken
        },
        body: "{}"
      });
      assert.equal(validSameOrigin.status, 200);
    });
  });
});

test("GET /api/doc enforces safe extension allowlist and blocks symlink escapes", async () => {
  await withTempDirAsync(async (tmp) => {
    runCli(["init", "--root", tmp, "--project", "Doc Security Test"]);
    fs.writeFileSync(path.join(tmp, ".env"), "SECRET=123\n", "utf8");
    const outsideFile = path.join(os.tmpdir(), `slim-pm-outside-${process.pid}-${Date.now()}.md`);
    fs.writeFileSync(outsideFile, "# Secret Outside\n", "utf8");
    let symlinkCreated = false;
    try {
      fs.symlinkSync(outsideFile, path.join(tmp, "docs", "project", "escape.md"));
      symlinkCreated = true;
    } catch (err) {
      if (err && err.code !== "EPERM") throw err;
    }

    try {
      await withUiServer(tmp, async (baseUrl) => {
        assert.equal((await fetch(`${baseUrl}/api/doc?file=overview.md`)).status, 200);
        assert.equal((await fetch(`${baseUrl}/api/doc?file=roadmap.markmap.md`)).status, 200);

        const nonDocRes = await fetch(`${baseUrl}/api/doc?file=tasks.json`);
        assert.equal(nonDocRes.status, 400);
        const nonDocJson = await nonDocRes.json();
        assert.match(nonDocJson.error, /unsupported document file type/i);

        const envRes = await fetch(`${baseUrl}/api/doc?file=.env`);
        assert.equal(envRes.status, 400);

        if (symlinkCreated) {
          const symRes = await fetch(`${baseUrl}/api/doc?file=escape.md`);
          assert.equal(symRes.status, 400);
          const symJson = await symRes.json();
          assert.match(symJson.error, /must stay inside workspace root/i);
        }
      });
    } finally {
      fs.rmSync(outsideFile, { force: true });
    }
  });
});

test("ui HTML regression checks for XSS escaping, parent stage Details button, drawer guards, and Markmap isolation", () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"), "utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline <script> in UI HTML");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "UI inline script must parse cleanly");

  // XSS escaping checks on all previously unescaped innerHTML interpolations
  assert.ok(html.includes('<span>#" + escapeHtml(tg)'));
  assert.ok(html.includes("escapeHtml(nextTask.id + \" · \" + nextTask.title)"));
  assert.ok(html.includes("escapeHtml(blockedTask.id + \" · \" + blockedTask.title)"));
  assert.ok(html.includes("escapeHtml(node.doc)"));
  assert.ok(html.includes("escapeHtml(r.id)"));
  assert.ok(html.includes("escapeHtml(r.title)"));
  assert.ok(html.includes('tag.textContent = name === t("untagged") ? name : "#" + name;'));
  assert.ok(html.includes("id.textContent = selected.id;"));

  // Parent stage Details button, drawer dirty-state guard, Escape modal check, and decoupled Markmap state
  assert.ok(html.includes("detStageBtn.onclick = (e) => { e.stopPropagation(); openDrawer(root.id); }"));
  assert.ok(html.includes('id="unsavedBar"'));
  assert.ok(html.includes("if (document.getElementById(\"modal\").open) return;"));
  assert.ok(html.includes("let markmapContent = null;"));
  assert.ok(html.includes("function invalidateMarkmap()"));
});

test("P6.2 UI keeps responsive drawer, toast, filters, contrast, and i18n constraints", () => {
  const buffer = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"));
  const html = buffer.toString("utf8");

  assert.equal(buffer.includes(Buffer.from([13, 10])), false, "UI HTML must use LF line endings");
  assert.doesNotMatch(html, /https?:\/\/|\bcdn\b/i, "UI must not load external URLs or CDNs");
  assert.doesNotMatch(html, /(?:window\s*\.\s*)?\b(?:alert|confirm)\s*\(/i, "UI must not use native dialogs");
  assert.ok(html.includes("@media (max-width: 1399.98px)"));
  assert.ok(html.includes("body.drawer-open .canvas { padding-right: 26px; }"));
  assert.ok(html.includes("body.drawer-open .toast { right: 440px; }"));
  assert.ok(html.includes("top: 120px; bottom: auto; left: 50%; right: auto;"));
  assert.ok(html.includes("--text-faint: #8296af;"));
  assert.ok(html.includes('const showTaskFilters = currentView !== "docs" && currentView !== "decisions" && !(currentView === "stages" && stageSubMode === "markmap");'));
  assert.ok(html.includes("const hasAdvFilter = hasActiveFilters();"));
  assert.ok(html.includes('mNext: "AI Next Hop"'));
  assert.ok(html.includes('mBlocked: "Blocker to Review"'));
  assert.ok(html.includes('clipboardUnavailable: "Clipboard unavailable"'));
  assert.ok(html.includes('<div class="metric-icon teal"><span class="icon" aria-hidden="true">\' + icon("check") + \'</span></div>'));
  assert.ok(html.includes('if (searchWrap) searchWrap.style.display = showTaskFilters ? "" : "none";'));
  assert.match(html, /searchInput"[\s\S]{0,120}renderStaticChrome\(\);\s*renderMain\(\);/);
});

test("P6.3 UI uses visual task selectors and structured Focus, Decisions, and Tag views", () => {
  const buffer = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"));
  const html = buffer.toString("utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline UI script");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "P6.3 inline script must parse cleanly");

  assert.equal(buffer.includes(Buffer.from([13, 10])), false, "UI HTML must use LF line endings");
  assert.ok(html.includes("dialog.wide { width: min(760px, 94vw)"));
  assert.ok(html.includes("function modalTagPickerMarkup()"));
  assert.ok(html.includes("collectModalTags(document.getElementById(\"modalForm\"))"));
  assert.ok(html.includes("fd.getAll(\"depends\")"));
  assert.ok(html.includes("function dependencyPickerMarkup(parentId)"));
  assert.ok(html.includes("!node.isParent && !ancestors.has(node.id)"));
  assert.ok(html.includes("function linkedDocOptionsMarkup()"));
  assert.ok(html.includes('<option value="P0">\' + t("prioP0") + \'</option>'));
  assert.ok(html.includes('<option value="P1">\' + t("prioP1") + \'</option>'));
  assert.ok(html.includes('<option value="P2">\' + t("prioP2") + \'</option>'));
  assert.ok(html.includes("const groups = ["));
  assert.ok(html.includes('key: "focusReady", rows: items.filter((it) => it.node.computedStatus === "todo" && it.node.isReady), canStart: true'));
  assert.ok(html.includes('api("/api/set", { id, status: "doing" })'));
  assert.ok(html.includes('className = "decisions-layout"'));
  assert.ok(html.includes('className = "tag-progress"'));
  assert.ok(html.includes('x.node.computedStatus === "todo" || x.node.computedStatus === "blocked"'));
  assert.ok(html.includes('focusReady: "Ready"'));
  assert.ok(html.includes('focusReady: "就绪待办"'));
});

test("P6.5 UI closes navigation loops, refreshes disk data, and completes common task actions", () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"), "utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline UI script");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "P6.5 inline script must parse cleanly");

  assert.ok(html.includes('id="syncBtn"'));
  assert.ok(html.includes("function refreshFromDisk(manual = false)"));
  assert.ok(html.includes('setInterval(() => { if (!document.hidden) refreshFromDisk(false); }, 5000);'));
  assert.ok(html.includes('document.addEventListener("visibilitychange"'));
  assert.ok(html.includes("if (tasksChanged && drawerDirty)"));
  assert.ok(html.includes("if (tasksChanged) invalidateMarkmap();"));
  assert.ok(html.includes("function navigateToView(view, prepare)"));
  assert.ok(html.includes('id="returnSourceBtn"'));
  assert.ok(html.includes('openDrawer(tid, "decisions")'));
  assert.ok(html.includes('openDocTarget(node.doc, node.id)'));
  assert.ok(html.includes('setTaskStatusDirect(node, node.computedStatus === "done" ? "todo" : "done")'));
  assert.ok(html.includes('e.key.toLowerCase() === "s" && activeDrawerId'));
  assert.ok(html.includes('dlg.querySelector(\'input:not([type="hidden"]), textarea, select\')'));
  assert.ok(html.includes('id="dTitle" class="drawer-title-input" type="text" required'));
  assert.ok(html.includes("function revealNewTask(taskId)"));
  assert.ok(html.includes('(highlightTaskId === node.id ? " new-highlight" : "")'));
  assert.ok(html.includes("missingDocTitle"));
  assert.ok(html.indexOf('tabs.className = "doc-tabs";') < html.indexOf('t("missingDocTitle")'));
  assert.ok(html.includes('syncing: "正在同步..."'));
  assert.ok(html.includes('syncing: "Syncing..."'));
});

test("P9.1 toolbar actions and the new-task form are view-scoped and destination-aware", () => {
  const buffer = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"));
  const html = buffer.toString("utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline UI script");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "P9.1 inline script must parse cleanly");
  assert.equal(buffer.includes(Buffer.from([13, 10])), false, "UI HTML must use LF line endings");
  assert.match(html, /html\s*\{[^}]*scrollbar-gutter:\s*stable;/);
  assert.ok(html.includes('id="addTaskBtn"'));
  assert.ok(html.includes('addTaskBtn.style.display = currentView === "focus" || currentView === "by-tag" ? "" : "none";'));
  assert.ok(html.includes('addStageBtn.style.display = currentView === "stages" ? "" : "none";'));
  assert.ok(html.includes('addDecisionBtn.style.display = currentView === "decisions" ? "" : "none";'));
  assert.ok(html.includes('hideBtn.style.display = showHideDone ? "" : "none";'));
  assert.ok(html.includes('const showHideDone = showTaskFilters && currentView !== "focus";'));
  assert.ok(html.includes('if (hideDone && currentView !== "focus") {'));
  assert.ok(html.includes('function openAddTaskModal()'));
  assert.match(html, /name="parent" required/);
  assert.ok(html.includes('option value="root"'));
  assert.ok(html.includes('currentView === "by-tag" && filterTag'));
  assert.ok(html.includes('for="newTaskParent"'));
  assert.ok(html.includes('id="newTaskParent"'));
  assert.ok(html.includes('for="newTaskTitle"'));
  assert.ok(html.includes('for="newTaskPriority"'));
  assert.ok(html.includes('for="modalLinkedDoc"'));
  assert.ok(html.includes('for="newTaskNote"'));
  assert.ok(html.includes('<div data-task-dependencies hidden style="grid-column:1 / -1;"></div>'));
  assert.ok(html.includes('aria-labelledby="modalTagPickerLabel"'));
  assert.ok(html.includes('newTask: "New Task"'));
  assert.ok(html.includes('newTask: "新建任务"'));
});

test("P9.1 sidebar tags preserve task views and leave Markmap mode", () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"), "utf8");
  const targetView = 'const targetView = ["focus", "stages", "by-tag"].includes(currentView) ? currentView : "stages";';
  const markmapExit = 'if (targetView === "stages" && stageSubMode === "markmap") stageSubMode = "all";';
  assert.equal(html.split(targetView).length - 1, 2, "All Tags and individual tags should share the task-view target rule");
  assert.equal(html.split(markmapExit).length - 1, 2, "Tag navigation should show the filtered stage list when leaving Markmap");
  assert.equal(html.split('navigateToView(targetView, () => {').length - 1, 2);
});

test("P9.1 active filters render removable bilingual pills and Clear All", () => {
  const buffer = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"));
  const html = buffer.toString("utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline UI script");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "P9.1 filter-pill script must parse cleanly");
  assert.ok(html.includes('id="activeFilterPills"'));
  assert.ok(html.includes("function renderActiveFilterPills(showTaskFilters)"));
  assert.ok(html.includes('addPill(t("statusFilterLbl")'));
  assert.ok(html.includes('addPill(t("prioFilterLbl")'));
  assert.ok(html.includes('addPill(t("tags"), "#" + filterTag'));
  assert.ok(html.includes('addPill(t("searchFilter"), searchQuery'));
  assert.ok(html.includes('addPill(t("hideDone")'));
  assert.ok(html.includes('pill.onclick = () => { clear(); renderAll(); };'));
  assert.ok(html.includes('clear.onclick = clearActiveFilters;'));
  assert.ok(html.includes('pill.textContent = label + (hasValue ? ": " + value : "") + " ×";'));
  assert.ok(html.includes('bar.setAttribute("aria-label", t("activeFilters"));'));
  assert.ok(html.includes('activeFilters: "Active filters"'));
  assert.ok(html.includes('activeFilters: "当前筛选条件"'));
  assert.ok(html.includes('clearBtn.onclick = clearActiveFilters;'));
  assert.ok(html.includes('searchFilter: "Search"'));
  assert.ok(html.includes('searchFilter: "搜索"'));
  assert.ok(html.includes('removeFilter: "Remove filter"'));
  assert.ok(html.includes('removeFilter: "移除筛选"'));
});

test("P9.1 filter pills remove their own state and Clear All resets every filter", () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"), "utf8");
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(script, "Expected inline UI script");
  const start = script.indexOf("    function hasActiveFilters() {");
  const end = script.indexOf("    function matchesSelf(node) {", start);
  assert.ok(start >= 0 && end > start, "Expected active filter functions");
  class ElementStub {
    constructor() {
      this.children = [];
      this.attributes = {};
      this.classList = { removed: [], remove: (name) => this.classList.removed.push(name) };
    }
    replaceChildren() { this.children = []; }
    appendChild(child) { this.children.push(child); return child; }
    setAttribute(name, value) { this.attributes[name] = value; }
  }
  const bar = new ElementStub();
  const search = { value: "<img src=x>" };
  const popover = new ElementStub();
  const context = vm.createContext({
    currentView: "stages",
    filterStatus: "doing",
    filterPriority: "P1",
    filterTag: "feature",
    searchQuery: "<img src=x>",
    hideDone: true,
    document: {
      getElementById: (id) => ({ activeFilterPills: bar, searchInput: search, filterPopover: popover })[id],
      createElement: () => new ElementStub()
    },
    t: (key) => ({ statusFilterLbl: "Status", prioFilterLbl: "Priority", tags: "Tags", searchFilter: "Search", hideDone: "Hide done", clearFilters: "Clear Filters", removeFilter: "Remove filter", activeFilters: "Active filters", filterReady: "Ready" })[key] || key,
    statusLabel: (status) => status[0].toUpperCase() + status.slice(1),
    renderAll: () => { context.renderCount = (context.renderCount || 0) + 1; }
  });
  vm.runInContext(script.slice(start, end), context);
  vm.runInContext("renderActiveFilterPills(true)", context);
  assert.equal(bar.hidden, false);
  assert.equal(bar.attributes["aria-label"], "Active filters");
  assert.deepEqual(bar.children.map((pill) => pill.textContent), [
    "Status: Doing ×", "Priority: P1 ×", "Tags: #feature ×", "Search: <img src=x> ×", "Hide done ×", "Clear Filters"
  ]);
  context.currentView = "focus";
  vm.runInContext("renderActiveFilterPills(true)", context);
  assert.equal(bar.children.some((pill) => pill.textContent.startsWith("Hide done")), false);
  assert.equal(context.hideDone, true, "Changing views should preserve the existing filter state");
  context.currentView = "stages";
  vm.runInContext("renderActiveFilterPills(true)", context);

  for (const pill of bar.children.slice(0, 5)) pill.onclick();
  assert.equal(context.filterStatus, "all");
  assert.equal(context.filterPriority, "all");
  assert.equal(context.filterTag, "");
  assert.equal(context.searchQuery, "");
  assert.equal(context.hideDone, false);
  assert.equal(search.value, "");
  bar.children[5].onclick();
  assert.deepEqual(popover.classList.removed, ["open"]);
  assert.equal(context.renderCount, 6);

  context.hideDone = true;
  context.currentView = "stages";
  assert.equal(vm.runInContext("hasActiveFilters()", context), true);
  vm.runInContext("renderActiveFilterPills(true)", context);
  assert.deepEqual(bar.children.map((pill) => pill.textContent), ["Hide done ×", "Clear Filters"]);
  context.currentView = "focus";
  assert.equal(vm.runInContext("hasActiveFilters()", context), false);
  vm.runInContext("renderActiveFilterPills(true)", context);
  assert.equal(bar.hidden, true);
  assert.equal(bar.children.length, 0);
  assert.equal(context.hideDone, true, "Focus should ignore but preserve the hide-done setting");
});

test("P6.6 UI exposes bilingual review status, Focus batch selection, and a review package", () => {
  const buffer = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"));
  const html = buffer.toString("utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline UI script");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "P6.6 inline script must parse cleanly");

  assert.equal(buffer.includes(Buffer.from([13, 10])), false, "UI HTML must use LF line endings");
  assert.ok(html.includes('statusReview: "Review"'));
  assert.ok(html.includes('statusReview: "待审查"'));
  assert.ok(html.includes('const STATUS_KEYS = ["todo", "doing", "review", "done", "blocked", "dropped"]'));
  assert.ok(html.includes('key: "focusReview"'));
  assert.match(html, /const focusCount = flattenNodes\(state\.roots\)\.filter\([\s\S]*?node\.isReady[\s\S]*?node\.computedStatus === "review"/);
  assert.ok(html.includes("selectedReviewTaskIds"));
  assert.ok(html.includes("function copyReviewPackage()"));
  assert.ok(html.includes("JSON.stringify(tasks, null, 2)"));
  assert.ok(html.includes('reviewPrompt: "Review each task against the current repository'));
  assert.ok(html.includes('reviewPrompt: "请根据当前代码和任务关联文档逐项审查。'));
  assert.ok(html.includes('{ status: "review", value: review }'));
  assert.doesNotMatch(html, /https?:\/\/|\bcdn\b/i);
  assert.doesNotMatch(html, /(?:window\s*\.\s*)?\b(?:alert|confirm)\s*\(/i);
});

test("P6.4 command center APIs preview installs and decisions before applying", async () => {
  await withTempDirAsync(async (tmp) => {
    runCli(["init", "--root", tmp, "--project", "Command Center Test"]);
    await withUiServer(tmp, async (baseUrl) => {
      const html = await (await fetch(baseUrl + "/")).text();
      const csrfToken = /data-csrf="([a-f0-9]+)"/i.exec(html)?.[1] || "";
      assert.ok(csrfToken.length >= 32);
      const post = async (endpoint, payload, token = csrfToken) => {
        const res = await fetch(baseUrl + endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Slim-PM-Token": token },
          body: JSON.stringify(payload)
        });
        return { status: res.status, body: await res.json() };
      };

      const next = await (await fetch(baseUrl + "/api/next")).json();
      const cliNext = runCliJson(["next", "--root", tmp, "--json"]);
      assert.deepEqual(next, cliNext);

      const installDir = path.join(tmp, ".agents", "skills", "slim-pm");
      assert.equal(fs.existsSync(installDir), false);
      const installPreview = await post("/api/install/preview", { targets: ["agents"], global: false, force: false });
      assert.equal(installPreview.status, 200);
      assert.equal(installPreview.body.dryRun, true);
      assert.ok(installPreview.body.created.length > 0);
      assert.equal(fs.existsSync(installDir), false, "Install preview must not write files");

      const missingPreview = await post("/api/install/apply", { targets: ["agents"], global: false, force: false });
      assert.equal(missingPreview.status, 409);
      assert.equal(fs.existsSync(installDir), false);
      const installApply = await post("/api/install/apply", {
        targets: ["agents"], global: false, force: false, previewId: installPreview.body.previewId
      });
      assert.equal(installApply.status, 200);
      assert.equal(installApply.body.created.length, installPreview.body.created.length);
      assert.equal(fs.existsSync(path.join(installDir, "SKILL.md")), true);

      const globalCursor = await post("/api/install/preview", { targets: ["cursor"], global: true, force: false });
      assert.equal(globalCursor.status, 400);

      const decisionsPath = path.join(tmp, "docs", "project", "decisions.md");
      const decisionsBefore = fs.readFileSync(decisionsPath, "utf8");
      const docsBefore = await (await fetch(baseUrl + "/api/docs")).json();
      const overviewDoc = docsBefore.files.find((f) => f.name === "overview.md");
      assert.equal(overviewDoc?.lineCap, 80);
      assert.ok(overviewDoc && overviewDoc.lineCount > 0);
      assert.equal(typeof docsBefore.defaultActor, "string");

      const decisionBody = {
        title: "Use local preview",
        decision: "Preview before writing",
        reason: "Keep append operations reviewable",
        owner: "@zevsol",
        approvedBy: "Codex (gpt-5.4)",
        linkedTasks: ["P1.1"]
      };
      const decisionPreview = await post("/api/decision/preview", decisionBody);
      assert.equal(decisionPreview.status, 200);
      assert.match(decisionPreview.body.entry.id, /^DEC-\d{3}$/);
      assert.equal(decisionPreview.body.entry.approvedBy, "@zevsol · Codex (gpt-5.4)");
      assert.ok(decisionPreview.body.markdown.includes("P1.1"));
      assert.ok(decisionPreview.body.markdown.includes("Approved By**: @zevsol · Codex (gpt-5.4)"));
      assert.equal(fs.readFileSync(decisionsPath, "utf8"), decisionsBefore, "Decision preview must not append");

      const invalidDecision = await post("/api/decision/preview", { ...decisionBody, linkedTasks: ["P99"] });
      assert.equal(invalidDecision.status, 400);
      assert.equal(fs.readFileSync(decisionsPath, "utf8"), decisionsBefore);
      const decisionApply = await post("/api/decision", { previewId: decisionPreview.body.previewId });
      assert.equal(decisionApply.status, 200);
      assert.equal(decisionApply.body.entry.id, decisionPreview.body.entry.id);
      assert.ok(fs.readFileSync(decisionsPath, "utf8").includes(decisionPreview.body.markdown));
      const docsAfter = await (await fetch(baseUrl + "/api/docs")).json();
      assert.equal(docsAfter.decisions.find((d) => d.id === decisionApply.body.entry.id)?.approvedBy, "@zevsol · Codex (gpt-5.4)");

      const noCsrf = await post("/api/decision/preview", decisionBody, "");
      assert.equal(noCsrf.status, 403);
    });
  });
});

test("P6.4 command center UI stays bilingual, local-only, and LF formatted", () => {
  const buffer = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"));
  const html = buffer.toString("utf8");
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch, "Expected inline UI script");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]), "Command Center inline script must parse cleanly");
  assert.equal(buffer.includes(Buffer.from([13, 10])), false, "UI HTML must use LF line endings");
  assert.doesNotMatch(html, /https?:\/\/|\bcdn\b/i);
  assert.doesNotMatch(html, /(?:window\s*\.\s*)?\b(?:alert|confirm)\s*\(/i);
  assert.ok(html.includes('id="commandCenterBtn"'));
  assert.ok(html.includes('id="commandCenterDialog"'));
  assert.ok(html.includes('id="ccSearchInput"'));
  assert.ok(html.includes('id="addDecisionBtn"'));
  assert.ok(html.includes('id="decisionDialog"'));
  assert.ok(html.includes('id="ccApproverChips"'));
  assert.ok(html.includes('id="ccDecisionApprover"'));
  assert.ok(html.includes("function dependencyPickerMarkup("));
  assert.ok(html.includes("function linkedDocOptionsMarkup("));
  assert.ok(html.includes("decisions-layout"));
  assert.ok(html.includes("doc-content"));
  assert.ok(html.includes("max-width: none;"));
  assert.ok(html.includes(".by-tag-grid"));
  assert.ok(html.includes("dec-inspector"));
  assert.ok(html.includes("backdrop-filter: blur(24px)"));
  assert.ok(html.includes("overscroll-behavior: contain"));
  assert.ok(html.includes("body.modal-open { overflow: hidden; }"));
  for (const cmd of ["install", "init", "next", "list", "add", "edit", "set", "split", "remove", "build", "ui"]) {
    assert.ok(html.includes(`data-cc-tab="${cmd}"`), `Command Center must include ${cmd} command`);
  }
  assert.ok(html.includes('npx slim-pm install'));
  assert.ok(html.includes('npx slim-pm next --json'));
  assert.ok(html.includes('npx slim-pm build'));
  assert.ok(html.includes('api("/api/install/preview"'));
  assert.ok(html.includes('api("/api/install/apply"'));
  assert.ok(html.includes('api("/api/next")'));
  assert.ok(html.includes('api("/api/build", {})'));
  assert.ok(html.includes('api("/api/decision/preview"'));
  assert.ok(html.includes('api("/api/decision"'));
  assert.ok(html.includes('ccInstallHeading: "Install"'));
  assert.ok(html.includes('ccInstallHeading: "安装"'));
  assert.ok(html.includes('commandCenter: "Command Center"'));
  assert.ok(html.includes('commandCenter: "命令中心"'));
});

test("P4.8 review-first AI handoff rule is synced across AGENTS.md, SKILL.md, and UI Next prompt", () => {
  const agents = fs.readFileSync(path.join(REPO_ROOT, "AGENTS.md"), "utf8");
  const skill = fs.readFileSync(path.join(REPO_ROOT, "SKILL.md"), "utf8");
  const ui = fs.readFileSync(path.join(REPO_ROOT, "resources", "ui.html"), "utf8");
  assert.ok(agents.includes("set <id> review"));
  assert.match(agents, /Never mark a task `done` unilaterally/);
  assert.ok(skill.includes("todo -> doing -> review -> done"));
  assert.ok(skill.includes("pm.mjs set <id> review"));
  assert.ok(ui.includes("set the task status to review for human review"));
  assert.ok(ui.includes("设为 review 等待人工审查"));
});

test("import parses nested Markdown checkboxes, metadata, and Markmap", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const source = path.join(tmp, "tasks.md");
    fs.writeFileSync(source, [
      "# OpenSpec change",
      "Ordinary prose is ignored.",
      "- [ ] 1.1 Build importer [P0] #core #cli",
      "  - [x] 1.1.1 Parse Markdown #core",
      "    - [ ] Nested leaf [P2]",
      "  - [X] 1.1.2 Parse JSON",
      "- [ ] 1.2 Verify #test",
      "Another paragraph.",
      ""
    ].join("\n"));

    const result = runCliJson(["import", source, "--parent", "P1", "--json", "--root", tmp]);
    const expectedIds = ["P1.3", "P1.3.1", "P1.3.1.1", "P1.3.2", "P1.4"];
    assert.equal(result.count, 5);
    assert.deepEqual(result.tasks.map((task) => task.id), expectedIds);
    assert.deepEqual(result.tasks.map((task) => task.depth), [0, 1, 2, 1, 0]);

    const data = readTasks(tmp);
    const importedIds = new Set(expectedIds);
    assert.deepEqual(data.tasks.filter((task) => importedIds.has(task.id)).map((task) => task.id), expectedIds);
    const byId = new Map(data.tasks.map((task) => [task.id, task]));
    assert.equal(byId.get("P1.3").title, "1.1 Build importer");
    assert.equal(byId.get("P1.3").status, null);
    assert.equal(byId.get("P1.3").priority, "P0");
    assert.deepEqual(byId.get("P1.3").tags, ["core", "cli"]);
    assert.equal(byId.get("P1.3.1").status, null);
    assert.equal(byId.get("P1.3.1.1").priority, "P2");
    assert.equal(byId.get("P1.3.2").status, "done");
    assert.equal(byId.get("P1.4").status, "todo");
    assert.deepEqual(byId.get("P1.4").tags, ["test"]);
    assert.ok(fs.readFileSync(path.join(tmp, "docs", "project", "roadmap.markmap.md"), "utf8").includes("1.1 Build importer"));
  });
});

test("import Markdown skips fenced examples and preserves issue refs, links, and inline code", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const source = path.join(tmp, "review.md");
    fs.writeFileSync(source, [
      "# Tasks",
      "- [ ] Real task [P0] #core",
      "```md",
      "- [ ] Fake inside fence",
      "```",
      "~~~~",
      "- [ ] Fake inside tilde fence",
      "~~~~",
      "- [ ] Fix auth timeout #123 #backend",
      "- [ ] Support `[P0]` and `#tag` parsing [P1] #cli",
      "- [ ] Read [P0](https://example.com) doc",
      "- [ ] Keep literal[P2] token",
      ""
    ].join("\n"));

    const result = runCliJson(["import", source, "--parent", "P1", "--json", "--root", tmp]);
    assert.equal(result.count, 5);
    assert.equal(result.tasks.some((task) => task.title.includes("Fake")), false);
    const byId = new Map(readTasks(tmp).tasks.map((task) => [task.id, task]));
    assert.equal(byId.get("P1.3").priority, "P0");
    assert.deepEqual(byId.get("P1.3").tags, ["core"]);
    assert.equal(byId.get("P1.4").title, "Fix auth timeout #123");
    assert.deepEqual(byId.get("P1.4").tags, ["backend"]);
    assert.equal(byId.get("P1.5").title, "Support `[P0]` and `#tag` parsing");
    assert.equal(byId.get("P1.5").priority, "P1");
    assert.deepEqual(byId.get("P1.5").tags, ["cli"]);
    assert.equal(byId.get("P1.6").title, "Read [P0](https://example.com) doc");
    assert.equal(Object.hasOwn(byId.get("P1.6"), "priority"), false);
    assert.equal(byId.get("P1.7").title, "Keep literal[P2] token");
    assert.equal(Object.hasOwn(byId.get("P1.7"), "priority"), false);
  });
});

test("import Markdown resets relative indentation at ATX section headings", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const input = [
      "- [ ] Task A",
      "  - [ ] Child A",
      "## Section 2",
      "  - [ ] Indented in Sec 2",
      "    - [ ] Nested in Sec 2"
    ].join("\n");
    const result = runCliJson(
      ["import", "-", "--parent", "P1", "--format", "md", "--json", "--root", tmp],
      PM_SCRIPT,
      { input }
    );
    assert.deepEqual(result.tasks, [
      { id: "P1.3", title: "Task A", depth: 0 },
      { id: "P1.3.1", title: "Child A", depth: 1 },
      { id: "P1.4", title: "Indented in Sec 2", depth: 0 },
      { id: "P1.4.1", title: "Nested in Sec 2", depth: 1 }
    ]);
  });
});

test("import reads JSON stdin arrays and task objects with recursive metadata", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const arrayInput = "\uFEFF\n" + JSON.stringify([
      {
        title: "JSON root",
        status: "doing",
        priority: "P1",
        tags: ["api", "#core", "api"],
        doc: "docs/custom.md",
        note: "  ready  ",
        children: [{ title: "Child", status: "done", dependsOn: ["P1.1"], id: "P99", parent: "root" }]
      },
      { title: "Dependent", dependsOn: ["P1.3"] }
    ]);
    const arrayResult = runCliJson(
      ["import", "-", "--parent", "P1", "--json", "--root", tmp],
      PM_SCRIPT,
      { input: arrayInput }
    );
    assert.deepEqual(arrayResult.tasks.map((task) => task.id), ["P1.3", "P1.3.1", "P1.4"]);

    const objectResult = runCliJson(
      ["import", "-", "--parent", "root", "--json", "--root", tmp],
      PM_SCRIPT,
      { input: " \n" + JSON.stringify({ tasks: [{ title: "Second root" }] }) }
    );
    assert.equal(objectResult.parent, null);
    assert.deepEqual(objectResult.tasks, [{ id: "P2", title: "Second root", depth: 0 }]);

    const data = readTasks(tmp);
    const byId = new Map(data.tasks.map((task) => [task.id, task]));
    assert.equal(byId.get("P1.3").status, null);
    assert.equal(byId.get("P1.3").priority, "P1");
    assert.deepEqual(byId.get("P1.3").tags, ["api", "core"]);
    assert.equal(byId.get("P1.3").doc, "docs/custom.md");
    assert.equal(Object.hasOwn(byId.get("P1.3"), "dependsOn"), false);
    assert.equal(byId.get("P1.3").note, "ready");
    assert.equal(byId.get("P1.3.1").status, "done");
    assert.deepEqual(byId.get("P1.3.1").dependsOn, ["P1.1"]);
    assert.equal(byId.has("P99"), false);
    assert.deepEqual(byId.get("P1.4").dependsOn, ["P1.3"]);
    assert.equal(byId.get("P2").parent, null);
  });
});

test("import accepts null status for JSON parents and null notes", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const input = JSON.stringify([
      { title: "Null parent", status: null, note: null, children: [{ title: "Leaf", note: null }] },
      { title: "Null note", note: null }
    ]);
    const result = runCliJson(
      ["import", "-", "--parent", "P1", "--json", "--root", tmp],
      PM_SCRIPT,
      { input }
    );
    assert.equal(result.count, 3);
    const byId = new Map(readTasks(tmp).tasks.map((task) => [task.id, task]));
    assert.equal(byId.get("P1.3").status, null);
    assert.equal(byId.get("P1.3").note, "");
    assert.equal(byId.get("P1.3.1").status, "todo");
    assert.equal(byId.get("P1.3.1").note, "");
    assert.equal(byId.get("P1.4").note, "");
  });
});

test("import dry-run is read-only, previews real IDs, and applies top-level doc fallback", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const tasksPath = path.join(tmp, "docs", "project", "tasks.json");
    const markmapPath = path.join(tmp, "docs", "project", "roadmap.markmap.md");
    const tasksBefore = fs.readFileSync(tasksPath);
    const markmapBefore = fs.readFileSync(markmapPath);
    const input = JSON.stringify([
      { title: "Fallback", priority: "P0", tags: ["cli"], children: [{ title: "Child", status: "done" }] },
      { title: "Own", doc: "docs/own.md" }
    ]);
    const textOutput = runCli(
      ["import", "-", "--parent", "P1", "--doc", "docs/spec.md", "--dry-run", "--root", tmp],
      PM_SCRIPT,
      { input }
    );
    assert.ok(textOutput.includes("P1.3 Fallback [status=null priority=P0 tags=#cli doc=docs/spec.md]"));
    assert.ok(textOutput.includes("P1.3.1 Child [status=done priority=- tags=- doc=-]"));
    assert.ok(textOutput.includes("P1.4 Own [status=todo priority=- tags=- doc=docs/own.md]"));
    const baseArgs = ["import", "-", "--parent", "P1", "--doc", "docs/spec.md", "--json", "--root", tmp];

    const preview = runCliJson([...baseArgs, "--dry-run"], PM_SCRIPT, { input });
    assert.equal(preview.dryRun, true);
    assert.equal(preview.parent, "P1");
    assert.deepEqual(preview.tasks.map((task) => task.id), ["P1.3", "P1.3.1", "P1.4"]);
    assert.ok(tasksBefore.equals(fs.readFileSync(tasksPath)));
    assert.ok(markmapBefore.equals(fs.readFileSync(markmapPath)));

    const imported = runCliJson(baseArgs, PM_SCRIPT, { input });
    assert.equal(imported.dryRun, false);
    assert.deepEqual(imported.tasks, preview.tasks);
    const byId = new Map(readTasks(tmp).tasks.map((task) => [task.id, task]));
    assert.equal(byId.get("P1.3").doc, "docs/spec.md");
    assert.equal(Object.hasOwn(byId.get("P1.3.1"), "doc"), false);
    assert.equal(byId.get("P1.4").doc, "docs/own.md");
  });
});

test("import enforces expected updatedAt and stale versions cannot write", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const tasksPath = path.join(tmp, "docs", "project", "tasks.json");
    const markmapPath = path.join(tmp, "docs", "project", "roadmap.markmap.md");
    const tasksBefore = fs.readFileSync(tasksPath);
    const markmapBefore = fs.readFileSync(markmapPath);
    const currentVersion = readTasks(tmp).updatedAt;
    const input = "- [ ] Guarded import";
    const baseArgs = ["import", "-", "--parent", "P1", "--json", "--root", tmp];

    const error = runCliExpectFail(
      [...baseArgs, "--expected-updated-at", "2000-01-01T00:00:00.000Z"],
      PM_SCRIPT,
      { input }
    );
    assert.match(error, /Tasks changed on disk; refresh before saving/);
    assert.ok(tasksBefore.equals(fs.readFileSync(tasksPath)));
    assert.ok(markmapBefore.equals(fs.readFileSync(markmapPath)));

    const result = runCliJson([...baseArgs, "--expected-updated-at", currentVersion], PM_SCRIPT, { input });
    assert.deepEqual(result.tasks, [{ id: "P1.3", title: "Guarded import", depth: 0 }]);
    assert.notEqual(readTasks(tmp).updatedAt, currentVersion);
  });
});

test("import rejects a later invalid task without writing any staged changes", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const source = path.join(tmp, "broken.json");
    fs.writeFileSync(source, JSON.stringify([
      { title: "Valid first" },
      { title: "Broken last", dependsOn: ["P9.9"] }
    ]));
    const tasksPath = path.join(tmp, "docs", "project", "tasks.json");
    const markmapPath = path.join(tmp, "docs", "project", "roadmap.markmap.md");
    const tasksBefore = fs.readFileSync(tasksPath);
    const markmapBefore = fs.readFileSync(markmapPath);

    const error = runCliExpectFail(["import", source, "--parent", "P1.2", "--root", tmp]);
    assert.match(error, /depends on missing task: P9\.9/);
    assert.ok(tasksBefore.equals(fs.readFileSync(tasksPath)));
    assert.ok(markmapBefore.equals(fs.readFileSync(markmapPath)));
    const data = readTasks(tmp);
    assert.equal(data.tasks.find((task) => task.id === "P1.2").status, "todo");
    assert.equal(data.tasks.some((task) => task.id === "P1.2.1"), false);
  });
});

test("import rejects malformed arguments, formats, and field types without writes", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp]);
    const markdownWithJson = path.join(tmp, "json-in-md.md");
    fs.writeFileSync(markdownWithJson, JSON.stringify([{ title: "Wrong format" }]));
    const cases = [
      { args: ["import"], pattern: /Usage: pm\.mjs import/ },
      { args: ["import", "-"], input: "- [ ] A", pattern: /Usage: pm\.mjs import/ },
      { args: ["import", "-", "extra", "--parent", "P1"], input: "- [ ] A", pattern: /Usage: pm\.mjs import/ },
      { args: ["import", "-", "--parent", "P1", "--format", "yaml"], input: "- [ ] A", pattern: /Invalid format/ },
      { args: ["import", "-", "--parent", "P1", "--format="], input: "- [ ] A", pattern: /Invalid format ""/ },
      { args: ["import", path.join(tmp, "missing.md"), "--parent", "P1"], pattern: /ENOENT/ },
      { args: ["import", "-", "--parent", "P99"], input: "- [ ] A", pattern: /Parent task not found: P99/ },
      { args: ["import", "-", "--parent", "P1", "--format", "json"], input: "{", pattern: /Invalid import JSON/ },
      { args: ["import", "-", "--parent", "P1", "--format", "json"], input: JSON.stringify({ tasks: {} }), pattern: /must be an array or an object/ },
      { args: ["import", "-", "--parent", "P1", "--format", "json"], input: "[]", pattern: /contains no tasks/ },
      { args: ["import", "-", "--parent", "P1"], input: " \n", pattern: /Import input is empty/ },
      { args: ["import", "-", "--parent", "P1", "--format", "md"], input: "# Heading", pattern: /No Markdown checkbox tasks found/ },
      { args: ["import", "-", "--parent", "P1", "--format", "md"], input: "- [ ] [P0] #tag", pattern: /empty task title/ },
      { args: ["import", "-", "--parent", "P1", "--format", "md"], input: "- [ ] Conflict [P0] [P1]", pattern: /multiple conflicting priorities/ },
      { args: ["import", "-", "--parent", "P1", "--format", "json"], input: JSON.stringify([{ title: "A", status: "active" }]), pattern: /status is invalid/ },
      { args: ["import", "-", "--parent", "P1", "--format", "json"], input: JSON.stringify([{ title: "A", status: null }]), pattern: /must not be null for a leaf/ },
      { args: ["import", "-", "--parent", "P1", "--format", "json"], input: JSON.stringify([{ title: "A", status: null, children: [] }]), pattern: /must not be null for a leaf/ },
      { args: ["import", "-", "--parent", "P1", "--format", "json"], input: JSON.stringify([{ title: "A", note: 0 }]), pattern: /note must be a string or null/ },
      { args: ["import", "-", "--parent", "P1", "--format", "json"], input: JSON.stringify([{ title: "A", priority: "P9" }]), pattern: /Invalid priority/ },
      { args: ["import", "-", "--parent", "P1", "--format", "json"], input: JSON.stringify([{ title: "A", priority: 0 }]), pattern: /priority must be a string or null/ },
      { args: ["import", "-", "--parent", "P1", "--format", "json"], input: JSON.stringify([{ title: "A", children: {} }]), pattern: /children must be an array/ },
      { args: ["import", markdownWithJson, "--parent", "P1"], pattern: /No Markdown checkbox tasks found/ }
    ];
    const tasksPath = path.join(tmp, "docs", "project", "tasks.json");
    const markmapPath = path.join(tmp, "docs", "project", "roadmap.markmap.md");
    const tasksBefore = fs.readFileSync(tasksPath);
    const markmapBefore = fs.readFileSync(markmapPath);

    for (const testCase of cases) {
      const error = runCliExpectFail([...testCase.args, "--root", tmp], PM_SCRIPT, { input: testCase.input });
      assert.match(error, testCase.pattern);
    }
    assert.ok(tasksBefore.equals(fs.readFileSync(tasksPath)));
    assert.ok(markmapBefore.equals(fs.readFileSync(markmapPath)));
  });
});

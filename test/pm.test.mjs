import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

function runCli(args, script = PM_SCRIPT) {
  return execFileSync(process.execPath, [script, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8"
  });
}

function runCliJson(args, script = PM_SCRIPT) {
  return JSON.parse(runCli(args, script));
}

function runCliExpectFail(args, script = PM_SCRIPT) {
  let err = null;
  try {
    runCli(args, script);
  } catch (e) {
    err = e;
  }
  assert.ok(err, `Expected command to fail: ${args.join(" ")}`);
  assert.notEqual(err.status, 0);
  return String(err.stderr || err.message || "");
}

function readTasks(rootDir) {
  return JSON.parse(fs.readFileSync(path.join(rootDir, "docs", "project", "tasks.json"), "utf8"));
}

function writeTasks(rootDir, data) {
  fs.writeFileSync(path.join(rootDir, "docs", "project", "tasks.json"), JSON.stringify(data, null, 2) + "\n", "utf8");
}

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
  assert.match(runCli(["--help"]), /Commands:/);
  assert.match(runCli(["-h"]), /install \[--target/);
  assert.match(runCli(["install", "--help"]), /--dry-run/);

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

    // Dry run writes nothing
    const dry = runCliJson(["install", "--target", "all", "--root", tmp1, "--dry-run", "--json"]);
    assert.equal(dry.dryRun, true);
    assert.deepEqual(dry.targets, ["agents", "claude", "cursor"]);
    assert.equal(dry.created.length, 11);
    assert.equal(fs.existsSync(path.join(tmp1, ".agents")), false);

    // Install all
    const inst = runCliJson(["install", "--target", "all", "--root", tmp1, "--json"]);
    assert.equal(inst.created.length, 11);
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
    assert.equal(skip.skipped.length, 11);

    // Forced overwrite with --key=val syntax
    const forced = runCliJson(["install", "--target=all", `--root=${tmp1}`, "--force", "--json"]);
    assert.equal(forced.updated.length, 11);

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
      assert.ok((await htmlRes.text()).includes("<title>slim-pm"));

      const tasksRes = await fetch(`${baseUrl}/api/tasks`);
      assert.equal(tasksRes.status, 200);
      const tasksJson = await tasksRes.json();
      assert.equal(tasksJson.project, "UI Test");
      assert.equal(tasksJson.projectTotal, 2);

      const post = async (endpoint, payload) => {
        const res = await fetch(`${baseUrl}${endpoint}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        return { status: res.status, body: await res.json() };
      };

      const addRes = await post("/api/add", { parent: "P1", title: "UI Task", priority: "P0" });
      assert.equal(addRes.status, 200);
      assert.equal(addRes.body.projectTotal, 3);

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

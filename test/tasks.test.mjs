import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT, PKG_VERSION, withTempDir, runCli, runCliJson, runCliExpectFail, readTasks, writeTasks } from "./helpers.mjs";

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

test("init and build preserve existing task bytes and revisions while repairing derived files", () => {
  withTempDir((tmp) => {
    const rootArgs = ["--root", tmp];
    const projectDir = path.join(tmp, "docs", "project");
    const paths = ["tasks.json", "overview.md", "decisions.md", "roadmap.markmap.md"]
      .map((name) => path.join(projectDir, name));
    const [tasksPath, , decisionsPath, markmapPath] = paths;
    runCli(["init", ...rootArgs]);
    // Use an earlier mtime so a quick rewrite cannot pass due to timestamp resolution.
    for (const file of paths) fs.utimesSync(file, 1_700_000_000, 1_700_000_000);
    const snapshot = (file) => [fs.readFileSync(file, "utf8"), fs.statSync(file).mtimeMs];
    const before = paths.map(snapshot);

    runCli(["init", ...rootArgs]);
    assert.deepEqual(paths.map(snapshot), before);

    fs.unlinkSync(decisionsPath);
    fs.unlinkSync(markmapPath);
    assert.match(runCli(["init", ...rootArgs]), /created: 1, kept: 2/);
    assert.equal(fs.existsSync(decisionsPath), true);
    assert.equal(fs.readFileSync(markmapPath, "utf8"), before[3][0]);

    fs.writeFileSync(markmapPath, "stale\n");
    runCli(["init", ...rootArgs]);
    assert.equal(fs.readFileSync(markmapPath, "utf8"), before[3][0]);
    assert.deepEqual(snapshot(tasksPath), before[0]);

    fs.utimesSync(markmapPath, 1_700_000_000, 1_700_000_000);
    const syncedMarkmap = snapshot(markmapPath);
    runCli(["build", ...rootArgs]);
    assert.deepEqual(snapshot(tasksPath), before[0]);
    assert.deepEqual(snapshot(markmapPath), syncedMarkmap);

    fs.unlinkSync(markmapPath);
    runCli(["build", ...rootArgs]);
    assert.equal(fs.readFileSync(markmapPath, "utf8"), before[3][0]);
    assert.deepEqual(snapshot(tasksPath), before[0]);

    fs.writeFileSync(markmapPath, "stale\n");
    runCli(["build", ...rootArgs]);
    assert.equal(fs.readFileSync(markmapPath, "utf8"), before[3][0]);
    assert.deepEqual(snapshot(tasksPath), before[0]);
  });
});

test("init preserves quotes, backslashes, replacement tokens and placeholders in a project name", () => {
  withTempDir((tmp) => {
    const name = 'Demo "quoted" \\ $& $$ {{PROJECT}} {{UPDATED_AT}} {{DATE}}';
    runCli(["init", "--root", tmp, "--project", name]);
    assert.equal(readTasks(tmp).project, name);
    const decisions = fs.readFileSync(path.join(tmp, "docs", "project", "decisions.md"), "utf8");
    assert.match(decisions, /### DEC-001 \| \d{4}-\d{2}-\d{2} \|/);
  });
});

test("schema validation preserves legacy data and guards newer ledgers against writes", () => {
  withTempDir((tmp) => {
    const rootArgs = ["--root", tmp];
    const projectDir = path.join(tmp, "docs", "project");
    const tasksPath = path.join(projectDir, "tasks.json");
    runCli(["init", ...rootArgs]);
    const data = readTasks(tmp);
    assert.equal(data.version, 1);

    delete data.version;
    data.futureOptionalField = { keep: true };
    writeTasks(tmp, data);
    runCli(["set", "P1.1", "doing", ...rootArgs]);
    const legacy = readTasks(tmp);
    assert.equal(Object.hasOwn(legacy, "version"), false);
    assert.deepEqual(legacy.futureOptionalField, data.futureOptionalField);

    for (const version of [null, 0, -1, 0.5, "1"]) {
      writeTasks(tmp, { ...legacy, version });
      assert.match(runCliExpectFail(["list", ...rootArgs]), /Invalid tasks.json schema version/);
    }

    writeTasks(tmp, { ...legacy, version: 2 });
    const files = fs.readdirSync(projectDir, { withFileTypes: true })
      .filter((entry) => entry.isFile()).map((entry) => path.join(projectDir, entry.name));
    const contents = () => files.map((file) => fs.readFileSync(file, "utf8"));
    const before = contents();
    for (const args of [["list"], ["build"], ["set", "P1.1", "done"], ["init"], ["init", "--force"]]) {
      assert.match(runCliExpectFail([...args, ...rootArgs]), /Unsupported tasks.json schema version 2/);
      assert.deepEqual(contents(), before);
    }

    fs.writeFileSync(tasksPath, "{ broken JSON");
    runCli(["init", "--force", ...rootArgs]);
    assert.equal(readTasks(tmp).version, 1);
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

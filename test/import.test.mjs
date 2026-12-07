import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PM_SCRIPT, withTempDir, runCli, runCliJson, runCliExpectFail, readTasks } from "./helpers.mjs";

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

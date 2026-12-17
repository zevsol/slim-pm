import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { detectDefaultCliPrefix, formatListenError } from "../scripts/lib/server.mjs";
import { REPO_ROOT, PM_SCRIPT, withTempDir, withTempDirAsync, runCli, runCliJson, runCliExpectFail, readTasks, withUiServer, filesUnder } from "./helpers.mjs";

function requestRawPath(baseUrl, requestPath) {
  return new Promise((resolve, reject) => {
    const request = http.request(baseUrl, { path: requestPath }, (response) => {
      response.resume();
      response.on("end", () => resolve(response.statusCode));
      response.on("error", reject);
    });
    request.on("error", reject);
    request.end();
  });
}

test("UI static route serves only local allowlisted resources with the expected MIME and cache policy", async () => {
  await withTempDirAsync(async (tmp) => {
    runCli(["init", "--root", tmp]);
    const runtime = path.join(tmp, "runtime");
    fs.mkdirSync(runtime, { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, "package.json"), path.join(runtime, "package.json"));
    fs.cpSync(path.join(REPO_ROOT, "scripts"), path.join(runtime, "scripts"), { recursive: true });
    fs.cpSync(path.join(REPO_ROOT, "resources"), path.join(runtime, "resources"), { recursive: true });
    const resources = path.join(runtime, "resources");
    const assets = path.join(resources, "ui");
    fs.mkdirSync(path.join(assets, "js", "nested"), { recursive: true });
    fs.mkdirSync(path.join(assets, "fake.css"));
    const fixtures = [
      ["js/nested/probe.js", "application/javascript; charset=utf-8", Buffer.from("export {};\n")],
      ["probe.svg", "image/svg+xml; charset=utf-8", fs.readFileSync(path.join(resources, "logo.svg"))],
      ["probe.png", "image/png", Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5uUAAAAASUVORK5CYII=", "base64")]
    ];
    for (const [file, , body] of fixtures) fs.writeFileSync(path.join(assets, file), body);
    fs.writeFileSync(path.join(assets, "private.txt"), "not a UI asset\n");
    fs.writeFileSync(path.join(resources, "outside.js"), "outside UI root\n");
    const linkType = process.platform === "win32" ? "junction" : "dir";
    let dirSymlink = true;
    try {
      fs.symlinkSync(resources, path.join(assets, "outside"), linkType);
    } catch (err) {
      if (process.platform !== "win32" || err.code !== "EPERM") throw err;
      dirSymlink = false;
    }

    let fileSymlink = true;
    try {
      fs.symlinkSync(path.join(resources, "outside.js"), path.join(assets, "escape.js"), "file");
      fs.symlinkSync(path.join(assets, "private.txt"), path.join(assets, "alias.js"), "file");
    } catch (err) {
      if (process.platform !== "win32" || err.code !== "EPERM") throw err;
      fileSymlink = false;
    }

    await withUiServer(tmp, async (baseUrl) => {
      const html = await (await fetch(`${baseUrl}/`)).text();
      const entry = /<script type="module" src="([^"]+)"><\/script>/.exec(html)?.[1];
      assert.equal(entry, "/assets/ui/js/app.js");
      const stylesheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)];
      assert.ok(stylesheets.length > 0);
      for (const [, href] of stylesheets) {
        assert.ok(href.startsWith("/assets/ui/styles/"));
        fixtures.push([href.slice("/assets/ui/".length), "text/css; charset=utf-8", fs.readFileSync(path.join(resources, href.slice("/assets/".length)))]);
      }
      const bundledJs = path.join(REPO_ROOT, "resources", "ui", "js");
      for (const file of filesUnder(bundledJs).filter((file) => file.endsWith(".js"))) {
        const relative = path.relative(bundledJs, file).split(path.sep).join("/");
        fixtures.push(["js/" + relative, "application/javascript; charset=utf-8", fs.readFileSync(file)]);
      }
      for (const [file, mime, body] of fixtures) {
        const response = await fetch(`${baseUrl}/assets/ui/${file}?local=1`);
        assert.equal(response.status, 200, file);
        assert.equal(response.headers.get("content-type"), mime, file);
        assert.equal(response.headers.get("cache-control"), "no-store", file);
        assert.equal(response.headers.get("x-content-type-options"), "nosniff", file);
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), body, file);
      }

      const deniedPaths = [
        "/assets/ui/", "/assets/ui/js", "/assets/ui/fake.css", "/assets/ui/missing.js",
        "/assets/ui/private.txt",
        "/assets/ui/../outside.js", "/assets/ui/%2e%2e/outside.js",
        "/assets/ui/..%2foutside.js", "/assets/ui/..%5coutside.js",
        "/assets/ui/%252e%252e/outside.js", "/assets/ui/..\\outside.js",
        "/assets/ui/js/nested/probe.js%00", "/assets/ui/js//nested/probe.js"
      ];
      if (dirSymlink) deniedPaths.push("/assets/ui/outside/outside.js");
      if (fileSymlink) deniedPaths.push("/assets/ui/escape.js", "/assets/ui/alias.js");
      for (const requestPath of deniedPaths) {
        assert.equal(await requestRawPath(baseUrl, requestPath), 404, requestPath);
      }
      assert.equal((await fetch(`${baseUrl}/assets/ui/probe.png`, { method: "POST" })).status, 404);
    }, path.join(runtime, "scripts", "pm.mjs"));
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
      assert.equal(buildRes.body.updatedAt, splitRes.body.updatedAt);

      const badRes = await post("/api/set", { id: "P99", status: "done" });
      assert.equal(badRes.status, 400);

      const notFoundRes = await fetch(`${baseUrl}/api/unknown`);
      assert.equal(notFoundRes.status, 404);
    } finally {
      child.kill();
    }
  });
});

test("UI serves its logo and document APIs and supports task edits and removal", async () => {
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

test("GET /api/docs lists optional reports in order and GET /api/doc reads them", async () => {
  await withTempDirAsync(async (tmp) => {
    runCli(["init", "--root", tmp]);
    const dir = path.join(tmp, "docs", "project", "reports");
    await withUiServer(tmp, async (baseUrl) => {
      const reports = async () => {
        const res = await fetch(baseUrl + "/api/docs");
        assert.equal(res.status, 200);
        return (await res.json()).files.filter((file) => file.group === "reports");
      };
      assert.equal(fs.existsSync(dir), false);
      assert.deepEqual(await reports(), []);
      fs.mkdirSync(dir);
      assert.deepEqual(await reports(), []);
      fs.writeFileSync(path.join(dir, "z.md"), "# Review");
      fs.writeFileSync(path.join(dir, "ignore.txt"), "ignored");
      fs.mkdirSync(path.join(dir, "nested.md"));
      const content = "line\n".repeat(100);
      fs.writeFileSync(path.join(dir, "a.md"), content);
      const files = await reports();
      assert.deepEqual(files.map((file) => file.name), ["reports/a.md", "reports/z.md"]);
      assert.deepEqual(files[0], {
        name: "reports/a.md", path: "docs/project/reports/a.md",
        group: "reports", lineCount: 100, lineCap: null
      });
      const res = await fetch(baseUrl + "/api/doc?file=" + files[0].path);
      assert.equal(res.status, 200);
      assert.equal((await res.json()).content, content);
    });
  });
});

test("report listing and preview reject a directory link outside the workspace", async (t) => {
  await withTempDirAsync(async (tmp) => {
    const root = path.join(tmp, "workspace");
    runCli(["init", "--root", root]);
    fs.writeFileSync(path.join(tmp, "outside.md"), "private");
    try {
      fs.symlinkSync(tmp, path.join(root, "docs", "project", "reports"), process.platform === "win32" ? "junction" : "dir");
    } catch (err) {
      if (err.code !== "EPERM") throw err;
      return t.skip("Directory links unavailable");
    }
    await withUiServer(root, async (baseUrl) => {
      const docs = await (await fetch(baseUrl + "/api/docs")).json();
      assert.equal(docs.files.some((file) => file.group === "reports"), false);
      const res = await fetch(baseUrl + "/api/doc?file=reports/outside.md");
      assert.equal(res.status, 400);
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

      // Web UI forced install shares CLI safety policy: preserves legacy dirs and warns
      const legacyDir = path.join(installDir, "scripts");
      fs.mkdirSync(legacyDir, { recursive: true });
      fs.writeFileSync(path.join(legacyDir, "user.js"), "// keep\n", "utf8");
      const forcePreview = await post("/api/install/preview", { targets: ["agents"], global: false, force: true });
      assert.equal(forcePreview.status, 200);
      assert.deepEqual(forcePreview.body.removed, []);
      assert.ok(forcePreview.body.warnings.some((w) => w.includes("never auto-deletes")));
      const forceApply = await post("/api/install/apply", {
        targets: ["agents"], global: false, force: true, previewId: forcePreview.body.previewId
      });
      assert.equal(forceApply.status, 200);
      assert.equal(fs.readFileSync(path.join(legacyDir, "user.js"), "utf8"), "// keep\n");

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

test("pure CLI commands do not load server.mjs until cmd === ui", () => {
  withTempDir((tmp) => {
    const runtimeDir = path.join(tmp, "runtime");
    const projectDir = path.join(tmp, "project");
    fs.mkdirSync(path.join(runtimeDir, "scripts", "lib"), { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, "package.json"), path.join(runtimeDir, "package.json"));
    fs.copyFileSync(path.join(REPO_ROOT, "scripts", "pm.mjs"), path.join(runtimeDir, "scripts", "pm.mjs"));
    for (const file of fs.readdirSync(path.join(REPO_ROOT, "scripts", "lib"))) {
      if (!file.endsWith(".mjs")) continue;
      fs.copyFileSync(
        path.join(REPO_ROOT, "scripts", "lib", file),
        path.join(runtimeDir, "scripts", "lib", file)
      );
    }
    fs.writeFileSync(
      path.join(runtimeDir, "scripts", "lib", "server.mjs"),
      'throw new Error("server.mjs must not be loaded by pure CLI commands");\n',
      "utf8"
    );

    const runtimePm = path.join(runtimeDir, "scripts", "pm.mjs");
    assert.match(runCli(["--version"], runtimePm).trim(), /^\d+\.\d+\.\d+/);
    runCli(["init", "--root", projectDir, "--project", "Lazy UI Test"], runtimePm);
    const nextPayload = runCliJson(["next", "--root", projectDir, "--json"], runtimePm);
    assert.ok(nextPayload.readyCount > 0);
    assert.match(runCli(["list", "--root", projectDir], runtimePm), /Progress:/);
    const doctorPayload = runCliJson(["doctor", "--root", projectDir, "--json"], runtimePm);
    assert.equal(doctorPayload.ok, true);
    assert.match(runCli(["build", "--root", projectDir], runtimePm), /Built/);

    const invalidPortErr = runCliExpectFail(["ui", "--root", projectDir, "--port", "99999"], runtimePm);
    assert.match(invalidPortErr, /Invalid port: 99999/);

    const uiLoadErr = runCliExpectFail(["ui", "--root", projectDir], runtimePm);
    assert.match(uiLoadErr, /server\.mjs must not be loaded by pure CLI commands/);
  });
});

test("formatListenError returns friendly degraded guidance for restricted port errors", () => {
  const epermMsg = formatListenError(Object.assign(new Error("listen EPERM"), { code: "EPERM" }), 4173);
  assert.match(epermMsg, /127\.0\.0\.1:4173/);
  assert.match(epermMsg, /EPERM/);
  assert.match(epermMsg, /slim-pm list/);
  assert.match(epermMsg, /slim-pm next/);
  assert.match(epermMsg, /slim-pm doctor/);
  assert.match(epermMsg, /ssh -L 4173:127\.0\.0\.1:4173/);

  const privilegedMsg = formatListenError(Object.assign(new Error("listen EACCES"), { code: "EACCES" }), 80);
  assert.match(privilegedMsg, /EACCES/);
  assert.match(privilegedMsg, /elevated privileges/);
  assert.match(privilegedMsg, /--port 4173/);
  assert.match(privilegedMsg, /ssh -L 80:127\.0\.0\.1:80/);

  const unprivilegedEacces = formatListenError(Object.assign(new Error("listen EACCES"), { code: "EACCES" }), 4173);
  assert.match(unprivilegedEacces, /EACCES/);
  assert.equal(unprivilegedEacces.includes("elevated privileges"), false);

  const addrNotAvail = formatListenError(Object.assign(new Error("listen EADDRNOTAVAIL"), { code: "EADDRNOTAVAIL" }), 0);
  assert.match(addrNotAvail, /EADDRNOTAVAIL/);
  assert.match(addrNotAvail, /ssh -L 4173:127\.0\.0\.1:4173/);

  assert.equal(
    formatListenError(Object.assign(new Error("in use"), { code: "EADDRINUSE" }), 4173),
    "Port 4173 is already in use. Try --port 4174."
  );
  assert.equal(
    formatListenError(Object.assign(new Error("in use"), { code: "EADDRINUSE" }), 65535),
    "Port 65535 is already in use."
  );
  assert.equal(formatListenError(new Error("boom"), 4173), "boom");
});

test("ui server exits cleanly with degraded hint when listen emits EPERM or EACCES", () => {
  withTempDir((tmp) => {
    runCli(["init", "--root", tmp, "--project", "Restricted Port Test"]);
    const serverUrl = pathToFileURL(path.join(REPO_ROOT, "scripts", "lib", "server.mjs")).href;
    const pathsUrl = pathToFileURL(path.join(REPO_ROOT, "scripts", "lib", "fs-paths.mjs")).href;

    for (const code of ["EPERM", "EACCES"]) {
      const script = [
        'import http from "node:http";',
        `import { startUiServer } from ${JSON.stringify(serverUrl)};`,
        `import { resolvePaths } from ${JSON.stringify(pathsUrl)};`,
        "http.Server.prototype.listen = function () {",
        `  const err = Object.assign(new Error("listen ${code}: operation not permitted"), { code: ${JSON.stringify(code)} });`,
        '  queueMicrotask(() => this.emit("error", err));',
        "  return this;",
        "};",
        `startUiServer(resolvePaths({ root: ${JSON.stringify(tmp)} }), 4173, false, "auto");`
      ].join("\n");

      let failed = null;
      try {
        execFileSync(process.execPath, ["--input-type=module", "-e", script], {
          cwd: REPO_ROOT,
          encoding: "utf8"
        });
      } catch (err) {
        failed = err;
      }
      assert.ok(failed, `Expected startUiServer to exit non-zero on ${code}`);
      assert.equal(failed.status, 1);
      const stderr = String(failed.stderr || "");
      assert.match(stderr, /\[slim-pm\] Error:/);
      assert.match(stderr, new RegExp(code));
      assert.match(stderr, /slim-pm list/);
      assert.match(stderr, /slim-pm next/);
      assert.match(stderr, /slim-pm doctor/);
      assert.match(stderr, /ssh -L 4173:127\.0\.0\.1:4173/);
      assert.equal(stderr.includes("Unhandled 'error' event"), false);
    }
  });
});

test("detectDefaultCliPrefix follows local bin > global PATH > npx fallback precedence", () => {
  withTempDir((tmp) => {
    const projectDir = path.join(tmp, "project");
    const globalBin = path.join(tmp, "global-bin");
    const npxCacheBin = path.join(tmp, "npm-cache", "_npx", "abc123", "node_modules", ".bin");
    const localBin = path.join(projectDir, "node_modules", ".bin");
    const delim = process.platform === "win32" ? ";" : ":";
    fs.mkdirSync(projectDir, { recursive: true });
    fs.mkdirSync(globalBin, { recursive: true });
    fs.mkdirSync(npxCacheBin, { recursive: true });

    const binName = process.platform === "win32" ? "slim-pm.cmd" : "slim-pm";
    const writeBin = (dir) => {
      const target = path.join(dir, binName);
      fs.writeFileSync(target, "#!/bin/sh\n", "utf8");
      if (process.platform !== "win32") fs.chmodSync(target, 0o755);
    };

    // Neither local nor global -> npx fallback
    assert.equal(detectDefaultCliPrefix(projectDir, globalBin, process.platform), "npx slim-pm");

    // Transient npx cache bin on PATH must NOT be misclassified as global install
    writeBin(npxCacheBin);
    assert.equal(detectDefaultCliPrefix(projectDir, [npxCacheBin, globalBin].join(delim), process.platform), "npx slim-pm");

    // Global on PATH (even when npx cache precedes it) -> slim-pm
    writeBin(globalBin);
    assert.equal(detectDefaultCliPrefix(projectDir, [npxCacheBin, globalBin].join(delim), process.platform), "slim-pm");

    // Both local bin and global/npx on PATH -> project-local bin wins
    fs.mkdirSync(localBin, { recursive: true });
    writeBin(localBin);
    assert.equal(
      detectDefaultCliPrefix(projectDir, [npxCacheBin, globalBin].join(delim), process.platform),
      "./node_modules/.bin/slim-pm"
    );
  });
});

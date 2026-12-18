import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fail } from "./util.mjs";
import { RESOURCES_DIR, pathIsInside } from "./fs-paths.mjs";
import { checkExpectedVersion, loadData, buildTree, serializeNextPayload } from "./tasks-core.mjs";
import { listProjectDocs, appendDecision, readSafeProjectDoc } from "./docs.mjs";
import { buildMarkmap, applySetStatus, applySetNote, applyAddTask, applyEditTask, applyRemoveTask, applySplitTask } from "./tasks-ops.mjs";
import { installSkill, normalizeInstallRequest } from "./install.mjs";

const MAX_JSON_BYTES = 64 * 1024;
const UI_ASSET_PREFIX = "/assets/ui/";
const UI_ASSET_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png"
};

function readUiAsset(rawPath) {
  const segments = rawPath.slice(UI_ASSET_PREFIX.length).split("/");
  if (segments.some((part) => !/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(part) || part.endsWith("."))) return null;

  const extension = path.extname(segments.at(-1));
  if (!Object.hasOwn(UI_ASSET_TYPES, extension)) return null;

  try {
    const assetRoot = path.join(fs.realpathSync(RESOURCES_DIR), "ui");
    if (path.relative(assetRoot, fs.realpathSync(assetRoot)) !== "") return null;
    const candidate = path.join(assetRoot, ...segments);
    if (!pathIsInside(assetRoot, candidate)) return null;

    const realFile = fs.realpathSync(candidate);
    if (!pathIsInside(assetRoot, realFile) || path.extname(realFile) !== extension) return null;
    if (!fs.statSync(realFile).isFile()) return null;
    return { content: fs.readFileSync(realFile), type: UI_ASSET_TYPES[extension] };
  } catch (err) {
    if (["ENOENT", "ENOTDIR", "EACCES", "EPERM", "ELOOP"].includes(err.code)) return null;
    throw err;
  }
}

function serializeTreeForApi(data, tree) {
  function mapNode(node) {
    return {
      id: node.id,
      parent: node.parent,
      title: node.title,
      priority: node.priority,
      dependsOn: node.dependsOn,
      tags: node.tags,
      doc: node.doc,
      isReady: node.isReady,
      status: node.status,
      computedStatus: node.computedStatus,
      isParent: node.isParent,
      doneCount: node.doneCount,
      totalCount: node.totalCount,
      note: node.note,
      ...(node.assignee ? { assignee: node.assignee } : {}),
      fold: node.fold,
      children: node.children.map(mapNode)
    };
  }
  return {
    project: data.project,
    updatedAt: data.updatedAt,
    projectDone: tree.projectDone,
    projectTotal: tree.projectTotal,
    allTags: tree.allTags,
    counts: tree.counts,
    roots: tree.roots.map(mapNode)
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_JSON_BYTES) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON body."));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function detectImageContentType(buf, fileName = "") {
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png";
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (fileName.endsWith(".svg")) {
    return "image/svg+xml; charset=utf-8";
  }
  return "application/octet-stream";
}

const VALID_CLI_PREFIXES = new Set(["./node_modules/.bin/slim-pm", "slim-pm", "npx slim-pm"]);

function hasCliBin(dir, platform) {
  const candidates = platform === "win32" ? ["slim-pm.cmd", "slim-pm.exe", "slim-pm.ps1", "slim-pm"] : ["slim-pm"];
  for (const name of candidates) {
    const filePath = path.join(dir, name);
    try {
      if (!fs.statSync(filePath).isFile()) continue;
      if (platform !== "win32") fs.accessSync(filePath, fs.constants.X_OK);
      return true;
    } catch {
      // Ignore missing, broken, or non-executable entries.
    }
  }
  return false;
}

function isTransientRunnerBinDir(dir) {
  const normalized = String(dir || "").replace(/\\/g, "/").toLowerCase();
  return (
    /(?:^|\/)_npx(?:\/|$)/.test(normalized) ||
    (/(?:^|\/)dlx(?:\/|$)/.test(normalized) && normalized.endsWith("/node_modules/.bin"))
  );
}

export function detectDefaultCliPrefix(rootDir, envPath = process.env.PATH, platform = process.platform) {
  if (rootDir && hasCliBin(path.join(rootDir, "node_modules", ".bin"), platform)) {
    return "./node_modules/.bin/slim-pm";
  }
  const delimiter = platform === "win32" ? ";" : ":";
  const pathDirs = String(envPath || "")
    .split(delimiter)
    .map((entry) => entry.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
  for (const dir of pathDirs) {
    if (isTransientRunnerBinDir(dir)) continue;
    if (hasCliBin(dir, platform)) return "slim-pm";
  }
  return "npx slim-pm";
}

function loadUiHtml(defaultLang = "auto", csrfToken = "", defaultCliPrefix = "slim-pm") {
  const uiPath = path.join(RESOURCES_DIR, "ui.html");
  if (!fs.existsSync(uiPath)) {
    return `<!doctype html><html><body style="font-family:system-ui;padding:24px;"><h2>slim-pm</h2><p>Missing UI template: ${uiPath}</p></body></html>`;
  }
  const safeLang = defaultLang === "zh" || defaultLang === "en" ? defaultLang : "auto";
  const safeToken = String(csrfToken || "").replace(/[^a-zA-Z0-9_-]/g, "");
  const safePrefix = VALID_CLI_PREFIXES.has(defaultCliPrefix) ? defaultCliPrefix : "slim-pm";
  return fs
    .readFileSync(uiPath, "utf8")
    .replace(/data-default-lang="[^"]*"/, `data-default-lang="${safeLang}"`)
    .replace(/data-csrf="[^"]*"/, `data-csrf="${safeToken}"`)
    .replace(/data-cli-prefix="[^"]*"/, `data-cli-prefix="${safePrefix}"`);
}

function assertSafePostRequest(req, expectedToken, expectedPort) {
  const contentType = String(req.headers["content-type"] || "").trim().toLowerCase();
  if (!contentType.startsWith("application/json")) {
    const err = new Error("Forbidden: Content-Type must be application/json.");
    err.statusCode = 403;
    throw err;
  }
  const reqHost = String(req.headers.host || "").trim().toLowerCase();
  const allowedHosts = new Set([`127.0.0.1:${expectedPort}`, `localhost:${expectedPort}`]);
  if (!allowedHosts.has(reqHost)) {
    const err = new Error("Forbidden: invalid Host header.");
    err.statusCode = 403;
    throw err;
  }
  if (req.headers.origin !== undefined) {
    let originUrl;
    try {
      originUrl = new URL(String(req.headers.origin));
    } catch {
      const err = new Error("Forbidden: cross-origin request rejected.");
      err.statusCode = 403;
      throw err;
    }
    const isLocalHost = originUrl.hostname === "127.0.0.1" || originUrl.hostname === "localhost";
    const isHttp = originUrl.protocol === "http:" || originUrl.protocol === "https:";
    if (!isHttp || !isLocalHost || originUrl.host.toLowerCase() !== reqHost) {
      const err = new Error("Forbidden: cross-origin request rejected.");
      err.statusCode = 403;
      throw err;
    }
  }
  if (req.headers["sec-fetch-site"] !== undefined) {
    const fetchSite = String(req.headers["sec-fetch-site"]).trim().toLowerCase();
    if (fetchSite !== "same-origin" && fetchSite !== "none") {
      const err = new Error("Forbidden: cross-site request rejected.");
      err.statusCode = 403;
      throw err;
    }
  }
  const supplied = String(req.headers["x-slim-pm-token"] || "");
  const expectedBuf = Buffer.from(String(expectedToken || ""), "utf8");
  const suppliedBuf = Buffer.from(supplied, "utf8");
  if (
    expectedBuf.length === 0 ||
    suppliedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    const err = new Error("Forbidden: invalid or missing CSRF token.");
    err.statusCode = 403;
    throw err;
  }
}

export function formatListenError(err, port) {
  const code = err && typeof err === "object" ? err.code : "";
  if (code === "EADDRINUSE") {
    const hint = port < 65535 ? ` Try --port ${port + 1}.` : "";
    return `Port ${port} is already in use.${hint}`;
  }
  if (code === "EPERM" || code === "EACCES" || code === "EADDRNOTAVAIL") {
    const displayPort = port > 0 ? port : 4173;
    const privilegeHint =
      code === "EACCES" && port > 0 && port < 1024
        ? ` Port ${port} requires elevated privileges; try an unprivileged port such as --port 4173.`
        : "";
    return (
      `Unable to start local Web UI on 127.0.0.1:${port} (${code}: local port binding is restricted in this environment).` +
      `${privilegeHint} Other CLI commands are unaffected — use \`slim-pm list\`, \`slim-pm next\`, or \`slim-pm doctor\` directly.` +
      ` In headless or remote environments, run the UI where local ports are allowed or use SSH port forwarding (e.g. \`ssh -L ${displayPort}:127.0.0.1:${displayPort} <host>\`).`
    );
  }
  return err instanceof Error ? err.message : String(err);
}

export function startUiServer(paths, port = 4173, allowFallback = false, defaultLang = "auto") {
  const requestedPort = port;
  let currentPort = port;
  const maxFallbackPort = Math.min(65535, port + 20);
  const csrfToken = crypto.randomBytes(24).toString("hex");
  const installPreviews = new Map();
  const decisionPreviews = new Map();
  const removeExpiredPreviews = (previews) => {
    const now = Date.now();
    for (const [id, preview] of previews) {
      if (preview.expiresAt <= now) previews.delete(id);
    }
  };
  const routes = {
    "GET /": (_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(loadUiHtml(defaultLang, csrfToken, detectDefaultCliPrefix(paths.rootDir)));
    },
    "GET /assets/ui/*": (_req, res, _reqUrl, rawPath) => {
      if (!rawPath.startsWith(UI_ASSET_PREFIX)) {
        sendJson(res, 404, { error: "Not found" });
        return;
      }
      const asset = readUiAsset(rawPath);
      if (!asset) {
        sendJson(res, 404, { error: "Not found" });
        return;
      }
      res.writeHead(200, {
        "Content-Type": asset.type,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      });
      res.end(asset.content);
    },
    "GET /assets/logo": (_req, res) => {
      for (const name of ["logo.png", "logo.svg"]) {
        const logoPath = path.join(RESOURCES_DIR, name);
        if (fs.existsSync(logoPath) && fs.statSync(logoPath).isFile()) {
          const buf = fs.readFileSync(logoPath);
          res.writeHead(200, {
            "Content-Type": detectImageContentType(buf, name),
            "Cache-Control": "public, max-age=3600"
          });
          res.end(buf);
          return;
        }
      }
      sendJson(res, 404, { error: "Logo not found" });
    },
    "GET /api/docs": (_req, res) => {
      sendJson(res, 200, listProjectDocs(paths));
    },
    "GET /api/doc": (_req, res, reqUrl) => {
      const fileParam = reqUrl.searchParams.get("file");
      sendJson(res, 200, readSafeProjectDoc(paths, fileParam));
    },
    "GET /api/tasks": (_req, res) => {
      const data = loadData(paths);
      sendJson(res, 200, serializeTreeForApi(data, buildTree(data)));
    },
    "GET /api/next": (_req, res) => {
      const data = loadData(paths);
      sendJson(res, 200, serializeNextPayload(buildTree(data)));
    },
    "POST /api/install/preview": async (req, res) => {
      const body = await readJsonBody(req);
      const install = normalizeInstallRequest(body);
      const summary = await installSkill(paths, { ...install, "dry-run": true });
      removeExpiredPreviews(installPreviews);
      const previewId = crypto.randomBytes(18).toString("hex");
      installPreviews.set(previewId, { request: install, expiresAt: Date.now() + 5 * 60 * 1000 });
      sendJson(res, 200, { previewId, ...summary });
    },
    "POST /api/install/apply": async (req, res) => {
      const body = await readJsonBody(req);
      const install = normalizeInstallRequest(body);
      removeExpiredPreviews(installPreviews);
      const previewId = String(body.previewId || "");
      const preview = installPreviews.get(previewId);
      if (!preview || JSON.stringify(preview.request) !== JSON.stringify(install)) {
        const err = new Error("Install preview is missing, expired, or no longer matches these options.");
        err.statusCode = 409;
        throw err;
      }
      installPreviews.delete(previewId);
      const summary = await installSkill(paths, { ...install, "dry-run": false });
      sendJson(res, 200, summary);
    },
    "POST /api/decision/preview": async (req, res) => {
      const body = await readJsonBody(req);
      const data = loadData(paths);
      const preview = appendDecision(paths, data, body, { preview: true });
      removeExpiredPreviews(decisionPreviews);
      const previewId = crypto.randomBytes(18).toString("hex");
      decisionPreviews.set(previewId, { body, markdown: preview.markdown, expiresAt: Date.now() + 5 * 60 * 1000 });
      sendJson(res, 200, { previewId, ...preview });
    },
    "POST /api/decision": async (req, res) => {
      const body = await readJsonBody(req);
      removeExpiredPreviews(decisionPreviews);
      const previewId = String(body.previewId || "");
      const preview = decisionPreviews.get(previewId);
      if (!preview) {
        const err = new Error("Decision preview is missing or expired; preview the entry again.");
        err.statusCode = 409;
        throw err;
      }
      const data = loadData(paths);
      const saved = appendDecision(paths, data, preview.body, { expectedMarkdown: preview.markdown });
      decisionPreviews.delete(previewId);
      sendJson(res, 200, saved);
    },
    "POST /api/build": (_req, res) => {
      const data = loadData(paths);
      sendJson(res, 200, serializeTreeForApi(data, buildMarkmap(paths, data)));
    },
    "POST /api/set": async (req, res) => {
      const body = await readJsonBody(req);
      const data = loadData(paths);
      checkExpectedVersion(data, body.expectedUpdatedAt);
      const tree = applySetStatus(paths, data, body.id, body.status, body.note, body.priority, body.depends, body.assignee);
      sendJson(res, 200, serializeTreeForApi(data, tree));
    },
    "POST /api/note": async (req, res) => {
      const body = await readJsonBody(req);
      const data = loadData(paths);
      checkExpectedVersion(data, body.expectedUpdatedAt);
      sendJson(res, 200, serializeTreeForApi(data, applySetNote(paths, data, body.id, body.note)));
    },
    "POST /api/add": async (req, res) => {
      const body = await readJsonBody(req);
      const data = loadData(paths);
      checkExpectedVersion(data, body.expectedUpdatedAt);
      const { tree } = applyAddTask(paths, data, body.parent, body.title, {
        id: body.id,
        status: body.status,
        priority: body.priority,
        depends: body.depends,
        tags: body.tags,
        doc: body.doc,
        note: body.note,
        assignee: body.assignee,
        fold: Boolean(body.fold)
      });
      sendJson(res, 200, serializeTreeForApi(data, tree));
    },
    "POST /api/edit": async (req, res) => {
      const body = await readJsonBody(req);
      const data = loadData(paths);
      checkExpectedVersion(data, body.expectedUpdatedAt);
      const tree = applyEditTask(paths, data, body.id, {
        title: body.title,
        status: body.status,
        priority: body.priority,
        depends: body.depends,
        tags: body.tags,
        doc: body.doc,
        note: body.note,
        assignee: body.assignee,
        fold: body.fold
      });
      sendJson(res, 200, serializeTreeForApi(data, tree));
    },
    "POST /api/remove": async (req, res) => {
      const body = await readJsonBody(req);
      const data = loadData(paths);
      checkExpectedVersion(data, body.expectedUpdatedAt);
      const { tree } = applyRemoveTask(paths, data, body.id, { force: Boolean(body.force) });
      sendJson(res, 200, serializeTreeForApi(data, tree));
    },
    "POST /api/split": async (req, res) => {
      const body = await readJsonBody(req);
      const data = loadData(paths);
      checkExpectedVersion(data, body.expectedUpdatedAt);
      const titles = Array.isArray(body.titles) ? body.titles : [];
      sendJson(res, 200, serializeTreeForApi(data, applySplitTask(paths, data, body.id, titles).tree));
    }
  };

  const server = http.createServer(async (req, res) => {
    const addr = server.address();
    const actualPort = typeof addr === "object" && addr && addr.port ? addr.port : currentPort;
    try {
      const requestTarget = req.url || "/";
      const rawPath = requestTarget.split("?", 1)[0];
      const reqUrl = new URL(requestTarget, `http://127.0.0.1:${actualPort}`);
      if (req.method === "POST" && reqUrl.pathname.startsWith("/api/")) {
        assertSafePostRequest(req, csrfToken, actualPort);
      }
      const isUiAsset = req.method === "GET" && rawPath.startsWith(UI_ASSET_PREFIX);
      const routeKey = isUiAsset ? "GET /assets/ui/*" : `${req.method} ${reqUrl.pathname}`;
      if (Object.hasOwn(routes, routeKey)) {
        await routes[routeKey](req, res, reqUrl, rawPath);
        return;
      }
      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const status = err && Number.isInteger(err.statusCode) ? err.statusCode : 400;
      sendJson(res, status, {
        error: err instanceof Error ? err.message : String(err),
        ...(err && err.currentUpdatedAt !== undefined ? { currentUpdatedAt: err.currentUpdatedAt } : {})
      });
    }
  });

  server.on("error", (err) => {
    if (err && err.code === "EADDRINUSE") {
      if (allowFallback && currentPort > 0 && currentPort < maxFallbackPort) {
        currentPort += 1;
        server.listen(currentPort, "127.0.0.1");
        return;
      }
    }
    fail(formatListenError(err, currentPort));
  });

  server.on("listening", () => {
    const addr = server.address();
    const actualPort = typeof addr === "object" && addr ? addr.port : currentPort;
    if (allowFallback && actualPort !== requestedPort) {
      console.log(`[slim-pm] Port ${requestedPort} is in use; using http://127.0.0.1:${actualPort} instead.`);
    }
    console.log(`[slim-pm] Local console running at http://127.0.0.1:${actualPort}`);
    console.log("[slim-pm] Press Ctrl+C to stop.");
  });

  server.listen(currentPort, "127.0.0.1");
}

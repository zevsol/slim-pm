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

function filesUnder(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) return filesUnder(target);
    return entry.isFile() ? [target] : [];
  });
}

function writeTasks(rootDir, data) {
  fs.writeFileSync(path.join(rootDir, "docs", "project", "tasks.json"), JSON.stringify(data, null, 2) + "\n", "utf8");
}

async function withUiServer(tmp, fn, script = PM_SCRIPT) {
  const child = spawn(process.execPath, [script, "ui", "--root", tmp, "--port", "0"], {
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

export {
  REPO_ROOT,
  PM_SCRIPT,
  PKG_VERSION,
  withTempDir,
  withTempDirAsync,
  runCli,
  runCliJson,
  runCliExpectFail,
  runCliCapture,
  readTasks,
  writeTasks,
  withUiServer,
  filesUnder,
};

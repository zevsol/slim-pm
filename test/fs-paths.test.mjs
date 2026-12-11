import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { writeFileAtomic } from "../scripts/lib/fs-paths.mjs";
import { withTempDir, withTempDirAsync } from "./helpers.mjs";

test("atomic write preserves the target and cleans up after a failed rename", () => {
  withTempDir((tmp) => {
    const target = path.join(tmp, "target");
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, "original"), "keep");

    assert.throws(() => writeFileAtomic(target, "replacement"));
    assert.deepEqual(fs.readdirSync(tmp), ["target"]);
    assert.equal(fs.readFileSync(path.join(target, "original"), "utf8"), "keep");
  });
});

test("atomic write closes and cleans up after a failed temporary write", (t) => {
  withTempDir((tmp) => {
    const target = path.join(tmp, "target");
    fs.writeFileSync(target, "original");
    const failure = Object.assign(new Error("Simulated full disk"), { code: "ENOSPC" });
    const write = t.mock.method(fs, "writeFileSync", () => { throw failure; });

    try {
      assert.throws(() => writeFileAtomic(target, "replacement"), (error) => error === failure);
      assert.deepEqual(fs.readdirSync(tmp), ["target"]);
      assert.equal(fs.readFileSync(target, "utf8"), "original");
    } finally {
      write.mock.restore();
    }
  });
});

test("Windows atomic rename retries transient failures and cleans up on exhaustion", { skip: process.platform !== "win32" }, (t) => {
  withTempDir((tmp) => {
    const target = path.join(tmp, "target");
    const failure = Object.assign(new Error("Simulated sharing violation"), { code: "EPERM" });
    const renameSync = fs.renameSync;
    let attempts = 0;
    let recover = true;
    const rename = t.mock.method(fs, "renameSync", (source, destination) => {
      attempts += 1;
      if (!recover || attempts <= 2) throw failure;
      renameSync(source, destination);
    });

    try {
      writeFileAtomic(target, Buffer.from("first replacement"));
      assert.equal(attempts, 3);
      assert.equal(fs.readFileSync(target, "utf8"), "first replacement");

      recover = false;
      attempts = 0;
      assert.throws(() => writeFileAtomic(target, "second replacement"), (error) => error === failure);
      assert.equal(attempts, 4);
      assert.equal(fs.readFileSync(target, "utf8"), "first replacement");
      assert.deepEqual(fs.readdirSync(tmp), ["target"]);
    } finally {
      rename.mock.restore();
    }
  });
});

test("concurrent atomic writers leave a complete file and no temporary files", async () => {
  await withTempDirAsync(async (tmp) => {
    const target = path.join(tmp, "target");
    const moduleUrl = new URL("../scripts/lib/fs-paths.mjs", import.meta.url);
    const source = `
      import { writeFileAtomic } from ${JSON.stringify(moduleUrl.href)};
      const [, target, marker] = process.argv;
      for (let i = 0; i < 20; i += 1) writeFileAtomic(target, marker.repeat(65536));
    `;
    const run = promisify(execFile);
    const results = await Promise.allSettled(["a", "b"].map((marker) =>
      run(process.execPath, ["--input-type=module", "--eval", source, "--", target, marker])
    ));
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
    }

    const content = fs.readFileSync(target, "utf8");
    assert.ok(content === "a".repeat(65536) || content === "b".repeat(65536));
    assert.deepEqual(fs.readdirSync(tmp), ["target"]);
  });
});

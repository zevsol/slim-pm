#!/usr/bin/env node
const MIN_NODE_MAJOR = 18;
const rawNodeVersion = (process.versions && process.versions.node) || "";
const majorPart = rawNodeVersion.split(".")[0];
const nodeMajor = /^\d+$/.test(majorPart) ? Number(majorPart) : NaN;

if (!Number.isFinite(nodeMajor) || nodeMajor < MIN_NODE_MAJOR) {
  console.error(
    `[slim-pm] Error: Node.js >= ${MIN_NODE_MAJOR} is required (current: ${rawNodeVersion ? `v${rawNodeVersion}` : "unknown"}). Please install or upgrade Node.js 18+ (https://nodejs.org/) and retry.`
  );
  process.exit(1);
}

import("./lib/cli.mjs")
  .then(({ main }) => main())
  .catch((err) => {
    console.error(`[slim-pm] Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });

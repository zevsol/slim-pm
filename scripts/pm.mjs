#!/usr/bin/env node
import { main } from "./lib/cli.mjs";
import { fail } from "./lib/util.mjs";

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));

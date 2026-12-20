#!/usr/bin/env node

import module from "node:module";

// Repeat runs reuse V8's compiled code for the bundle instead of recompiling it
module.enableCompileCache?.();

await import("../dist/cli.js");

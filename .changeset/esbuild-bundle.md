---
"glob-concat-cli": patch
---

Start the `glob-concat` bin faster: it now runs a single file bundled with esbuild & turns on Node's module compile cache, so repeat runs skip recompiling. `--help` drops from ~78 ms to ~57 ms. The library entry (`index.js`) is unchanged.

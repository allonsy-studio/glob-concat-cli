---
"@allons-y/glob-concat": major
---

Replace `yargs`, `chalk` & `fast-glob` with Node built-ins (`util.parseArgs`, `util.styleText` & `fs.promises.glob`), roughly halving start-up time: `--help` drops from ~78 ms to ~35 ms. `concat-with-sourcemaps` is now the only runtime dependency.

The core CLI flags & output are unchanged: `files`/`-f`, `-o`/`--output`, `--allowEmpty`/`--ae`, `--sourcemap`/`--map` (including `--no-sourcemap` & `--map false`), `--help` & `--version`.

**Breaking:** fast-glob options are no longer passed through. Only `ignore`, `absolute`, `unique` & `cwd` are supported, in the API & as CLI flags. The CLI warns about & ignores the others (`--dot`, `--deep`, `--caseSensitiveMatch`, `--extglob`, …). `fs.glob` doesn't match dotfiles with `*`, so name them explicitly (for example `.*.css`).

---
"glob-concat-cli": patch
---

This is the last release published as `glob-concat-cli`: the package is moving to `@allons-y/glob-concat`, which has the same command, options & API. Concatenating files now emits a one-time `DeprecationWarning` (code `GLOB_CONCAT_CLI_MOVED`) on stderr. Run `npx glob-concat-cli@3 migrate` to swap the dependency in `package.json` & rewrite imports, then reinstall. See [MIGRATION.md](https://github.com/allonsy-studio/glob-concat-cli/blob/main/MIGRATION.md) for details & the manual steps.

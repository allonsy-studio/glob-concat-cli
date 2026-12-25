# Moving to @allons-y/glob-concat

`glob-concat-cli` is now published as [`@allons-y/glob-concat`](https://www.npmjs.com/package/@allons-y/glob-concat). Version 3.0.0 is the last release under the old name: it works the same as `@allons-y/glob-concat@3.0.0`, but it prints a deprecation warning & gets no further updates.

The `glob-concat` command, its options & the API are the same in both packages. Only the package name changes.

## Migrate automatically

From the project root, run:

```sh
npx glob-concat-cli@3 migrate
```

Keep the `@3`: without it, a project that still has 2.x installed runs that version, which has no `migrate` command & exits without changing anything.

Then run your package manager's install command (`npm install`, `yarn`, or `pnpm install`) to update the lockfile.

The command:

1. Replaces `glob-concat-cli` with `@allons-y/glob-concat` (`^3.0.0`) in `package.json`, in the same field (`dependencies`, `devDependencies`, `optionalDependencies` or `peerDependencies`). If `@allons-y/glob-concat` is already listed, it keeps that range & removes the old entry.
2. Points `npx`, `yarn dlx` & `npm exec` calls in `scripts` at the new name, dropping any version pin such as `@2`, since the new package starts at 3.0.0. Scripts that call the `glob-concat` command need no change.
3. Rewrites module specifiers in `import`, `import()`, `require()`, `require.resolve()`, `declare module` & Jest or Vitest mocks (`mock`, `unmock`, `doMock`, `requireActual`, `importActual`) in `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.mts`, `.cts` & `.tsx` files. It skips `node_modules`, `.git`, `dist`, `build` & `coverage`.

It edits only those entries, so the rest of `package.json` keeps its formatting & line endings.

Options:

| Option        | Description                                            |
| ------------- | ------------------------------------------------------ |
| `--dry-run`   | List the files that would change without writing them. |
| `--cwd <dir>` | Run in another directory. Defaults to the current one. |

In a monorepo, run it in each package that depends on `glob-concat-cli`. It skips any subdirectory with its own `package.json`, so a run at the root updates only the root package.

## Migrate by hand

1. Swap the dependency:

   ```sh
   npm uninstall glob-concat-cli
   npm install --save-dev @allons-y/glob-concat
   ```

   With Yarn:

   ```sh
   yarn remove glob-concat-cli
   yarn add --dev @allons-y/glob-concat
   ```

2. Replace `glob-concat-cli` with `@allons-y/glob-concat` wherever you import it:

   ```js
   import globConcat from "@allons-y/glob-concat";
   ```

## The deprecation warning

`glob-concat-cli@3.0.0` emits a Node `DeprecationWarning` (code `GLOB_CONCAT_CLI_MOVED`) the first time it concatenates files in a process. It goes to stderr, so piped output is unaffected. To silence it until you migrate, run Node with `--no-deprecation`, for example `NODE_OPTIONS=--no-deprecation`.

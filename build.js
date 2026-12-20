import { build } from "esbuild";

await build({
	entryPoints: ["cli.js"],
	outfile: "dist/cli.js",
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node24",
	minify: true,
	legalComments: "eof",
	// Bundled CommonJS dependencies call require() for Node built-ins, which ESM output lacks
	banner: {
		js: `import { createRequire as __createRequire } from "node:module";
const require = __createRequire(import.meta.url);`,
	},
});

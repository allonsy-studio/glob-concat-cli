---
"@allons-y/glob-concat": patch
---

The CLI no longer builds a sourcemap when it writes to stdout, where the map was never printed. 400 files to stdout go from ~138 ms to ~111 ms. Runs with `-o` still write the `.map` file, & the library API is unchanged.

---
"@allons-y/glob-concat": patch
---

Read the matched files in parallel instead of one at a time. Output order is unchanged: files are still concatenated in match order. 400 files without a sourcemap go from ~110 ms to ~98 ms.

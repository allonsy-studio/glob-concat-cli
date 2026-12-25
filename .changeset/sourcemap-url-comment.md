---
"@allons-y/glob-concat": patch
---

When a sourcemap is written next to the output file, the output now ends with a `sourceMappingURL` comment pointing at it (`/*# sourceMappingURL=out.css.map */` for CSS, `//# sourceMappingURL=out.js.map` for JS & TS), so browsers & devtools can find the map. Formats without a comment syntax, such as Markdown, are left unchanged.

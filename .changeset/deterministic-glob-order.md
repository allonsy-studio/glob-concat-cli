---
"@allons-y/glob-concat": patch
---

Concatenate files in a stable order. Matches are now grouped in the order the patterns were given & sorted within each pattern, instead of following the filesystem's directory-read order, which could differ between platforms & runs and reorder CSS. A file matched by more than one pattern keeps its first position, & negative (`!`) patterns still apply to every pattern.

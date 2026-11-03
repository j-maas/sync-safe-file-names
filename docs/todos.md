- [ ] Add recommended replacements
- [ ] Add regex replacement
- [ ] Migrate old settings
- [ ] Fix dangers

## Dangers

1. Cascading replacement bomb (exponential blowup)
   [a]>aa
   [a]>aa
   [a]>aa
   ...
   Each rule doubles every a in the result. With 30 such rules and a filename containing one a, you get 2³⁰ characters of a. No current defense — the rename loop just runs replace() 30
   times. A vault could ship data.json with this and freeze Obsidian on first file rename.

2. Empty / dot-only basename
   Rules like [.]> or [a-zA-Z0-9]> can collapse a basename to "". Then extractNamesFromAbstractFile produces ${safeBaseName}.${extension} = .md, which is a hidden file on macOS/Linux.
   Combine with deletion of . itself and you can get "" for the whole filename. Obsidian's rename API may accept or reject; behavior is undefined.

3. Path-separator injection (if user opts out of defaults)
   The defaults map / and \ to -. If a user removes that rule and adds [x]>../../etc/passwd, then safeName contains /. getSafePath does newPath.push(safeName) then join("/") — Obsidian's renameFile receives
   folder/../../etc/passwd and would either reject it or navigate up. Likely rejected, but worth verifying.

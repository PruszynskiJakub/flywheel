# 05: The repo is added to a `config.yaml` that is there

**What to build:** On a machine that has a config, `flywheel init` adds the repo to it by itself. Comments and layout stay as they are, and the preview shows the change as a diff. A file whose shape it cannot edit safely is left alone, the rest is still done, and the lines to add are printed.

**User stories:** 13, 14.

**Blocked by:** 01.

**Status:** ready-for-agent

- [ ] The edit handles a file without `repos`, `repos: []`, `repos:` with nothing after it, and a list with one `- ` entry per repo at any indentation. In each, every line that was there stays the same but for the one that has to change (`repos: []`), with comments before, in, after and behind the list, and with other keys after it.
- [ ] Before anything is written the new text is parsed, and must equal the old config plus exactly this repo at the end of `repos`.
- [ ] For another shape, such as `repos` in one line with entries, or when that comparison fails, the file stays byte for byte the same, the preview says so, the label and the PR are still made, the lines to add are printed at the end, and the exit code is 1.
- [ ] The new file replaces the old one in one step. Its permissions stay. When `config.yaml` is a link, the link stays and the file it points to has the entry.
- [ ] When the file has changed since the preview, or has appeared since then, nothing is written to it, and the command says to run it again, with exit code 1.
- [ ] The whole way with flags on a machine with a config ends with the entry in the file and exit code 0.

**Notes**

- The edit is a pure rule on text, and seam 2 covers its shapes: also a file without a newline at its end, one with Windows line ends, and paths that need quotes. Seam 1 covers the replacement, the link, the permissions and the change after the preview, which the stand-in for `gh` can make when it is asked for the PR.

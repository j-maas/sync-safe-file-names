# Agent instructions

Obsidian plugin that renames files to sync-safe names. TypeScript, bundled with esbuild, tested with Jest.

## Commands

| Command | Purpose |
|---|---|
| `npm run build` | Typecheck (`tsc`) and produce a production `main.js` |
| `npm run dev` | esbuild in watch mode (dev build with sourcemaps) |
| `npm test` | Run Jest unit tests |
| `npm run lint` | ESLint |

Run `npx tsc -noEmit -skipLibCheck` and `npm test` before handing work over.

## Publishing

To publish a release, follow [PUBLISHING.md](PUBLISHING.md). Pushing commits and tags is outward-facing, so confirm with the user before each push.

When preparing a release, also recommend release notes for the draft GitHub release (the last step of PUBLISHING.md):

- Base them on `git log <previous-tag>..HEAD` and the diff, not on commit subjects alone.
- Write for plugin users, not developers: lead with visible behavior changes and fixes. Group internal changes (build, CI, dependencies) into a single short line, or omit them if they have no user-facing effect.
- Structure them into the sections `New` (added or changed behavior) and `Fixed` (bugs and problems resolved), as `##` headings with a bullet list each. Omit a section that would be empty.
- Keep them short: one line per change.
- Say plainly when a release has no user-facing changes.
- Present the draft to the user for approval; do not publish the release yourself.

## Work trees

Agents work in git worktrees under `.claude/worktrees/<name>/`, which live inside the main checkout.

- The **main checkout** (`.obsidian/plugins/sync-safe-file-names/`) is the folder Obsidian loads the plugin from. Never edit source there while working in a worktree.
- Worktrees have no `node_modules` (it is gitignored). Do not run `npm install` in each one. Temporarily symlink the main checkout's folder instead, and remove the link when done:

  ```bash
  ln -s <main-checkout>/node_modules node_modules
  # ... build / test ...
  rm node_modules
  ```

- Never run bare `git stash`; the stash stack is shared with the main checkout and other worktrees.
- Do not commit `main.js`, `data.json` or `node_modules` (all gitignored).

## Testing in Obsidian

Obsidian only sees what is in the main checkout, so a worktree's changes must be deployed there as a build:

1. In the worktree, build: `npx tsc -noEmit -skipLibCheck && node esbuild.config.mjs production`
2. Copy the result into the main checkout: `cp main.js <main-checkout>/main.js`
   (`manifest.json` and `styles.css` only need copying if they changed.)
3. Tell the user to reload the plugin in Obsidian (disable and re-enable it in Settings > Community plugins, or run the "Reload app without saving" command).

Notes:

- Copying `main.js` overwrites whatever build is there, including a dev build from `npm run dev`. If a watcher is running in the main checkout, it will overwrite the copy on its next rebuild.
- Do not touch `data.json` in the main checkout; it holds the user's plugin settings.
- The agent cannot drive Obsidian itself. Describe what to try (for example the command "Insert report of all unsafe file names" in a new note) and let the user verify.
- Pure logic (`safe-name.ts`, `report.ts`, `utils/`) should be covered by Jest tests so most behavior is verified without Obsidian.

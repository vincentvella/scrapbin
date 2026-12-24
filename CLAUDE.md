@AGENTS.md

## Scrapbin decisions

- Stack: Expo SDK 58 (RN 0.88) + expo-router, bun. Desktop later via Basalt (RN 0.88 supported, gets Fast Refresh).
- Local-first: inventory in expo-sqlite on device. No backend, no account. The user supplies their own vision-model API key.
- Basalt has no third-party native modules ported yet, so expo-sqlite (and camera) won't run on desktop as-is. Keep storage behind one small module so desktop can swap it.
- Bundle id: com.vellapps.scrapbin
- No web target: expo-secure-store has no web support. Template web files were removed.
- Layout: `src/lib/` holds logic (`db.ts` storage, `vision.ts` Claude call, `parts.ts` pure helpers, `photos.ts`, `settings.ts`); screens in `src/app/` (tabs: inventory, scan, settings; stack: `scan/[id]` review, `part/[id]` detail).
- Photos are stored as paths relative to the documents folder (iOS moves the container between updates).
- Gate: `bun run test && bun run typecheck && bun run lint`. `expo lint` is broken with eslint 9 here, so lint runs eslint directly.
- Mac app: `desktop/` (Basalt, plain RN) talks over 127.0.0.1 HTTP to `server/server.ts` (bun), which it spawns with a random token. The server reuses `src/lib/db.ts` via `server/sqlite.ts` (bun:sqlite with expo-sqlite's async API) and runs vision through `claude -p` (`server/claude.ts`). Data: ~/Library/Application Support/Scrapbin. The server exits a minute after the app stops pinging.
- `desktop/` imports the phone's plain-RN components and logic from `../src` via `@/`; `desktop/metro.config.js` maps `@/` and forces bare imports from ../src to resolve in desktop/node_modules (one react-native).
- Desktop Metro runs on port 8097 (8096 is another project's). Drive the Mac app by pid (Swift AX tool), never by process name: every Basalt app is named basalt_appkit.
- Mac layout: left `projects-sidebar.tsx` (overview, brainstorm, saved ideas), center panel by selection, right `inventory-drawer.tsx` (hideable; marks the open idea's parts). App loads all parts once; the drawer filters client-side.
- Look: warm near-black (or off-white) neutrals and one copper accent, all from `Colors` in `src/constants/theme.ts` (no hex in screens). No emoji, all-caps labels or pills. Resistors draw their real colour bands (`src/lib/resistor.ts`, `components/resistor-bands.tsx`).
- App icons and splash all come from `python3 scripts/make-icons.py`; never edit the PNGs by hand. iOS layer colors and dark/tinted variants are in `assets/expo.icon/icon.json`.
- Test the Mac app on a copy of the data: launch it with `SCRAPBIN_DATA=<folder>` and the server uses that instead of the real database.
- Work on the Mac UI in a velmux slot with its own Metro (`bunx react-native start --port 8111` in the slot's desktop/) so half-finished code never hot-reloads into the user's running app.
- A slot's Mac app and the user's main app share the one real database (~/Library/Application Support/Scrapbin), and both windows are titled "Scrapbin". Before calling anything data loss, read the db with sqlite3 and check which window (pid) the user is looking at; an old-code window shows stale lists. Close the main app while testing a slot.
- Build guides: `server/guide.ts` has Claude lay an idea's circuit out on a board, checks it with `soldermate` (our own library, on npm) and sends back its problems until it passes. The guide is stored on the idea (`ideas.guide_json`) and dropped when the idea is refined. The Mac app can't draw SVG, so the server turns each step into a PNG with `sips` at `/photos/guides/<idea>/<step>-<light|dark>.png`.
- Parts, boards and guide drawings are fixed in `soldermate` (repo `vincentvella/soldermate`, checked out at `~/Workspace/sprue`), never here. To release it: bump `version` in its package.json and push to main; GitHub tests and publishes it. A few minutes later run `bun add soldermate@latest` here.

This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Drawings come from soldermate, which we own

Every picture of a part, board, device or build step is drawn by [`soldermate`](https://github.com/vincentvella/soldermate), our own npm library (checked out at `~/Workspace/sprue`). To change how something looks, fix a drawing or add a missing part, **change soldermate, then update it here**. Never draw a part in this repo, patch `node_modules` or work around the library.

1. Make the change in the soldermate repo; its README's "Add a component" says which file. Look at it in Storybook (`bun run dev`).
2. Release it: bump `version` in its `package.json` and push to `main`. GitHub tests it and publishes to npm. A published version can't be replaced, so ask before releasing.
3. A few minutes later, run `bun add soldermate@latest` here.

A scan chooses each part's drawing from soldermate's own catalogue (`choicePrompt`), and the choice is saved with the part, so a new kind in soldermate can be chosen as soon as it is updated here. `src/lib/drawing.ts` reads that choice, drops it when an edit contradicts it, and guesses from the wording for parts that have none (typed by hand, or scanned before this). Don't add wording rules there for new kinds.

## Packaging the Mac app

`bun run package` in `desktop/` makes `desktop/build/release/Scrapbin.app`, which needs neither this folder nor Bun. The first run compiles Basalt's engine and is slow. `desktop/package.sh` says how to sign and notarize it for other Macs.

- The server is compiled into one program at `Contents/Resources/server`, with the sync migrations beside it. A file the server reads at run time must be copied there too.
- Identifying parts, ideas and guides still need Claude Code installed on that Mac.
- It uses the same data folder as a development copy, so quit one before opening the other, or set `SCRAPBIN_DATA`.
- It doesn't update itself: package a new one and replace the old.

## The website

`site/` is scrapbin.app: a home page, `/privacy` and `/support`. `bun run site` (`scripts/build-site.ts`) builds it into `site/dist`, with every picture drawn by soldermate. When the app starts sending, storing or deleting something differently, change `site/privacy.html` and its date too. The page counts and errors it sends PostHog come from `site/layout.html`, as `app: 'scrapbin-site'`.

## Anonymous usage counts and error reports

`src/lib/analytics.ts` sends both to PostHog with its own library, under a random ID, from the phone (`src/lib/phone-analytics.ts`) and from the Mac app's React side (`desktop/src/usage.ts`). The Mac's server sends nothing; it only keeps the choice to share (`server/usage.ts`).

- One PostHog project is shared by all our apps, so every event carries `app: 'scrapbin'`. Filter by it.
- Count only what's in `Events`. Never send part names, notes, ids, photos or typed text, and never connect it to the account. `clean` removes the link that opened the app and every error message that isn't one of React Native's own. When what's sent changes, change `site/privacy.html`, `store/app-store.md` and `privacyManifests` in `app.json` too.
- On the Mac, `countRequest` counts a request once the server accepts it, and `countScans` counts scans as they finish.
- It's off, with the setting hidden, unless `EXPO_PUBLIC_POSTHOG_KEY` starts with `phc_`. Set that only for release builds, in `eas.json`'s production profile, so development isn't counted. EAS rejects empty env values there, so the simulator profile says `none`. `EXPO_PUBLIC_POSTHOG_HOST` is only for EU cloud or a local stand-in.
- The policy says IP addresses aren't kept, so "Discard client IP data" must stay on in the PostHog project.
- Phone release builds send PostHog their source maps (`POSTHOG_UPLOAD`, read by `app.config.js`) and fail unless the Mac has run `bunx hog auth login`. Mac builds don't, because Basalt's packager doesn't write any, so the Mac's stack traces are minified. Errors in the Mac's server and native crashes aren't reported.

## Accounts and live sync

Keeps parts, counts, saved ideas and their build guides the same on a person's phone and Mac. Optional, and hidden unless the variables below are set. People see it as their **account**: the Account section in the phone's Settings, and Account in the Mac's sidebar. Say "sync" only in code. Scan photos, unfinished scans, idea drafts and taste stay on each device. Both apps make ideas; build guides are only made on the Mac. Checked by hand on 2026-12-28 with a Clerk development instance and the deployed Worker (`scrapbin-cloud`, from `bunx wrangler deploy -c cloud/wrangler.jsonc`), on a Mac and an iOS simulator, and on 2026-12-29 between the packaged Mac app and a physical iPhone (TestFlight). Since then it has moved to a Clerk production instance (`clerk.scrapbin.vellapps.com`, sign-in by emailed code) and `sync.scrapbin.vellapps.com`; the addresses are in `eas.json` and `cloud/wrangler.jsonc`. Checked there on 2026-12-29, both ways, between the packaged Mac app and a physical iPhone (TestFlight build 2). On 2026-12-31 both moved to scrapbin.app: `clerk.scrapbin.app` and `sync.scrapbin.app`. The old addresses are gone, so builds before 1.0.0 (7) can't sign in or sync. Not yet on Android.

The syncing and browser sign-in come from [`tidesync`](https://github.com/vincentvella/tidesync), our own npm library (checked out at `~/Workspace/tidesync`). Fix or extend them there, not here. Its README explains the rules, such as sending amounts (`by: -2`) and never totals.

- `src/lib/db.ts` is still the inventory both apps read and write, with local number ids. Anything that writes to `parts` or `ideas` must go through `exclusive` and call `dataChanged`. Editing takes the part as it was before the edit, so another device's change isn't undone.
- `src/sync/inventory.ts` keeps the inventory and the synced copy in line. `part_sync` holds each part as it last was in both; what differs from it was changed here and gets sent. It only takes changes in, deletions included, while `live`, because a copy that's still loading looks like deleted parts.
- `src/sync/ideas.ts` does the same for saved ideas, with `idea_sync`. A guide is sent with the version of the idea it was made from, and dropped if the idea has changed since. At first sign-in, saved ideas without an id are matched to the account's by date and text (`meetIdeas`), so a copied or restored inventory doesn't add them twice. SQLite reuses a deleted part's number, so delete parts through `dropPart`, which makes ideas let go of it.
- `src/sync/definition.ts` says what syncs and what each change does. Parts with the same `partKey` are the same part: adding one that exists adds its count. Run `bun run sync:schema` after changing a table, and read "Changing it later" in tidesync's README first.
- The phone signs in on its own screen (`src/app/sign-in.tsx`) with Clerk's library, then swaps Clerk's token for a login of its own through tidesync's `signInWith`. The Mac can't run Clerk's library, so it uses the browser. So does the phone when `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` isn't set, as in local runs. In Clerk, the Native API must be on.
- "Sign out other devices" (tidesync's `signOutOthers`) ends phones' logins. It can't reach the Mac's, which are Clerk's browser sessions, so the button's message says to sign out on each Mac.
- The Account page and the delete warning show the signed-in email address. The Worker looks it up in Clerk (`emailOf`), so it's missing until the device has connected.
- Deleting the account removes the person from Clerk, then their data from the cloud. Every device keeps its parts and is signed out. The Worker needs two secrets, set with `bunx wrangler secret put <name> -c cloud/wrangler.jsonc`: `CLERK_SECRET_KEY`, and `LOGIN_SECRET`, any long random text. Changing `LOGIN_SECRET` signs out every phone.
- Signing in with parts that are already in the account asks whether they're the same parts. Signing out keeps the parts on the device.
- `src/sync/phone.ts` and `server/sync.ts` open it on each device, and `cloud/` is the Cloudflare Worker. On the Mac, sync runs in the server, not in the app.

To run it all locally with made-up people, export these, then start `bun run sign-in:fake`, `bun run cloud`, and either app:

```sh
export EXPO_PUBLIC_SYNC_URL=ws://127.0.0.1:8790/sync EXPO_PUBLIC_SIGN_IN_URL=http://127.0.0.1:8791 EXPO_PUBLIC_SIGN_IN_CLIENT=test
```

To use Clerk instead, add an OAuth application there with **Public** and **Require PKCE** on, and the redirect addresses `scrapbin://signed-in` and `http://127.0.0.1/callback`. Set `EXPO_PUBLIC_SIGN_IN_URL` to its Frontend API address and `EXPO_PUBLIC_SIGN_IN_CLIENT` to its client ID. For the phone's own sign-in screen, turn on Clerk's Native API and set `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`. None of these are secret.

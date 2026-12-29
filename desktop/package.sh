#!/usr/bin/env bash
# Makes desktop/build/release/Scrapbin.app, which needs neither this folder nor Bun.
#
#   bun run package                                              # signed ad hoc, for this Mac only
#   bun run package --sign "Developer ID Application" --notarize # for any Mac; needs BASALT_NOTARY_*
#
# Arguments go to Basalt's package-macos. Sync settings come from eas.json, the same as the phone's release.
set -euo pipefail
cd "$(dirname "$0")"

settings="$(bun -e 'for (const [k, v] of Object.entries(require("../eas.json").build.production.env)) console.log(`${k}=${v}`)')"
while IFS= read -r line; do export "${line?}"; done <<< "$settings"

rm -rf build/server
bun build --compile --env='EXPO_PUBLIC_*' ../server/server.ts --outfile build/server/scrapbin-server
cp -R ../src/sync/migrations build/server/migrations

bun run paths
react-native package-macos --build "$@"

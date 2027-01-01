#!/bin/sh
# Keeps the bot's copy of the demo content and engine identical to the site's.
# The demo lives in two runtimes (Vite/React on Vercel, Deno in the Supabase function), so the two
# shared files are copied, never edited twice. Edit src/judgeDemo/seed.js or engine.js, then run this.
set -e
here=$(cd "$(dirname "$0")" && pwd)
dst="$here/../../supabase/functions/telegram-report/judge-demo"
cp "$here/seed.js" "$dst/seed.ts"
cp "$here/engine.js" "$dst/engine.ts"
echo "synced: seed.js -> judge-demo/seed.ts, engine.js -> judge-demo/engine.ts"

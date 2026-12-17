#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
N=${1:-300}
RAMP=${2:-30}
DURATION=${3:-180}
PORT=${PORT:-3100}
MOCK_PORT=${MOCK_PORT:-7071}
OUT=storage/loadtest
mkdir -p "$OUT"
rm -f "$OUT"/loadtest.db*

pids=()
cleanup() { for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT

echo "seeding $N traders…"
DATABASE_URL="file:./$OUT/loadtest.db" CREDENTIALS_SECRET=load-test N="$N" OUT="$OUT/users.json" node --import tsx scripts/loadtest/seed.ts

PORT=$MOCK_PORT TICKS=${TICKS:-8} node --import tsx scripts/loadtest/mock-oanda.ts > "$OUT/mock.log" 2>&1 &
pids+=($!)

env DATABASE_URL="file:./$OUT/loadtest.db" CREDENTIALS_SECRET=load-test MARKET_FEED=live MARKET_DIR="./$OUT/market" \
  OANDA_TOKEN=load-test OANDA_ENV=practice OANDA_ACCOUNT_ID= OANDA_CODES= \
  OANDA_API_URL="http://127.0.0.1:$MOCK_PORT" OANDA_STREAM_URL="http://127.0.0.1:$((MOCK_PORT + 1))" \
  ALLTICK_TOKEN= MASSIVE_API_KEY= MARKET_PROXY= STREAMDATA_API_KEY= STREAMDATA_TOKEN= STREAMDATA_WS_URL=ws://127.0.0.1:9 STREAMDATA_API_URL=http://127.0.0.1:9 STREAMDATA_ENDPOINTS=http://127.0.0.1:9 \
  DUKASCOPY_API_URL=http://127.0.0.1:9/ DUKASCOPY_URL=http://127.0.0.1:9/ BINANCE_URL=http://127.0.0.1:9/ BINANCE_WS_URL=ws://127.0.0.1:9/ \
  NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost \
  WEB_CONCURRENCY="${WORKERS:-1}" node scripts/start.mjs -p "$PORT" > "$OUT/server.log" 2>&1 &
server=$!
pids+=($server)
up=
for _ in $(seq 1 60); do curl -s -o /dev/null "http://localhost:$PORT/login" && up=1 && break; sleep 1; done
if [ -z "$up" ]; then echo "the server did not start (run npm run build first); see $OUT/server.log"; exit 1; fi
for _ in $(seq 1 30); do grep -q "engine started" "$OUT/server.log" && break; sleep 1; done
grep -m1 "engine started" "$OUT/server.log" || true

BASE="http://localhost:$PORT" SERVER_PID=$server USERS="$OUT/users.json" N="$N" RAMP="$RAMP" DURATION="$DURATION" \
  MOCK_STATS="http://127.0.0.1:$MOCK_PORT/stats" OUT="$OUT/result-$N.json" node scripts/loadtest/load.mjs | sed -n '1,2p;/^  [0-9]*s:/p'

node -e '
const r = require(process.argv[1]);
const L = r.latencyMs;
console.log(`\n${r.traders} traders, ${r.measuredSeconds} s measured, ${r.actionsPerSecond} trades/s:`);
for (const k of ["page", "candles", "stream-connect", "open", "close", "close-part", "trailing"]) {
  if (L[k]) console.log(`  ${k.padEnd(15)} p50 ${L[k].p50} ms   p95 ${L[k].p95} ms   p99 ${L[k].p99} ms   max ${L[k].max} ms`);
}
const d = r.quotes.delayMs ?? {};
console.log(`  prices          ${r.quotes.perTraderPerSecond}/s per trader, late by p50 ${d.p50} ms, p99 ${d.p99} ms`);
console.log(`  server          cpu p50 ${r.server.cpuPercent?.p50}% (max ${r.server.cpuPercent?.max}%) over ${r.server.processes} process(es), busiest process p50 ${r.server.busiestPercent?.p50}% (max ${r.server.busiestPercent?.max}%), memory up to ${r.server.rssMB?.max} MB`);
console.log(`  errors          ${JSON.stringify(r.errors)}`);
const o = r.oanda;
if (o) console.log(`  OANDA           ${o.streamsOpened} stream(s) opened, ${o.restRequests} REST requests, peak ${o.maxRestPerSecond}/s (limit 120), peak ${o.maxNewConnectionsPerSecond} new connections/s (limit 2)`);
console.log(`  full result: ${process.argv[1]}`);' "$PWD/$OUT/result-$N.json"

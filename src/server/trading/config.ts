
const env = (key: string, fallback: string) => process.env[key]?.trim() || fallback;
const num = (key: string, fallback: number) => {
  const v = Number(process.env[key]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

export const tradingConfig = {
  marketProxy: env("MARKET_PROXY", ""),
  feed: env("MARKET_FEED", "live") === "simulated" ? ("simulated" as const) : ("live" as const),
  dukascopyApiUrl: env("DUKASCOPY_API_URL", "https://jetta.dukascopy.com/v1").replace(/\/$/, ""),
  dukascopyUrl: env("DUKASCOPY_URL", "https://datafeed.dukascopy.com/datafeed").replace(/\/$/, ""),
  binanceUrl: env("BINANCE_URL", "https://data-api.binance.vision").replace(/\/$/, ""),
  binanceWsUrl: env("BINANCE_WS_URL", "wss://data-stream.binance.vision/ws"),
  oandaToken: env("OANDA_TOKEN", ""),
  oandaAccountId: env("OANDA_ACCOUNT_ID", ""),
  oandaEnv: env("OANDA_ENV", "practice").toLowerCase() === "live" ? ("live" as const) : ("practice" as const),
  oandaApiUrl: env("OANDA_API_URL", ""),
  oandaStreamUrl: env("OANDA_STREAM_URL", ""),
  oandaCodes: env("OANDA_CODES", ""),
  alltickToken: env("ALLTICK_TOKEN", ""),
  alltickWsUrl: env("ALLTICK_WS_URL", "wss://quote.alltick.co/quote-b-ws-api"),
  alltickApiUrl: env("ALLTICK_API_URL", "https://quote.alltick.co/quote-b-api").replace(/\/$/, ""),
  alltickMaxSymbols: num("ALLTICK_MAX_SYMBOLS", 5),
  alltickHttpIntervalMs: num("ALLTICK_HTTP_INTERVAL_MS", 10_000),
  alltickCodes: env("ALLTICK_CODES", ""),
  massiveApiKey: env("MASSIVE_API_KEY", ""),
  massiveWsUrl: env("MASSIVE_WS_URL", "wss://socket.massive.com/forex"),
  massiveChannel: env("MASSIVE_CHANNEL", "C").toUpperCase() === "CAS" ? ("CAS" as const) : ("C" as const),
  streamdataApiKey: env("STREAMDATA_API_KEY", ""),
  streamdataToken: env("STREAMDATA_TOKEN", ""),
  streamdataWsUrl: env("STREAMDATA_WS_URL", "ws://ws.streamdata.ir/stream/v1"),
  streamdataApiUrl: env("STREAMDATA_API_URL", "https://v6.streamdata.ir/api/chart/v1").replace(/\/$/, ""),
  streamdataEndpoints: env("STREAMDATA_ENDPOINTS", "https://api.ir.streamdata.ir,https://api.en.streamdata.ir")
    .split(",")
    .map((e) => e.trim().replace(/\/+$/, ""))
    .filter(Boolean),
  streamdataSymbols: env("STREAMDATA_SYMBOLS", ""),
  streamdataSpreadPips: process.env.STREAMDATA_SPREAD_PIPS?.trim() ? Math.max(0, Number(process.env.STREAMDATA_SPREAD_PIPS)) || 0 : undefined,
  streamdataViaProxy: env("STREAMDATA_VIA_PROXY", "false").toLowerCase() === "true",
  dukascopyPollMs: num("DUKASCOPY_POLL_MS", 1000),
  marketDir: env("MARKET_DIR", "./storage/market"),
  recordAll: !["off", "false", "0", "no"].includes(env("MARKET_RECORD_ALL", "on").toLowerCase()),
  recordWatchDelayMs: num("MARKET_RECORD_WATCH_DELAY_MS", 15_000),
  recordKeepDays: num("MARKET_RECORD_KEEP_DAYS", 14),
  warmup: !["off", "false", "0", "no"].includes(env("MARKET_WARMUP", "on").toLowerCase()),
  warmupDays: num("MARKET_WARMUP_DAYS", 25),
  warmupDeepDays: num("MARKET_WARMUP_DEEP_DAYS", 120),
  warmupDelayMs: num("MARKET_WARMUP_DELAY_MS", 60_000),
  warmupPauseMs: num("MARKET_WARMUP_PAUSE_MS", 1_000),
  warmupRetryMs: num("MARKET_WARMUP_RETRY_MS", 600_000),
  quoteMaxAgeMs: num("QUOTE_MAX_AGE_MS", 180_000),
  cryptoQuoteMaxAgeMs: num("CRYPTO_QUOTE_MAX_AGE_MS", 60_000),
  tradingDayTimeZone: env("TRADING_DAY_TIMEZONE", "Asia/Tehran"),
  upstreamTimeoutMs: num("MARKET_TIMEOUT_MS", 15_000),
};

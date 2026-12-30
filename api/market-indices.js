const INDEX_TICKERS = [
  { ticker: "I:SPX", symbol: "SPX", name: "S&P 500" },
  { ticker: "I:DJI", symbol: "DJI", name: "Dow Jones Industrial Average" },
  { ticker: "I:COMP", symbol: "COMP", name: "Nasdaq Composite" },
  { ticker: "I:NDX", symbol: "NDX", name: "Nasdaq-100" },
  { ticker: "I:VIX", symbol: "VIX", name: "Cboe Volatility Index" }
];

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Vary", "x-fintrax-test-token");
  res.end(JSON.stringify(body));
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function numeric(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed." });
  }

  const expected = process.env.FINTRAX_MARKET_TEST_TOKEN;
  const supplied = String(req.headers["x-fintrax-test-token"] || "");
  if (!expected || !safeEqual(supplied, expected)) {
    return send(res, 401, { error: "Private market-testing access is required." });
  }

  const apiKey = process.env.MASSIVE_API_KEY;
  if (!apiKey) {
    return send(res, 503, {
      error: "The private index feed is not connected yet. Add MASSIVE_API_KEY after activating a Massive Indices plan.",
      setupRequired: true,
      provider: "Massive"
    });
  }

  try {
    const url = new URL("https://api.massive.com/v3/snapshot/indices");
    url.searchParams.set("ticker.any_of", INDEX_TICKERS.map(x => x.ticker).join(","));
    url.searchParams.set("apiKey", apiKey);
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12000)
    });
    const data = await response.json();
    if (!response.ok || data.status === "NOT_AUTHORIZED" || data.status === "ERROR") {
      const status = response.status === 403 || data.status === "NOT_AUTHORIZED" ? 403 : response.status;
      return send(res, status, {
        error: status === 403
          ? "The Massive account is not entitled to one or more requested live indices. Check the Indices Advanced subscription and feed permissions."
          : "Massive could not return index values. Check the API key and provider status.",
        provider: "Massive"
      });
    }

    const byTicker = new Map((Array.isArray(data.results) ? data.results : []).map(item => [item.ticker, item]));
    const indices = INDEX_TICKERS.map(def => {
      const item = byTicker.get(def.ticker);
      if (!item || item.error || numeric(item.value) === null) {
        return { ...def, available: false, error: item?.message || item?.error || "No value returned" };
      }
      const session = item.session || {};
      const lastUpdated = numeric(item.last_updated);
      return {
        ...def,
        available: true,
        value: numeric(item.value),
        change: numeric(session.change),
        changePercent: numeric(session.change_percent),
        open: numeric(session.open),
        high: numeric(session.high),
        low: numeric(session.low),
        previousClose: numeric(session.previous_close),
        marketStatus: typeof item.market_status === "string" ? item.market_status : null,
        timeframe: typeof item.timeframe === "string" ? item.timeframe : null,
        lastUpdated: lastUpdated === null ? null : new Date(Math.floor(lastUpdated / 1000000)).toISOString()
      };
    });

    return send(res, 200, {
      provider: "Massive",
      indices,
      retrievedAt: new Date().toISOString(),
      note: "Index values are supplied under the account's personal-use subscription and entitlement."
    });
  } catch (error) {
    console.error("Private index request failed:", error instanceof Error ? error.message : "Unknown provider error");
    return send(res, 502, {
      error: "Massive could not return index values. Check the provider API key, plan entitlements and service status.",
      provider: "Massive"
    });
  }
}

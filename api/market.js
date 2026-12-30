const ALLOWED_SYMBOLS = new Set(["AAPL", "NVDA", "MSFT", "AMZN", "GOOGL", "META", "TSLA", "BRK-B", "AVGO", "JPM", "WMT", "LLY"]);

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", status === 200 ? "public, s-maxage=45, stale-while-revalidate=60" : "no-store");
  res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed." });
  }

  const token = process.env.FINTRAX_FINNHUB_API_KEY;
  if (!token) {
    return send(res, 503, {
      error: "Market data is not configured yet.",
      setupRequired: true,
      provider: "Finnhub"
    });
  }

  const requested = String(req.query.symbols || "AAPL,NVDA,MSFT,AMZN")
    .split(",").map(value => value.trim().toUpperCase()).filter(Boolean);
  const symbols = [...new Set(requested)].filter(symbol => ALLOWED_SYMBOLS.has(symbol)).slice(0, 8);
  if (!symbols.length) return send(res, 400, { error: "No supported US stock symbols were supplied." });

  try {
    const results = await Promise.all(symbols.map(async symbol => {
      const url = new URL("https://finnhub.io/api/v1/quote");
      url.searchParams.set("symbol", symbol);
      url.searchParams.set("token", token);
      const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error("Provider request failed for " + symbol + " (HTTP " + response.status + ").");
      const data = await response.json();
      if (!Number.isFinite(data.c) || data.c <= 0 || !Number.isFinite(data.pc) || data.pc <= 0) return null;
      return {
        symbol,
        current: data.c,
        change: Number.isFinite(data.d) ? data.d : data.c - data.pc,
        percentChange: Number.isFinite(data.dp) ? data.dp : ((data.c - data.pc) / data.pc) * 100,
        high: Number.isFinite(data.h) ? data.h : null,
        low: Number.isFinite(data.l) ? data.l : null,
        open: Number.isFinite(data.o) ? data.o : null,
        previousClose: data.pc,
        providerTimestamp: Number.isFinite(data.t) ? data.t : null
      };
    }));
    const quotes = results.filter(Boolean);
    const unavailable = symbols.filter((symbol, index) => !results[index]);
    return send(res, 200, {
      provider: "Finnhub",
      currency: "USD",
      marketDataType: "provider_quote",
      quotes,
      unavailable,
      retrievedAt: new Date().toISOString(),
      disclaimer: "Quote availability, delay and display rights depend on the provider plan and exchange licensing. Not investment advice."
    });
  } catch (error) {
    return send(res, 502, { error: "The market-data provider could not return quotes. Check the API plan, key and rate limits." });
  }
}

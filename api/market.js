const ALLOWED_SYMBOLS = new Set(["AAPL", "NVDA", "MSFT", "AMZN", "GOOGL", "META", "TSLA", "BRK-B", "AVGO", "JPM", "WMT", "LLY"]);
const PROVIDER_SYMBOLS = { "BRK-B": "BRK.B" };

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", status === 200 ? "public, s-maxage=900, stale-while-revalidate=300" : "no-store");
  res.end(JSON.stringify(body));
}

function numeric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed." });
  }

  const apiKey = process.env.TWELVE_DATA_API_KEY;
  if (!apiKey) {
    return send(res, 503, {
      error: "Market data is not configured yet.",
      setupRequired: true,
      provider: "Twelve Data"
    });
  }

  if (process.env.FINTRAX_MARKET_DATA_PUBLIC_DISPLAY !== "true") {
    return send(res, 503, {
      error: "Market quotes are connected for testing, but public display is disabled until the Twelve Data plan and exchange licences permit redistribution.",
      licenseRequired: true,
      provider: "Twelve Data"
    });
  }

  const requested = String(req.query.symbols || "AAPL,NVDA,MSFT,AMZN")
    .split(",").map(value => value.trim().toUpperCase()).filter(Boolean);
  const symbols = [...new Set(requested)].filter(symbol => ALLOWED_SYMBOLS.has(symbol)).slice(0, 8);
  if (!symbols.length) return send(res, 400, { error: "No supported US stock symbols were supplied." });

  try {
    const results = await Promise.all(symbols.map(async symbol => {
      const url = new URL("https://api.twelvedata.com/quote");
      url.searchParams.set("symbol", PROVIDER_SYMBOLS[symbol] || symbol);
      const response = await fetch(url, {
        headers: { Accept: "application/json", Authorization: "apikey " + apiKey },
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data = await response.json();
      if (data.status === "error" || data.code || data.message && !data.close) {
        const code = data.code ? " code " + String(data.code) : "";
        const message = data.message ? ": " + String(data.message).slice(0, 180) : "";
        throw new Error("Provider response" + code + message);
      }

      const current = numeric(data.close);
      const previousClose = numeric(data.previous_close);
      if (current === null || current <= 0 || previousClose === null || previousClose <= 0) return null;

      return {
        symbol,
        current,
        change: numeric(data.change) ?? current - previousClose,
        percentChange: numeric(data.percent_change) ?? ((current - previousClose) / previousClose) * 100,
        high: numeric(data.high),
        low: numeric(data.low),
        open: numeric(data.open),
        previousClose,
        providerTimestamp: numeric(data.timestamp),
        quoteDateTime: typeof data.datetime === "string" ? data.datetime : null,
        currency: typeof data.currency === "string" ? data.currency : "USD"
      };
    }));

    const quotes = results.filter(Boolean);
    const unavailable = symbols.filter((symbol, index) => !results[index]);
    return send(res, 200, {
      provider: "Twelve Data",
      currency: "USD",
      marketDataType: "provider_quote",
      quotes,
      unavailable,
      retrievedAt: new Date().toISOString(),
      disclaimer: "Quote availability, delay and public display rights depend on the provider plan and exchange licensing. Not investment advice."
    });
  } catch (error) {
    console.error("Twelve Data market request failed:", error instanceof Error ? error.message : "Unknown provider error");
    const rateLimited = error instanceof Error && error.message === "HTTP 429";
    return send(res, rateLimited ? 429 : 502, {
      error: rateLimited
        ? "Twelve Data rate limit reached. FINTRAX will retry after the provider's limit resets."
        : "Twelve Data could not return the requested quotes. Check the API key, plan permissions and request limits.",
      provider: "Twelve Data"
    });
  }
}

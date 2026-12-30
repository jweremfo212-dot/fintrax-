const SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed." });
  }

  const query = String(req.query.q || "").trim().toLowerCase();
  if (!query || query.length > 80) {
    return send(res, 400, { error: "Enter at least one character to search." });
  }

  const userAgent = process.env.FINTRAX_SEC_USER_AGENT;
  if (!userAgent) {
    return send(res, 503, { error: "Company search is not configured." });
  }

  try {
    const response = await fetch(SEC_TICKERS_URL, {
      headers: { "User-Agent": userAgent, "Accept": "application/json" }
    });
    if (!response.ok) throw new Error("SEC company directory returned HTTP " + response.status);

    const directory = await response.json();
    const companies = Object.values(directory).map(item => ({
      ticker: String(item.ticker || "").toUpperCase(),
      name: String(item.title || ""),
      cik: String(item.cik_str || "").padStart(10, "0")
    })).filter(item => item.ticker && item.name);

    const matches = companies
      .filter(item => item.ticker.toLowerCase().startsWith(query) || item.name.toLowerCase().includes(query))
      .sort((a, b) => {
        const aExact = a.ticker.toLowerCase() === query ? 0 : 1;
        const bExact = b.ticker.toLowerCase() === query ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
        const aPrefix = a.ticker.toLowerCase().startsWith(query) ? 0 : 1;
        const bPrefix = b.ticker.toLowerCase().startsWith(query) ? 0 : 1;
        if (aPrefix !== bPrefix) return aPrefix - bPrefix;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 20);

    return send(res, 200, { query, count: matches.length, results: matches, source: "SEC EDGAR company_tickers.json" });
  } catch (error) {
    return send(res, 502, { error: "Unable to search the SEC company directory right now." });
  }
}

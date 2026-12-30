const SEC_EXCHANGE_URL = "https://www.sec.gov/files/company_tickers_exchange.json";

// Curated private-company directory. Entries are deliberately separate from
// exchange-listed securities and carry no invented ticker or market price.
const PRIVATE_COMPANIES = [
  {
    slug: "openai",
    name: "OpenAI",
    description: "AI research and deployment company behind ChatGPT and the GPT model family.",
    sector: "Artificial intelligence",
    status: "private",
    source: "https://openai.com/",
    sourceLabel: "OpenAI"
  },
  {
    slug: "databricks",
    name: "Databricks",
    description: "Data and AI platform company providing lakehouse, analytics and machine-learning infrastructure.",
    sector: "Enterprise software / AI",
    status: "private",
    source: "https://www.databricks.com/",
    sourceLabel: "Databricks"
  },
  {
    slug: "stripe",
    name: "Stripe",
    description: "Financial technology company providing payments and financial infrastructure for businesses.",
    sector: "Financial technology",
    status: "private",
    source: "https://stripe.com/",
    sourceLabel: "Stripe"
  }
];

// SpaceX completed its IPO in June 2026. Keep a verified fallback so a
// delayed SEC ticker-directory refresh cannot hide the listing from search.
const PUBLIC_OVERRIDES = [
  { ticker: "SPCX", name: "SpaceX", cik: "0001181412", exchange: "Nasdaq", status: "public" }
];

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  res.end(JSON.stringify(body));
}

function rank(item, query) {
  const q = query.toLowerCase();
  const name = item.name.toLowerCase();
  const ticker = String(item.ticker || "").toLowerCase();
  if (ticker && ticker === q) return 0;
  if (name === q) return 1;
  if (name.startsWith(q)) return 2;
  if (ticker && ticker.startsWith(q)) return 3;
  if (name.includes(q)) return 4;
  return 5;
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
    const response = await fetch(SEC_EXCHANGE_URL, {
      headers: { "User-Agent": userAgent, "Accept": "application/json" }
    });
    if (!response.ok) throw new Error("SEC exchange directory returned HTTP " + response.status);

    const directory = await response.json();
    const fields = directory.fields || [];
    const index = {
      cik: fields.indexOf("cik"),
      name: fields.indexOf("name"),
      ticker: fields.indexOf("ticker"),
      exchange: fields.indexOf("exchange")
    };
    if (Object.values(index).some(value => value < 0) || !Array.isArray(directory.data)) {
      throw new Error("Unexpected SEC exchange directory format.");
    }

    const publicCompanies = directory.data.map(row => ({
      ticker: String(row[index.ticker] || "").toUpperCase(),
      name: String(row[index.name] || ""),
      cik: String(row[index.cik] || "").padStart(10, "0"),
      exchange: String(row[index.exchange] || "Exchange not specified"),
      status: "public",
      companyType: "public"
    })).filter(item => item.ticker && item.name);

    const byTicker = new Map(publicCompanies.map(item => [item.ticker, item]));
    for (const item of PUBLIC_OVERRIDES) {
      byTicker.set(item.ticker, { ...item, companyType: "public" });
    }

    const allCompanies = [
      ...Array.from(byTicker.values()),
      ...PRIVATE_COMPANIES.map(item => ({ ...item, companyType: "private", ticker: null, cik: null, exchange: null }))
    ];

    const matches = allCompanies
      .filter(item => {
        const nameMatch = item.name.toLowerCase().includes(query);
        const tickerMatch = item.ticker && item.ticker.toLowerCase().startsWith(query);
        return nameMatch || tickerMatch;
      })
      .sort((a, b) => rank(a, query) - rank(b, query) || a.name.localeCompare(b.name))
      .slice(0, 20);

    return send(res, 200, {
      query,
      count: matches.length,
      results: matches,
      source: "SEC EDGAR exchange directory + FINTRAX curated private-company directory"
    });
  } catch (error) {
    return send(res, 502, { error: "Unable to search company directories right now." });
  }
}

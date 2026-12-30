import pg from "pg";

const { Pool } = pg;
let dbPool;
function getPool() {
  if (!process.env.POSTGRES_URL) return null;
  if (!dbPool) dbPool = new Pool({ connectionString: process.env.POSTGRES_URL, ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false }, max: 2, connectionTimeoutMillis: 5000, idleTimeoutMillis: 5000 });
  return dbPool;
}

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
  },
  {
    slug: "bytedance",
    name: "ByteDance",
    description: "Technology company operating digital content, social media and enterprise software products.",
    sector: "Internet / technology",
    status: "private",
    source: "https://www.bytedance.com/",
    sourceLabel: "ByteDance"
  },
  {
    slug: "revolut",
    name: "Revolut",
    description: "Financial technology company offering digital banking, payments and financial services.",
    sector: "Financial technology",
    status: "private",
    source: "https://www.revolut.com/",
    sourceLabel: "Revolut"
  },
  {
    slug: "canva",
    name: "Canva",
    description: "Visual communication and design software platform.",
    sector: "Design software",
    status: "private",
    source: "https://www.canva.com/",
    sourceLabel: "Canva"
  },
  {
    slug: "perplexity",
    name: "Perplexity",
    description: "AI-powered answer engine and search technology company.",
    sector: "Artificial intelligence",
    status: "private",
    source: "https://www.perplexity.ai/",
    sourceLabel: "Perplexity"
  },
  {
    slug: "mistral-ai",
    name: "Mistral AI",
    description: "AI company developing foundation models and enterprise AI products.",
    sector: "Artificial intelligence",
    status: "private",
    source: "https://mistral.ai/",
    sourceLabel: "Mistral AI"
  },
  {
    slug: "anduril",
    name: "Anduril Industries",
    description: "Defense technology company developing autonomous systems and software-defined defense products.",
    sector: "Defense technology",
    status: "private",
    source: "https://www.anduril.com/",
    sourceLabel: "Anduril"
  },
  {
    slug: "plaid",
    name: "Plaid",
    description: "Financial technology platform connecting applications with consumers' financial accounts.",
    sector: "Financial technology",
    status: "private",
    source: "https://plaid.com/",
    sourceLabel: "Plaid"
  },
  {
    slug: "discord",
    name: "Discord",
    description: "Communications platform for communities, friends and gaming groups.",
    sector: "Communications software",
    status: "private",
    source: "https://discord.com/",
    sourceLabel: "Discord"
  },
  {
    slug: "epic-games",
    name: "Epic Games",
    description: "Interactive entertainment and game-development technology company.",
    sector: "Interactive entertainment",
    status: "private",
    source: "https://www.epicgames.com/",
    sourceLabel: "Epic Games"
  },
  {
    slug: "deepseek",
    name: "DeepSeek",
    description: "AI research and model-development company.",
    sector: "Artificial intelligence",
    status: "private",
    source: "https://www.deepseek.com/",
    sourceLabel: "DeepSeek"
  },
  {
    slug: "cognition",
    name: "Cognition",
    description: "AI software company developing autonomous software engineering systems.",
    sector: "Artificial intelligence",
    status: "private",
    source: "https://www.cognition.ai/",
    sourceLabel: "Cognition"
  },
  {
    slug: "ramp",
    name: "Ramp",
    description: "Corporate finance platform for spend management, payments and financial operations.",
    sector: "Financial technology",
    status: "private",
    source: "https://ramp.com/",
    sourceLabel: "Ramp"
  },
  {
    slug: "neuralink",
    name: "Neuralink",
    description: "Neurotechnology company developing brain-computer interface systems.",
    sector: "Neurotechnology",
    status: "private",
    source: "https://neuralink.com/",
    sourceLabel: "Neuralink"
  },
  {
    slug: "blue-origin",
    name: "Blue Origin",
    description: "Aerospace company developing reusable launch vehicles and space systems.",
    sector: "Aerospace",
    status: "private",
    source: "https://www.blueorigin.com/",
    sourceLabel: "Blue Origin"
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
    let publicCompanies = [];
    const pool = getPool();
    if (pool) {
      const stored = await pool.query(
        `select cik,name,ticker,exchange from private.intelligence_companies
          where ticker is not null and ticker <> ''
          order by name limit 20000`
      );
      publicCompanies = stored.rows.map(row => ({
        ticker: String(row.ticker || "").toUpperCase(),
        name: String(row.name || ""),
        cik: String(row.cik || "").padStart(10, "0"),
        exchange: String(row.exchange || "Exchange not specified"),
        status: "public",
        companyType: "public",
        source: "SEC EDGAR stored directory"
      })).filter(item => item.ticker && item.name);
    }
    // Fall back to the SEC directory if the database is temporarily unavailable
    // or has not yet been populated.
    if (!publicCompanies.length) {
      const response = await fetch(SEC_EXCHANGE_URL, {
        headers: { "User-Agent": userAgent, "Accept": "application/json" }
      });
      if (!response.ok) throw new Error("SEC exchange directory returned HTTP " + response.status);
      const directory = await response.json();
      const fields = directory.fields || [];
      const index = { cik: fields.indexOf("cik"), name: fields.indexOf("name"), ticker: fields.indexOf("ticker"), exchange: fields.indexOf("exchange") };
      if (Object.values(index).some(value => value < 0) || !Array.isArray(directory.data)) throw new Error("Unexpected SEC exchange directory format.");
      publicCompanies = directory.data.map(row => ({
        ticker: String(row[index.ticker] || "").toUpperCase(),
        name: String(row[index.name] || ""),
        cik: String(row[index.cik] || "").padStart(10, "0"),
        exchange: String(row[index.exchange] || "Exchange not specified"),
        status: "public", companyType: "public", source: "SEC EDGAR"
      })).filter(item => item.ticker && item.name);
    }

    const byTicker = new Map(publicCompanies.map(item => [item.ticker, item]));
    for (const item of PUBLIC_OVERRIDES) {
      byTicker.set(item.ticker, { ...item, companyType: "public" });
    }

    const allCompanies = [
      ...Array.from(byTicker.values()),
      ...PRIVATE_COMPANIES.map(item => ({ ...item, companyType: "private", ticker: null, cik: null, exchange: null }))
    ];

    const matchingCompanies = allCompanies
      .filter(item => {
        const nameMatch = item.name.toLowerCase().includes(query);
        const tickerMatch = item.ticker && item.ticker.toLowerCase().startsWith(query);
        return nameMatch || tickerMatch;
      })
      .sort((a, b) => rank(a, query) - rank(b, query) || a.name.localeCompare(b.name));
    const requestedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(50, requestedLimit)) : 20;
    const requestedOffset = Number.parseInt(req.query.offset, 10);
    const offset = Number.isFinite(requestedOffset) ? Math.max(0, requestedOffset) : 0;
    // Add global legal entities from the GLEIF registry. These are distinct
    // from SEC-listed issuers and are never assigned fabricated tickers.
    if (pool && query.length >= 2) {
      try {
        const global = await pool.query(
          `select id, canonical_name, country_code, identifiers, attributes, verification_status
             from private.intelligence_entities
            where entity_type='company'
              and canonical_name ilike $1
            order by canonical_name
            limit 30`,
          ["%" + query + "%"]
        );
        for (const row of global.rows) {
          const lei = row.identifiers?.lei || null;
          if (allCompanies.some(item => item.entityId === row.id)) continue;
          allCompanies.push({
            entityId: row.id,
            lei,
            name: row.canonical_name,
            ticker: null,
            exchange: null,
            countryCode: row.country_code || null,
            companyType: "entity",
            status: "GLEIF-registered",
            verificationStatus: row.verification_status || "unverified",
            sector: row.attributes?.entity_category || null
          });
        }
      } catch (error) {
        console.error("FINTRAX GLEIF company search unavailable:", error instanceof Error ? error.message : "Unknown error");
      }
    }

    const allMatching = allCompanies
      .filter(item => {
        const nameMatch = item.name.toLowerCase().includes(query);
        const tickerMatch = item.ticker && item.ticker.toLowerCase().startsWith(query);
        return nameMatch || tickerMatch;
      })
      .sort((a, b) => rank(a, query) - rank(b, query) || a.name.localeCompare(b.name));
    const matches = allMatching.slice(offset, offset + limit);

    return send(res, 200, {
      query,
      count: allMatching.length,
      limit,
      offset,
      hasMore: offset + matches.length < allMatching.length,
      results: matches,
      source: "SEC EDGAR + FINTRAX private-company directory + GLEIF global legal-entity registry"
    });
  } catch (error) {
    return send(res, 502, { error: "Unable to search company directories right now." });
  }
}

const SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  res.end(JSON.stringify(body));
}

function normaliseSymbol(value) {
  return String(value || "").trim().toUpperCase().replace(/\./g, "-");
}

async function secFetch(url) {
  const userAgent = process.env.FINTRAX_SEC_USER_AGENT;
  if (!userAgent) {
    const error = new Error("FINTRAX_SEC_USER_AGENT is not configured.");
    error.statusCode = 503;
    throw error;
  }
  const response = await fetch(url, {
    headers: { "User-Agent": userAgent, "Accept": "application/json" }
  });
  if (!response.ok) {
    const error = new Error("The SEC data service returned HTTP " + response.status + ".");
    error.statusCode = response.status === 404 ? 404 : 502;
    throw error;
  }
  return response.json();
}

function selectFact(facts, tags, duration) {
  for (const tag of tags) {
    const fact = facts[tag];
    if (!fact || !fact.units) continue;
    const entries = Object.values(fact.units).flat().filter(item => {
      if (!["10-K", "10-Q", "20-F", "40-F"].includes(item.form)) return false;
      if (duration) {
        if (!item.start || !item.end) return false;
        const days = (Date.parse(item.end) - Date.parse(item.start)) / 86400000;
        return days >= 300 && days <= 400;
      }
      return !item.start;
    });
    entries.sort((a, b) => {
      const endOrder = String(b.end).localeCompare(String(a.end));
      return endOrder || String(b.filed).localeCompare(String(a.filed));
    });
    if (entries.length) return { value: entries[0].val, end: entries[0].end, filed: entries[0].filed, tag };
  }
  return null;
}

function money(value) {
  return value == null ? null : Math.round(value);
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { error: "Method not allowed." });
  }

  const symbol = normaliseSymbol(req.query.symbol);
  if (!/^[A-Z0-9-]{1,10}$/.test(symbol)) {
    return json(res, 400, { error: "Enter a valid US stock ticker." });
  }

  try {
    const tickers = await secFetch(SEC_TICKERS_URL);
    const match = Object.values(tickers).find(item => normaliseSymbol(item.ticker) === symbol);
    if (!match) return json(res, 404, { error: "Ticker not found in the SEC company directory." });

    const cik = String(match.cik_str).padStart(10, "0");
    const factsData = await secFetch("https://data.sec.gov/api/xbrl/companyfacts/CIK" + cik + ".json");
    const facts = (factsData.facts && factsData.facts["us-gaap"]) || {};

    const annual = {
      revenue: selectFact(facts, ["RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "Revenues", "SalesRevenueNet"], true),
      netIncome: selectFact(facts, ["NetIncomeLoss", "ProfitLoss"], true),
      operatingIncome: selectFact(facts, ["OperatingIncomeLoss"], true)
    };
    const balance = {
      assets: selectFact(facts, ["Assets"], false),
      liabilities: selectFact(facts, ["Liabilities"], false),
      equity: selectFact(facts, ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"], false),
      longTermDebt: selectFact(facts, ["LongTermDebtCurrentAndNoncurrent", "LongTermDebtAndFinanceLeaseObligationsCurrentAndNoncurrent", "LongTermDebt"], false)
    };

    const revenue = annual.revenue && annual.revenue.value;
    const netIncome = annual.netIncome && annual.netIncome.value;
    const equity = balance.equity && balance.equity.value;
    const operatingIncome = annual.operatingIncome && annual.operatingIncome.value;
    const longTermDebt = balance.longTermDebt && balance.longTermDebt.value;

    return json(res, 200, {
      company: { name: match.title, ticker: symbol, cik, source: "SEC EDGAR" },
      annual,
      balance,
      ratios: {
        netProfitMargin: revenue && netIncome != null ? netIncome / revenue : null,
        operatingMargin: revenue && operatingIncome != null ? operatingIncome / revenue : null,
        returnOnEquity: equity && netIncome != null ? netIncome / equity : null,
        longTermDebtToEquity: equity && longTermDebt != null ? longTermDebt / equity : null
      },
      methodology: "Latest available annual-duration facts for income statement metrics and latest reported instant facts for balance-sheet metrics. Tags may differ by issuer; unavailable facts are returned as null.",
      retrievedAt: new Date().toISOString()
    });
  } catch (error) {
    return json(res, error.statusCode || 502, {
      error: error.statusCode === 503
        ? "SEC access is not configured yet. Add FINTRAX_SEC_USER_AGENT in Vercel project environment variables."
        : "Unable to retrieve company data from SEC EDGAR.",
      detail: error.statusCode === 503 ? error.message : undefined
    });
  }
}

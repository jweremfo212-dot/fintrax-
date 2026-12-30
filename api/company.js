const SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";
const FORMS = new Set(["10-K", "10-Q", "20-F", "40-F"]);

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

function usdEntries(fact) {
  return fact && fact.units && fact.units.USD ? fact.units.USD : [];
}

function durationDays(item) {
  if (!item.start || !item.end) return 0;
  return (Date.parse(item.end) - Date.parse(item.start)) / 86400000;
}

function annualRecords(fact) {
  const byEnd = new Map();
  for (const item of usdEntries(fact)) {
    if (!FORMS.has(item.form) || durationDays(item) < 300 || durationDays(item) > 400) continue;
    const current = byEnd.get(item.end);
    const score = (item.form === "10-K" || item.form === "20-F" || item.form === "40-F" ? 2 : 0);
    const currentScore = current ? (current.form === "10-K" || current.form === "20-F" || current.form === "40-F" ? 2 : 0) : -1;
    if (!current || score > currentScore || (score === currentScore && String(item.filed) > String(current.filed))) {
      byEnd.set(item.end, item);
    }
  }
  return [...byEnd.values()].sort((a, b) => String(b.end).localeCompare(String(a.end))).slice(0, 5);
}

function instantRecords(fact) {
  const byEnd = new Map();
  for (const item of usdEntries(fact)) {
    if (!["10-K", "20-F", "40-F"].includes(item.form) || item.start) continue;
    const current = byEnd.get(item.end);
    const score = item.form === "10-K" || item.form === "20-F" || item.form === "40-F" ? 2 : 0;
    const currentScore = current ? (current.form === "10-K" || current.form === "20-F" || current.form === "40-F" ? 2 : 0) : -1;
    if (!current || score > currentScore || (score === currentScore && String(item.filed) > String(current.filed))) {
      byEnd.set(item.end, item);
    }
  }
  return [...byEnd.values()].sort((a, b) => String(b.end).localeCompare(String(a.end))).slice(0, 5);
}

function firstFact(facts, tags) {
  for (const tag of tags) if (facts[tag]) return { fact: facts[tag], tag };
  return null;
}

function statementRow(facts, label, tags, kind) {
  const found = firstFact(facts, tags);
  if (!found) return { label, tag: null, values: [] };
  const records = kind === "instant" ? instantRecords(found.fact) : annualRecords(found.fact);
  return {
    label,
    tag: found.tag,
    values: records.map(item => ({
      fiscalYear: item.fy || null,
      period: item.fp || null,
      end: item.end,
      filed: item.filed,
      form: item.form,
      value: item.val
    }))
  };
}

function buildStatement(facts, definitions, kind) {
  return definitions.map(([label, tags]) => statementRow(facts, label, tags, kind));
}

function latestValue(row) {
  return row && row.values && row.values.length ? row.values[0] : null;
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

    const income = buildStatement(facts, [
      ["Revenue", ["RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "Revenues", "SalesRevenueNet"]],
      ["Cost of revenue", ["CostOfRevenue", "CostOfGoodsAndServicesSold"]],
      ["Gross profit", ["GrossProfit"]],
      ["Operating expenses", ["OperatingExpenses"]],
      ["Research and development", ["ResearchAndDevelopmentExpense"]],
      ["Selling, general and administrative", ["SellingGeneralAndAdministrativeExpense"]],
      ["Operating income", ["OperatingIncomeLoss"]],
      ["Interest expense", ["InterestExpenseNonOperating", "InterestAndDebtExpense"]],
      ["Income before tax", ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest"]],
      ["Income tax expense", ["IncomeTaxExpenseBenefit"]],
      ["Net income", ["NetIncomeLoss", "ProfitLoss"]]
    ], "duration");

    const balance = buildStatement(facts, [
      ["Cash and cash equivalents", ["CashAndCashEquivalentsAtCarryingValue"]],
      ["Short-term investments", ["ShortTermInvestments"]],
      ["Accounts receivable", ["AccountsReceivableNetCurrent"]],
      ["Inventory", ["InventoryNet"]],
      ["Current assets", ["AssetsCurrent"]],
      ["Total assets", ["Assets"]],
      ["Current liabilities", ["LiabilitiesCurrent"]],
      ["Long-term debt", ["LongTermDebtCurrentAndNoncurrent", "LongTermDebtAndFinanceLeaseObligationsCurrentAndNoncurrent", "LongTermDebt"]],
      ["Total liabilities", ["Liabilities"]],
      ["Stockholders' equity", ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"]]
    ], "instant");

    const cashFlow = buildStatement(facts, [
      ["Net income", ["NetIncomeLoss", "ProfitLoss"]],
      ["Depreciation and amortisation", ["DepreciationDepletionAndAmortization", "DepreciationDepletionAndAmortizationPropertyPlantAndEquipment"]],
      ["Operating cash flow", ["NetCashProvidedByUsedInOperatingActivities"]],
      ["Capital expenditure", ["PaymentsToAcquirePropertyPlantAndEquipment"]],
      ["Investing cash flow", ["NetCashProvidedByUsedInInvestingActivities"]],
      ["Financing cash flow", ["NetCashProvidedByUsedInFinancingActivities"]],
      ["Change in cash", ["CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseIncludingExchangeRateEffect"]]
    ], "duration");

    const revenueRow = income.find(row => row.label === "Revenue");
    const netIncomeRow = income.find(row => row.label === "Net income");
    const operatingIncomeRow = income.find(row => row.label === "Operating income");
    const equityRow = balance.find(row => row.label === "Stockholders' equity");
    const debtRow = balance.find(row => row.label === "Long-term debt");
    const revenue = latestValue(revenueRow);
    const netIncome = latestValue(netIncomeRow);
    const operatingIncome = latestValue(operatingIncomeRow);
    const equity = latestValue(equityRow);
    const debt = latestValue(debtRow);

    const annual = {
      revenue: revenue ? { value: money(revenue.value), end: revenue.end, filed: revenue.filed, tag: revenueRow.tag } : null,
      netIncome: netIncome ? { value: money(netIncome.value), end: netIncome.end, filed: netIncome.filed, tag: netIncomeRow.tag } : null,
      operatingIncome: operatingIncome ? { value: money(operatingIncome.value), end: operatingIncome.end, filed: operatingIncome.filed, tag: operatingIncomeRow.tag } : null
    };
    const balanceLatest = {};
    for (const row of balance) {
      const value = latestValue(row);
      balanceLatest[row.label] = value ? { value: money(value.value), end: value.end, filed: value.filed, tag: row.tag } : null;
    }

    return json(res, 200, {
      company: { name: match.title, ticker: symbol, cik, source: "SEC EDGAR" },
      annual,
      balance: {
        assets: balanceLatest["Total assets"],
        liabilities: balanceLatest["Total liabilities"],
        equity: balanceLatest["Stockholders' equity"],
        longTermDebt: balanceLatest["Long-term debt"]
      },
      ratios: {
        netProfitMargin: revenue && netIncome && revenue.value !== 0 ? netIncome.value / revenue.value : null,
        operatingMargin: revenue && operatingIncome && revenue.value !== 0 ? operatingIncome.value / revenue.value : null,
        returnOnEquity: equity && netIncome && equity.value !== 0 ? netIncome.value / equity.value : null,
        longTermDebtToEquity: equity && debt && equity.value !== 0 ? debt.value / equity.value : null
      },
      statements: { income, balance, cashFlow },
      methodology: "Annual duration facts are selected by fiscal period end, preferring annual filings (10-K/20-F/40-F) over quarterly filings. Balance-sheet facts are instant values, selected by period end. Values are in USD where the SEC supplies a USD unit. Issuer-specific tags and accounting differences can result in unavailable rows; values are not restated or adjusted.",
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
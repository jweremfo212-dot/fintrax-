const MODEL = "gemini-3.8-flash";

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.end(JSON.stringify(body));
}

function cleanText(value, max = 160) {
  return typeof value === "string" ? value.replace(/[<>]/g, "").slice(0, max) : "";
}

function finite(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function compactRow(row) {
  if (!row || typeof row !== "object") return null;
  return {
    label: cleanText(row.label, 90),
    values: Array.isArray(row.values) ? row.values.slice(0, 5).map(item => ({
      fiscalYear: finite(item.fiscalYear),
      periodEnd: cleanText(item.end, 10),
      form: cleanText(item.form, 12),
      valueUSD: finite(item.value)
    })) : []
  };
}

function buildContext(body) {
  const company = body && body.company;
  if (!company || !/^[A-Z0-9-]{1,10}$/.test(String(company.ticker || "")) || !company.name) return null;
  const statements = body.statements || {};
  return {
    company: {
      name: cleanText(company.name, 120),
      ticker: cleanText(company.ticker, 10),
      source: "SEC EDGAR Company Facts"
    },
    annual: {
      revenue: finite(body.annual?.revenue?.value),
      revenuePeriodEnd: cleanText(body.annual?.revenue?.end, 10),
      netIncome: finite(body.annual?.netIncome?.value),
      netIncomePeriodEnd: cleanText(body.annual?.netIncome?.end, 10),
      operatingIncome: finite(body.annual?.operatingIncome?.value)
    },
    balance: {
      assets: finite(body.balance?.assets?.value),
      liabilities: finite(body.balance?.liabilities?.value),
      equity: finite(body.balance?.equity?.value),
      longTermDebt: finite(body.balance?.longTermDebt?.value)
    },
    ratios: {
      netProfitMargin: finite(body.ratios?.netProfitMargin),
      operatingMargin: finite(body.ratios?.operatingMargin),
      returnOnEquity: finite(body.ratios?.returnOnEquity),
      longTermDebtToEquity: finite(body.ratios?.longTermDebtToEquity)
    },
    statements: {
      income: Array.isArray(statements.income) ? statements.income.slice(0, 14).map(compactRow) : [],
      balance: Array.isArray(statements.balance) ? statements.balance.slice(0, 14).map(compactRow) : [],
      cashFlow: Array.isArray(statements.cashFlow) ? statements.cashFlow.slice(0, 10).map(compactRow) : []
    },
    methodology: cleanText(body.methodology, 1200)
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "Method not allowed." });
  }
  const baseValue = process.env.TITAN_API_URL || "https://titan-3dey.onrender.com";
  const base = baseValue.endsWith("/") ? baseValue.slice(0, -1) : baseValue;
  const token = process.env.TITAN_SERVICE_TOKEN;
  if (!token) return send(res, 503, { error: "TITAN service connection is not configured." });
  const context = buildContext(req.body || {});
  if (!context) return send(res, 400, { error: "A valid SEC company profile is required for analysis." });
  if (JSON.stringify(context).length > 30000) return send(res, 413, { error: "The company dataset is too large to analyse in one request." });
  try {
    const response = await fetch(base + "/api/internal/fintrax/company-analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-titan-service-token": token },
      body: JSON.stringify({ context }),
      signal: AbortSignal.timeout(65000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("TITAN company analysis failed:", response.status, String(data?.detail || "").slice(0, 240));
      return send(res, 503, { error: "TITAN could not complete the company analysis. Please try again." });
    }
    return send(res, 200, data);
  } catch (error) {
    console.error("FINTRAX to TITAN company analysis request failed:", error instanceof Error ? error.message : "Unknown error");
    return send(res, 502, { error: "FINTRAX could not reach TITAN. Please try again." });
  }
}

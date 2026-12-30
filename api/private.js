const PRIVATE_DATA = {
  openai: { name: "OpenAI", sector: "Artificial intelligence", website: "https://openai.com/" },
  databricks: { name: "Databricks", sector: "Enterprise software / AI", website: "https://www.databricks.com/" },
  stripe: { name: "Stripe", sector: "Financial technology", website: "https://stripe.com/" },
  bytedance: { name: "ByteDance", sector: "Internet / technology", website: "https://www.bytedance.com/" },
  revolut: { name: "Revolut", sector: "Financial technology", website: "https://www.revolut.com/" },
  canva: { name: "Canva", sector: "Design software", website: "https://www.canva.com/" },
  perplexity: { name: "Perplexity", sector: "Artificial intelligence", website: "https://www.perplexity.ai/" },
  "mistral-ai": { name: "Mistral AI", sector: "Artificial intelligence", website: "https://mistral.ai/" },
  anduril: { name: "Anduril Industries", sector: "Defense technology", website: "https://www.anduril.com/" },
  plaid: { name: "Plaid", sector: "Financial technology", website: "https://plaid.com/" },
  discord: { name: "Discord", sector: "Communications software", website: "https://discord.com/" },
  "epic-games": { name: "Epic Games", sector: "Interactive entertainment", website: "https://www.epicgames.com/" },
  deepseek: { name: "DeepSeek", sector: "Artificial intelligence", website: "https://www.deepseek.com/" },
  cognition: { name: "Cognition", sector: "Artificial intelligence", website: "https://www.cognition.ai/" },
  ramp: { name: "Ramp", sector: "Financial technology", website: "https://ramp.com/" },
  neuralink: { name: "Neuralink", sector: "Neurotechnology", website: "https://neuralink.com/" },
  "blue-origin": { name: "Blue Origin", sector: "Aerospace", website: "https://www.blueorigin.com/" }
};

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=3600");
  res.end(JSON.stringify(body));
}

export default function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed." });
  }

  const slug = String(req.query.company || "").trim().toLowerCase();
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) {
    return send(res, 400, { error: "Enter a valid company identifier." });
  }

  const company = PRIVATE_DATA[slug];
  if (!company) return send(res, 404, { error: "Private-company profile not found." });

  // Data-point contract: never add a metric without its value, unit, period,
  // publication date, source URL and evidence classification.
  return send(res, 200, {
    company: { slug, ...company, listingStatus: "private" },
    financials: [],
    fundingRounds: [],
    valuation: null,
    coverage: {
      financialStatements: "not_yet_verified",
      fundingHistory: "not_yet_verified",
      valuation: "not_yet_verified"
    },
    methodology: {
      rule: "A value is displayed only when a traceable source, publication date, reporting period and unit are recorded.",
      valuation: "Private funding-round valuations are not public market capitalisations and are not independently verified fair values.",
      missingData: "Not yet verified by FINTRAX does not mean the company has never disclosed the information."
    },
    retrievedAt: new Date().toISOString()
  });
}

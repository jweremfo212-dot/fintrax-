const PRIVATE_DATA = {
  openai: {
    name: "OpenAI", sector: "Artificial intelligence", website: "https://openai.com/",
    financials: [
      { metric: "Revenue run-rate", value: "$2 billion", unit: "per month", period: "Company statement, March 31, 2026", publicationDate: "2026-03-31", classification: "company_reported_operating_metric", sourceUrl: "https://openai.com/index/accelerating-the-next-phase-ai/", sourceLabel: "OpenAI" }
    ],
    fundingRounds: [
      { date: "2026-03-31", round: "Funding round", amount: "$122 billion committed capital", valuation: "$852 billion post-money", sourceUrl: "https://openai.com/index/accelerating-the-next-phase-ai/", sourceLabel: "OpenAI" }
    ],
    valuation: { metric: "Post-money valuation", value: "$852 billion", unit: "USD", period: "March 31, 2026 funding round", publicationDate: "2026-03-31", classification: "company_reported_transaction_valuation", sourceUrl: "https://openai.com/index/accelerating-the-next-phase-ai/", sourceLabel: "OpenAI" }
    corporateEvents: [{"date":"2023-08-16","type":"Acquisition","title":"Global Illumination team joins OpenAI","detail":"OpenAI announced it had acquired Global Illumination and that the entire team joined to work on core products, including ChatGPT.","url":"https://openai.com/index/openai-acquires-global-illumination/","source":"OpenAI"},{"date":"2024-06-21","type":"Acquisition","title":"Rockset acquired","detail":"OpenAI acquired Rockset to strengthen real-time data indexing, querying and retrieval infrastructure.","url":"https://openai.com/index/openai-acquires-rockset/","source":"OpenAI"},{"date":"2026-04-02","type":"Acquisition","title":"TBPN acquired","detail":"OpenAI announced the acquisition of TBPN as part of its approach to communicating about AI and its impact.","url":"https://openai.com/index/openai-acquires-tbpn/","source":"OpenAI"}]
  },
  databricks: {
    name: "Databricks", sector: "Enterprise software / AI", website: "https://www.databricks.com/",
    financials: [
      { metric: "Revenue run-rate", value: "$8 billion", unit: "annualized USD", period: "Q3 2026 company announcement", publicationDate: "2026-12-16", classification: "company_reported_operating_metric", sourceUrl: "https://www.databricks.com/company/newsroom/press-releases/databricks-surpasses-8-billion-revenue-run-rate-growing-70-year", sourceLabel: "Databricks" },
      { metric: "Year-over-year growth", value: ">70%", unit: "growth rate", period: "Q3 2026 company announcement", publicationDate: "2026-12-16", classification: "company_reported_operating_metric", sourceUrl: "https://www.databricks.com/company/newsroom/press-releases/databricks-surpasses-8-billion-revenue-run-rate-growing-70-year", sourceLabel: "Databricks" }
    ],
    fundingRounds: [
      { date: "2026-12-16", round: "Strategic funding", amount: "$4 billion", valuation: "$236 billion", sourceUrl: "https://www.databricks.com/company/newsroom/press-releases/databricks-surpasses-8-billion-revenue-run-rate-growing-70-year", sourceLabel: "Databricks" }
    ],
    valuation: { metric: "Funding-round valuation", value: "$236 billion", unit: "USD post-money (company-announced)", period: "December 16, 2026 strategic funding", publicationDate: "2026-12-16", classification: "company_reported_transaction_valuation", sourceUrl: "https://www.databricks.com/company/newsroom/press-releases/databricks-surpasses-8-billion-revenue-run-rate-growing-70-year", sourceLabel: "Databricks" }
    corporateEvents: [{"date":"2023-06-13","type":"Team integration","title":"Rubicon team joins Databricks","detail":"Databricks announced that the team behind Rubicon, which was building storage systems for AI, was joining the company.","url":"https://www.databricks.com/blog/welcome-rubicon-databricks-future-ai-storage-and-serving-systems","source":"Databricks"},{"date":"2023-07-19","type":"Acquisition completed","title":"MosaicML acquisition completed","detail":"Databricks completed its acquisition of MosaicML, bringing its generative-AI model training platform and research team into Databricks.","url":"https://www.databricks.com/company/newsroom/press-releases/databricks-completes-acquisition-mosaicml","source":"Databricks"},{"date":"2023-11-06","type":"Acquisition completed","title":"Arcion acquisition completed","detail":"Databricks announced completion of its acquisition of Arcion, a real-time enterprise data replication provider.","url":"https://www.databricks.com/blog/databricks-arcion-real-time-enterprise-data-replication-lakehouse","source":"Databricks"},{"date":"2024-01-30","type":"Team integration","title":"Einblick team joins Databricks","detail":"Databricks welcomed the team behind Einblick, an AI-native collaboration platform for data work.","url":"https://www.databricks.com/blog/welcome-data-intelligence-platform-databricks-einblick","source":"Databricks"},{"date":"2024-06-07","type":"Acquisition completed","title":"Tabular acquisition completed","detail":"Databricks confirmed completion of its acquisition of Tabular, bringing together the creators of Apache Iceberg and Delta Lake.","url":"https://www.databricks.com/blog/databricks-tabular","source":"Databricks"},{"date":"2025-05-14","type":"Acquisition agreement","title":"Agreement to acquire Neon","detail":"Databricks announced an agreement to acquire Neon. This record reflects the announced agreement, not an independently confirmed closing date.","url":"https://www.databricks.com/company/newsroom/press-releases/databricks-agrees-acquire-neon-help-developers-deliver-ai-systems","source":"Databricks"},{"date":"2026-09-24","type":"Acquisition","title":"Row Zero acquired","detail":"Databricks announced it had acquired Row Zero to bring governed spreadsheets into its Genie product experience.","url":"https://www.databricks.com/company/newsroom/press-releases/databricks-acquires-row-zero-bringing-live-governed-spreadsheets","source":"Databricks"}]
  },
  stripe: {
    name: "Stripe", sector: "Financial technology", website: "https://stripe.com/",
    financials: [
      { metric: "Total payment volume", value: "$1.9 trillion", unit: "USD processed on Stripe", period: "FY2025", publicationDate: "2026-02-24", classification: "company_reported_operating_metric_not_revenue", sourceUrl: "https://stripe.com/newsroom/news/stripe-2025-update", sourceLabel: "Stripe" },
      { metric: "Payment volume growth", value: "34%", unit: "year over year", period: "FY2025", publicationDate: "2026-02-24", classification: "company_reported_operating_metric", sourceUrl: "https://stripe.com/newsroom/news/stripe-2025-update", sourceLabel: "Stripe" }
    ],
    valuation: { metric: "Tender-offer valuation", value: "$159 billion", unit: "USD", period: "February 24, 2026 employee tender offer", publicationDate: "2026-02-24", classification: "company_reported_transaction_valuation", sourceUrl: "https://stripe.com/newsroom/news/stripe-2025-update", sourceLabel: "Stripe" }
    corporateEvents: [{"date":"2021-06","type":"Acquisition","title":"TaxJar joins Stripe","detail":"Stripe integrated TaxJar's sales-tax compliance capabilities into Stripe Tax after announcing the acquisition in April 2021.","url":"https://stripe.com/blog/building-stripe-tax","source":"Stripe"},{"date":"2025-02-04","type":"Acquisition completed","title":"Bridge acquisition completed","detail":"Stripe announced completion of its acquisition of Bridge, expanding its stablecoin infrastructure capabilities.","url":"https://stripe.com/newsroom/news/stripe-completes-bridge-acquisition","source":"Stripe"},{"date":"2025-07","type":"Acquisition","title":"Privy acquired","detail":"Stripe's 2025 annual update stated that it acquired Privy, a programmable-wallet infrastructure company, in July 2025.","url":"https://stripe.com/newsroom/news/stripe-2025-update","source":"Stripe"}]
  },
  bytedance: { name: "ByteDance", sector: "Internet / technology", website: "https://www.bytedance.com/" },
  revolut: { name: "Revolut", sector: "Financial technology", website: "https://www.revolut.com/" },
  canva: { name: "Canva", sector: "Design software", website: "https://www.canva.com/" },
  perplexity: { name: "Perplexity", sector: "Artificial intelligence", website: "https://www.perplexity.ai/" },
  "mistral-ai": {
    name: "Mistral AI", sector: "Artificial intelligence", website: "https://mistral.ai/",
    fundingRounds: [
      { date: "2026-09-08", round: "Series D", amount: "€3 billion", valuation: "More than €21 billion post-money", sourceUrl: "https://mistral.ai/news/mistral-makes-sovereign-open-weight-ai-to-frontier/", sourceLabel: "Mistral AI" }
    ],
    valuation: { metric: "Post-money valuation", value: "More than €21 billion", unit: "EUR", period: "September 8, 2026 Series D", publicationDate: "2026-09-08", classification: "company_reported_transaction_valuation", sourceUrl: "https://mistral.ai/news/mistral-makes-sovereign-open-weight-ai-to-frontier/", sourceLabel: "Mistral AI" }
  },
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
    financials: company.financials || [],
    fundingRounds: company.fundingRounds || [],
    corporateEvents: company.corporateEvents || [],
    valuation: company.valuation || null,
    coverage: {
      financialStatements: (company.financials || []).length ? "reported_operating_metrics" : "not_yet_verified",
      fundingHistory: (company.fundingRounds || []).length ? "reported_rounds" : "not_yet_verified",
      valuation: company.valuation ? "reported_transaction_valuation" : "not_yet_verified"
    },
    methodology: {
      rule: "A value is displayed only when a traceable source, publication date, reporting period and unit are recorded.",
      valuation: "Private funding-round valuations are not public market capitalisations and are not independently verified fair values.",
      missingData: "Not yet verified by FINTRAX does not mean the company has never disclosed the information."
    },
    retrievedAt: new Date().toISOString()
  });
}

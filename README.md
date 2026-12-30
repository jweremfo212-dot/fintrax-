# FINTRAX

**A financial intelligence platform for monitoring US stock markets, analysing company financials, comparing equities, and tracking investment portfolios.**

FINTRAX is an early-stage project focused on making market information and company fundamentals easier to explore. The initial interface is a static prototype; it does not yet connect to a market-data provider, database, or brokerage.

## Current implementation

- Responsive financial dashboard prototype with clearly labelled illustrative market figures
- Dedicated company intelligence page at `/company.html`
- Server-side Vercel function at `/api/company` that resolves US tickers and retrieves company facts from SEC EDGAR
- Initial reported fundamentals and derived ratios, with unavailable facts explicitly shown rather than guessed

### SEC EDGAR configuration

The company lookup uses public SEC EDGAR company data and does not require a market-data API key. The server function requires a descriptive SEC-compliant User-Agent value to be configured as the Vercel environment variable `FINTRAX_SEC_USER_AGENT`. Use a project contact address you control, for example: `FINTRAX contact@your-project-domain.com`. Do not put this value in client-side code. Add it in the Vercel project settings for Production and Preview, then redeploy. The endpoint will return a configuration message until this variable is set.

## Earlier prototype elements

- Responsive financial dashboard layout
- US market index overview cards
- Illustrative market-performance chart
- Sample company watchlist and market snapshot
- Research-workspace navigation placeholders
- Explicit labelling of all sample market figures as illustrative

## Planned development

1. **Company intelligence:** expand SEC coverage, validate accounting-tag selection, and add filing-period history.
2. **Market data:** integrate a suitable provider for quotes, historical prices, and market status; show timestamps and source attribution.
3. **Portfolio and accounts:** introduce authentication, watchlists, portfolio tracking, and secure user-specific data.
4. **Advanced research:** add company comparisons, valuation tools, alerts, and relevant financial news.

## Technology direction

The planned production architecture is Next.js and TypeScript for the application, Tailwind CSS for styling, Supabase for authentication and persistent data where appropriate, a licensed market-data API for financial information, and Vercel for deployment. These integrations are not yet present in this prototype.

## Run locally

Open `index.html` in a modern browser to inspect the dashboard layout. The company intelligence page requires deployment on Vercel because its `/api/company` endpoint is a serverless function.

## Data and risk notice

All figures currently shown in the interface are fictional placeholders for layout demonstration. They are not live market data and must not be used to make investment decisions. FINTRAX is a software project and research tool, not investment advice. A production release must document data sources, update frequency, licensing, limitations, and relevant financial-risk disclosures.

## Contribution and security

Do not commit API keys, access tokens, passwords, private financial information, or `.env` files. Use environment variables and server-side secret management when integrations are introduced.

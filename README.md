# FINTRAX

**A financial intelligence platform for monitoring US stock markets, analysing company financials, comparing equities, and tracking investment portfolios.**

FINTRAX is an early-stage financial research project. Its current company research workflow retrieves SEC-reported company facts; market quotes, portfolio accounts, and brokerage connections are not yet implemented.

## Current implementation

- Responsive financial dashboard with clearly labelled illustrative market figures
- Dedicated company intelligence page at `/company.html`
- Server-side Vercel function at `/api/company` that resolves US tickers and retrieves company facts from SEC EDGAR
- Historical annual income statement, balance sheet, and cash-flow line items (up to five available periods, where reported facts are available)
- Key profitability and leverage ratios calculated from selected reported facts
- Missing facts are displayed as unavailable rather than estimated

## SEC EDGAR configuration

The company lookup uses public SEC EDGAR company data and does not require a market-data API key. The server function requires a descriptive SEC-compliant User-Agent value in the Vercel environment variable `FINTRAX_SEC_USER_AGENT`. Keep this configuration server-side; do not place it in client-side code or commit it to GitHub.

## Data methodology and limitations

- The API reads the SEC's company ticker directory and XBRL Company Facts data.
- Annual duration observations are selected by period end, preferring annual filing forms (10-K, 20-F, 40-F) over quarterly filing observations.
- Balance-sheet observations are instant facts selected from annual filing forms (10-K, 20-F, 40-F) by period end; quarterly snapshots are excluded from the annual statement table.
- The statement view displays USD values for up to five available annual periods. It does not yet reconstruct a complete GAAP statement or guarantee identical line-item coverage across issuers.
- SEC tags and reporting practices differ between companies. Some values may be unavailable, and tag mapping requires continued validation.
- Current ratio calculations are deliberately labelled as simplified. Return on equity currently uses the latest reported equity balance, not average equity across the year.
- The interface does not currently provide live stock prices. Dashboard market figures remain illustrative placeholders.

These limitations are part of the current implementation and should be addressed before treating FINTRAX as a production-grade financial analysis service.

## Planned development

1. **Data quality:** strengthen tag mapping, fiscal-period alignment, amended filing handling, and automated tests against multiple issuers.
2. **Market data:** integrate a suitable provider for quotes, historical prices, and market status; show timestamps and source attribution.
3. **Portfolio and accounts:** introduce authentication, watchlists, portfolio tracking, and secure user-specific data.
4. **Advanced research:** add company comparisons, valuation tools, alerts, and relevant financial news.

## Technology direction

The current project uses static HTML/CSS/JavaScript pages and Vercel serverless functions. The longer-term architecture may move to Next.js and TypeScript, with Supabase for authentication and persistent data where appropriate, a licensed market-data API for financial information, and Vercel for deployment. These integrations are not yet present.

## Run locally

Open `index.html` to inspect the dashboard layout. The company intelligence page requires deployment on Vercel because its `/api/company` endpoint is a serverless function.

## Data and risk notice

FINTRAX is a software and research project, not investment advice. SEC-reported figures may be amended, mapped differently, or unavailable for some issuers. Users should verify important figures against the original SEC filing. Market figures currently displayed on the dashboard are fictional placeholders and must not be used to make investment decisions.

## Contribution and security

Do not commit API keys, access tokens, passwords, private financial information, or `.env` files. Use environment variables and server-side secret management for integrations.

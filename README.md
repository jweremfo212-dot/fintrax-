# FINTRAX

**A financial intelligence platform for monitoring US stock markets, analysing company financials, comparing equities, and tracking investment portfolios.**

FINTRAX is an early-stage financial research project. Its company research workflow retrieves SEC-reported company facts. A protected private Twelve Data quote workspace is implemented for personal use. Public quote display remains disabled. Portfolio accounts and brokerage connections are not implemented.

## Current implementation

- Responsive financial dashboard; public market figures remain non-live placeholders and are labelled as such
- Protected private market workspace with provider-neutral quote retrieval for up to 30 user-selected symbols per request; supports Alpaca IEX snapshots and Twelve Data, with provider event timestamps shown per quote
- Protected private index endpoint at `/api/market-indices`, designed to retrieve S&P 500, Dow Jones Industrial Average, Nasdaq Composite, Nasdaq-100 and VIX snapshots from Massive; live values remain unavailable until an eligible Massive index subscription and `MASSIVE_API_KEY` are configured
- Private quote endpoint requires the `FINTRAX_MARKET_TEST_TOKEN` header and keeps the provider API key server-side
- Public quote API remains disabled unless `FINTRAX_MARKET_DATA_PUBLIC_DISPLAY=true` is deliberately configured after the required commercial rights are confirmed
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
- The private market workspace supports Alpaca IEX (when ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY are configured) and Twelve Data (TWELVE_DATA_API_KEY). Automatic mode prefers Alpaca when credentials exist, otherwise Twelve Data. Alpaca Basic is real-time IEX-only, not consolidated SIP; its snapshot API is not an all-market WebSocket stream. Twelve Data limits and quote coverage remain plan-dependent. The public dashboard does not display live quotes.
- Twelve Data's individual Basic plan is intended for personal/internal use and permits a dashboard that only the account holder sees. Its current Basic allowance and per-symbol credit costs constrain multi-symbol polling; use conservative refresh intervals and do not assume every symbol can be refreshed at the same frequency. The private page uses a 15-minute polling interval when Twelve Data is selected.
- Twelve Data's published US coverage description distinguishes venue-sampled real-time quotes (about 5% of US trading volume) from consolidated full-market real-time data (100%, subject to a separate dataset/licence). Quote availability and latency depend on the subscription and exchange entitlements.
- Twelve Data does not currently provide the index feed needed for FINTRAX's private index board. Dow Jones Industrial Average, Nasdaq Composite and S&P 500 require a separate index-data provider and the appropriate personal-use subscription.
- Massive (formerly Polygon.io) lists an individual Indices Advanced plan at $99/month for real-time index data. Its individual-use index catalogue includes Nasdaq Composite, S&P 500 and Dow Jones feeds; availability and exact symbols should be checked against the purchased plan before enabling the integration.
- Alpaca Basic provides real-time IEX-only US stock and ETF data, with a 30-symbol WebSocket subscription limit; FINTRAX currently uses REST snapshots for private quote checks. A future WebSocket service is needed for continuous streaming. The SEC exchange directory powers US public-company search; it is not a universal global security master and does not guarantee coverage of every ETF, fund, ADR or international listing.\n- The private page is not intended to provide data to other users. Do not expose the private access code, provider keys, or private quote endpoint to visitors. Public display requires a separate commercial data agreement and applicable exchange rights.

These limitations are part of the current implementation and should be addressed before treating FINTRAX as a production-grade financial analysis service.

## Planned development

1. **Data quality:** strengthen tag mapping, fiscal-period alignment, amended filing handling, and automated tests against multiple issuers.
2. **Market coverage:** add a normalized global security master, ETF/fund directories, international exchange listings, pagination and exchange/asset-class filters; source coverage and licensing must be recorded per instrument.\n3. **Private market data:** connect the existing Massive index endpoint by configuring `MASSIVE_API_KEY` after activating an eligible real-time personal-use index subscription; validate each index entitlement and implement streaming if needed.
4. **Portfolio and accounts:** introduce authentication, watchlists, portfolio tracking, and secure user-specific data.
5. **Advanced research:** add company comparisons, valuation tools, alerts, and relevant financial news.

## Technology direction

The current project uses static HTML/CSS/JavaScript pages and Vercel serverless functions. The longer-term architecture may move to Next.js and TypeScript, with Supabase for authentication and persistent data where appropriate, a licensed market-data API for financial information, and Vercel for deployment. These integrations are not yet present.

## Run locally

Open `index.html` to inspect the dashboard layout. The company intelligence page requires deployment on Vercel because its `/api/company` endpoint is a serverless function.

## Data and risk notice

FINTRAX is a software and research project, not investment advice. SEC-reported figures may be amended, mapped differently, or unavailable for some issuers. Users should verify important figures against the original SEC filing. Market figures currently displayed on the public dashboard are fictional placeholders and must not be used to make investment decisions.

## Contribution and security

Do not commit API keys, access tokens, passwords, private financial information, or `.env` files. Use environment variables and server-side secret management for integrations.

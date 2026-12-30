# FINTRAX

**A financial intelligence platform for monitoring US stock markets, analysing company financials, comparing equities, and tracking investment portfolios.**

FINTRAX is an early-stage project focused on making market information and company fundamentals easier to explore. The initial interface is a static prototype; it does not yet connect to a market-data provider, database, or brokerage.

## Current prototype

- Responsive financial dashboard layout
- US market index overview cards
- Illustrative market-performance chart
- Sample company watchlist and market snapshot
- Research-workspace navigation placeholders
- Explicit labelling of all sample market figures as illustrative

## Planned development

1. **Foundation:** establish the application structure, design system, and responsive navigation.
2. **Market data:** integrate a reliable provider for quotes, historical prices, and market status; show timestamps and source attribution.
3. **Company intelligence:** add financial statements, profitability, growth, leverage, valuation ratios, and company profiles.
4. **Portfolio and accounts:** introduce authentication, watchlists, portfolio tracking, and secure user-specific data.
5. **Advanced research:** add company comparisons, valuation tools, alerts, and relevant financial news.

## Technology direction

The planned production architecture is Next.js and TypeScript for the application, Tailwind CSS for styling, Supabase for authentication and persistent data where appropriate, a licensed market-data API for financial information, and Vercel for deployment. These integrations are not yet present in this prototype.

## Run locally

Open `index.html` in a modern browser. No build step or dependencies are required for the current static prototype.

## Data and risk notice

All figures currently shown in the interface are fictional placeholders for layout demonstration. They are not live market data and must not be used to make investment decisions. FINTRAX is a software project and research tool, not investment advice. A production release must document data sources, update frequency, licensing, limitations, and relevant financial-risk disclosures.

## Contribution and security

Do not commit API keys, access tokens, passwords, private financial information, or `.env` files. Use environment variables and server-side secret management when integrations are introduced.

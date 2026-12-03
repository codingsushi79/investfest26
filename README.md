# InvestFest - Redistributable Trading Game

A fully configurable stock trading simulation game built for Vercel. Operators can customize branding, enable/disable features, and set trading parameters to create their own version of the game.

## Features

- **Configurable Branding**: Set custom title and description
- **Feature Toggles**: Enable/disable different game features
- **Flexible Trading**: Configurable sell-to-market percentage and starting balance
- **User Management**: Registration and authentication
- **Live Market**: Prices that react to every order and drift back to fair value
- **IPOs**: Fund companies before they list; the raise becomes their treasury
- **Corporate Dashboard**: CEOs build factories, pay dividends, publish press releases
- **Trading System**: Market orders with price impact, plus peer-to-peer offers
- **Leaderboards**: Portfolio value rankings
- **Admin Controls**: Price updates, user management, and event controls

## Configuration

Create `.env.local` with the following variables:

### Required (Server-side only)
```
DATABASE_URL=postgresql://user:password@host:5432/investfest
NEXTAUTH_SECRET=your-random-secret-key-here
```

### Branding (Client-side accessible)
```
NEXT_PUBLIC_APP_TITLE=Your Game Title
NEXT_PUBLIC_APP_DESCRIPTION=Your game description
```

### Trading Settings
```
SELL_TO_MARKET_PERCENTAGE=90        # Percentage users receive when selling (default: 90)
STARTING_BALANCE=1000               # Starting cash for new users (default: 1000)
```

### Feature Toggles (Server-side)
```
FEATURE_TRADING=true               # Enable/disable trading functionality
FEATURE_LEADERBOARD=true           # Enable/disable leaderboard
FEATURE_PORTFOLIOS=true            # Enable/disable portfolio views
FEATURE_OFFERS=true                # Enable/disable trading offers system
FEATURE_COMPANY_VALUES=true        # Enable/disable company values page
FEATURE_ADMIN_PRICE_UPDATES=true   # Enable/disable admin price updates
FEATURE_USER_PROFILES=true         # Enable/disable user profiles
FEATURE_USER_REGISTRATION=true     # Enable/disable user registration
FEATURE_ANALYTICS=true             # Enable/disable analytics
```

### Feature Toggles (Client-side - NEXT_PUBLIC_ prefix required)
```
NEXT_PUBLIC_FEATURE_TRADING=true    # Client-side access to trading feature toggle
NEXT_PUBLIC_FEATURE_LEADERBOARD=true
NEXT_PUBLIC_FEATURE_PORTFOLIOS=true
NEXT_PUBLIC_FEATURE_OFFERS=true
NEXT_PUBLIC_FEATURE_COMPANY_VALUES=true
NEXT_PUBLIC_FEATURE_ADMIN_PRICE_UPDATES=true
NEXT_PUBLIC_FEATURE_USER_PROFILES=true
NEXT_PUBLIC_FEATURE_USER_REGISTRATION=true
NEXT_PUBLIC_FEATURE_ANALYTICS=true
```

### Authentication
```
OP_USERNAME=operator                # Username for operator/admin access (server-side)
NEXT_PUBLIC_OP_USERNAME=operator    # Same username for client-side access
REQUIRE_EMAIL_VERIFICATION=true    # Require email verification for registration
RESEND_API_KEY=re_...              # Resend API key for verification/reset emails
EMAIL_FROM="InvestFest <noreply@your-domain.com>"  # Verified sender address
```

### Security
```
ENABLE_RATE_LIMITING=true          # Enable DDoS protection
MAX_REQUESTS_PER_MINUTE=60         # Rate limiting threshold
```

## Stack

- Next.js App Router + TypeScript + Tailwind (v4)
- Custom authentication (bcrypt, JWT sessions)
- Prisma (PostgreSQL)
- Recharts for price charts
- Zod for configuration validation

## Setup

### Database
```bash
npm install
npx prisma generate
npx prisma migrate dev
```
On first run the app seeds the 8 house companies, trading at $100.

### Development
```bash
npm run dev
```
Visit `http://localhost:3000` and create an account or sign in.

## How the market works

### Live, volume-driven prices
There are no price periods any more. Every market order trades against a market
maker and moves the price with its size: buying `n` shares multiplies the price
by `e^(n / depth)`, selling divides it by the same, and the trader pays the
average price along the way. An instant round trip breaks even before the sell
fee, so nobody can pump a stock and sell into their own pump.

Between trades the price drifts back toward **fair value** (half-life set by
`MARKET_REVERSION_HALF_LIFE_MINUTES`) with a small wiggle on top. Nothing runs in
the background: the price at any moment is computed from the last anchor, so
every request agrees on it.

Nobody sets a price, not even the operator. **Fair value per share** =
(treasury + half of what's been spent on factories +
`CORP_EARNINGS_MULTIPLE_HOURS` of committed profit) ÷ shares outstanding, so a
stock is worth what its CEO builds, and trading volume moves it around that.

### IPOs
A company starts life in its IPO. Players subscribe at a fixed offer price and
their cash is held in escrow (it still counts toward their portfolio, and they
can withdraw before listing). When the CEO or operator lists it, subscribers get
their shares and the company's treasury is exactly what was raised.

### Corporate dashboard (`/corp`)
The CEO spends the treasury on factories for ten product lines (putty,
hoodies, earbuds, glasses, fireflies, learning, cloud, hoverboards, skybikes,
mooncheese), from cheap and quick to expensive and lucrative. Factories take time
to build, then earn every second the market is open. CEOs can upgrade and sell sites, pay dividends to
every shareholder (the price drops by the dividend), and publish press releases.
Players can found one company each (`CORP_MAX_COMPANIES_PER_FOUNDER`).

### Operator console (`/admin`)
- Open or close the market. Closed means no trading, no IPO subscriptions, and
  production paused; build timers resume where they left off.
- Grant or fine a treasury, halt a stock, assign a CEO.
- Add companies: open an IPO book, or list one directly at a chosen price.

### Upgrading an existing game
`prisma migrate deploy` keeps each company's current price and turns its market
value (price × shares) into its treasury, so the price is unchanged but now
backed by cash a CEO can build with. Old period prices become chart history.
Assign CEOs from the operator console.

## Pages

- `/` - Dashboard: net worth, positions with P&L, movers, open IPOs
- `/markets` - Every listed stock, live, with sparklines and volume
- `/markets/[symbol]` - Chart, order ticket, time & sales, fundamentals
- `/ipo` - Open IPO books
- `/corp` and `/corp/[symbol]` - Found a company, and the CEO dashboard
- `/admin` - Operator console
- `/leaderboard`, `/portfolios`, `/offers`, `/crypto`, `/firms`, `/news`, `/profile`
- `/signin` - Authentication page for login/registration (if enabled)

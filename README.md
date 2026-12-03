# InvestFest - Redistributable Trading Game

A fully configurable stock trading simulation game built for Vercel. Operators can customize branding, enable/disable features, and set trading parameters to create their own version of the game.

## Features

- **Configurable Branding**: Set custom title and description
- **Feature Toggles**: Enable/disable different game features
- **Flexible Trading**: Configurable sell-to-market percentage and starting balance
- **User Management**: Registration and authentication
- **Live Market**: Prices that react to every order and drift back to fair value
- **One shared IPO**: Every company goes public at once; each raise becomes a treasury
- **Corporate Dashboard**: Owners the operator assigns build factories, pay dividends, publish press releases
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
On first run the app seeds the 8 house companies into the IPO.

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
stock is worth what its owners build, and trading volume moves it around that.

### One IPO for every company
A game starts in its IPO. Every company takes subscriptions at its offer
price at the same time; players' cash is held in escrow (it still counts
toward their portfolio) and they can withdraw until launch. When the operator
launches the market, every company lists in the same moment: subscribers get
their shares, each company's treasury is exactly what it raised, and trading
opens for everyone together. Launch is refused while any company has no
investors.

### Owners and the corporate dashboard (`/corp`)
Companies can't be created by players. The operator assigns owners by email,
and a company can have several. Whoever signs in with an owner's email runs
that company: they spend the treasury on factories for ten product lines
(putty, hoodies, earbuds, glasses, fireflies, learning, cloud, hoverboards,
skybikes, mooncheese), upgrade or sell them, pay dividends, and publish press
releases. Factories take time to build, then earn every second the market is
open.

### Operator console (`/admin`)
- Assign and remove owner emails for each company.
- During the IPO: set each company's offer price and share cap, then launch
  the market.
- After launch: open or close the market (closed means no trading and no
  production; build timers resume where they left off), grant or fine a
  treasury, and halt a stock.

### Upgrading an existing game
`prisma migrate deploy` brings an existing database up to date. A game where
nobody holds shares yet is put into the shared IPO; one already under way
keeps trading, with each company's market value as its treasury. Assign owners
from the operator console.

## Pages

- `/` - Dashboard: net worth, positions with P&L, movers, open IPOs
- `/markets` - Every listed stock, live, with sparklines and volume
- `/markets/[symbol]` - Chart, order ticket, time & sales, fundamentals
- `/ipo` - The shared IPO, before the market launches
- `/corp` and `/corp/[symbol]` - The owner dashboard for your company
- `/admin` - Operator console
- `/leaderboard`, `/portfolios`, `/offers`, `/crypto`, `/firms`, `/news`, `/profile`
- `/signin` - Authentication page for login/registration (if enabled)

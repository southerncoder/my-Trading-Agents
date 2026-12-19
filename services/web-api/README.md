# TradingAgents Web API

Express.js backend API server for the TradingAgents web frontend with comprehensive security features.

## Features

- **REST API**: Express.js 5.x with TypeScript
- **WebSocket**: Real-time updates for analysis progress
- **HTTPS Support**: Local development certificates with mkcert
- **Security**: Comprehensive protection with Helmet.js, CORS, rate limiting
- **Input Validation**: Zod schemas with security pattern detection
- **Rate Limiting**: API abuse prevention with configurable limits
- **Mock Data**: Simulated trading analysis for development

## Quick Start

### Basic Setup (HTTP)
```bash
# Install dependencies
npm install

# Start development server
npm run dev
```

### Secure Setup (HTTPS)
```bash
# Generate local SSL certificates
npm run generate-certs          # Linux/macOS
npm run generate-certs:windows  # Windows PowerShell

# Start with HTTPS enabled
npm run dev:https
```

### Production Build
```bash
# Build for production
npm run build

# Start production server
npm start              # HTTP
npm run start:https    # HTTPS
```

## API Endpoints

### Health Check
- `GET /api/health` - System health and status

### Symbol Search
- `GET /api/symbols/search?q=query` - Search for trading symbols

### Analysis
- `POST /api/analysis` - Request new trading analysis
- `GET /api/analysis/:id/status` - Get analysis status
- `GET /api/analysis/:id/result` - Get analysis results

### WebSocket
- `WS /ws` - Real-time updates for analysis progress

## Development

The API server runs on `http://localhost:3001` and accepts requests from `http://localhost:3000` (frontend).

### Environment Variables

Create `.env.local` file:

```bash
# Server Configuration
PORT=3001
NODE_ENV=development

# Security Configuration
HTTPS_ENABLED=true
FRONTEND_URL=https://localhost:3000
ALLOWED_ORIGINS=https://localhost:3000,https://127.0.0.1:3000

# Rate Limiting (optional - has defaults)
API_RATE_LIMIT_MAX=1000          # Development: more lenient
ANALYSIS_RATE_LIMIT_MAX=100      # Development: more lenient
```

### Security Features

#### ✅ Implemented Security
- **CORS Protection**: Restricts API access to authorized origins
- **Rate Limiting**: Prevents API abuse (100 req/15min, 10 analysis/5min)
- **Input Validation**: Zod schemas with XSS/injection protection
- **Security Headers**: Comprehensive browser protection with Helmet.js
- **HTTPS Support**: Local development certificates with mkcert/OpenSSL
- **Request Monitoring**: Security event logging and suspicious activity detection

#### 🔒 HTTPS Configuration
```bash
# Generate certificates (automatic)
npm run generate-certs          # Uses mkcert (recommended) or OpenSSL fallback

# Manual certificate generation with mkcert
mkcert -install
mkcert -key-file certs/api-key.pem -cert-file certs/api-cert.pem localhost 127.0.0.1 ::1

# Enable HTTPS
export HTTPS_ENABLED=true
npm run dev:https
```

#### 🛡️ Security Monitoring
The API automatically detects and logs:
- XSS injection attempts
- SQL injection patterns  
- Directory traversal attempts
- Code injection attempts
- Rate limit violations
- Unauthorized origin requests

### Mock Analysis Flow

The API simulates the 4-phase TradingAgents analysis:

1. **Phase 1: Intelligence** (4 agents)
   - Market Analyst
   - Social Analyst  
   - News Analyst
   - Fundamentals Analyst

2. **Phase 2: Research** (3 agents)
   - Bull Researcher
   - Bear Researcher
   - Research Manager

3. **Phase 3: Risk Assessment** (4 agents)
   - Risky Analyst
   - Safe Analyst
   - Neutral Analyst
   - Portfolio Manager

4. **Phase 4: Trading Decision** (1 agent)
   - Learning Trader

Each phase takes 2-5 seconds per agent with real-time WebSocket updates.

## Integration with TradingAgents

To integrate with the actual TradingAgents system:

1. Replace mock analysis in `src/routes/analysis.ts` with calls to the actual trading-agents service
2. Connect to real market data providers for symbol search
3. Implement proper error handling and logging
4. Add authentication if needed

## Production Deployment

### Security Checklist
- [x] **HTTPS Enabled**: Production SSL certificates configured
- [x] **CORS Configured**: Only production domains allowed
- [x] **Rate Limiting**: Production limits enforced (100 req/15min)
- [x] **Security Headers**: Comprehensive protection enabled
- [x] **Input Validation**: All endpoints protected against injection
- [x] **Security Monitoring**: Logging and alerting configured

### Production Configuration
```bash
# Production environment
NODE_ENV=production
HTTPS_ENABLED=true
FRONTEND_URL=https://your-domain.com
ALLOWED_ORIGINS=https://your-domain.com

# Security settings
API_RATE_LIMIT_MAX=100           # Production: strict limits
ANALYSIS_RATE_LIMIT_MAX=10       # Production: strict limits
```

### Additional Production Steps
1. Install production SSL certificates (Let's Encrypt, commercial CA)
2. Configure reverse proxy (nginx) with additional security headers
3. Set up monitoring and alerting for security events
4. Implement log aggregation and analysis
5. Regular security audits and dependency updates

## Authentication Architecture

### Current: No Authentication (MVP)
- **Local Development**: Direct API access for single-user scenarios
- **Security**: CORS, rate limiting, input validation, HTTPS

### Future: Planned Authentication Phases
1. **Phase 1 (3-6 months)**: Simple file-based authentication
2. **Phase 2 (6-12 months)**: Database authentication with JWT
3. **Phase 3 (12+ months)**: Enterprise SSO and compliance features

See `docs/AUTHENTICATION-ARCHITECTURE.md` for detailed planning.

## Technology Stack

- **Express.js 5.x** - Web framework
- **TypeScript** - Type safety
- **WebSocket (ws)** - Real-time communication
- **Zod** - Request validation and security
- **Helmet** - Comprehensive security headers
- **express-rate-limit** - API rate limiting
- **CORS** - Cross-origin request control
- **UUID** - Unique identifiers
- **Node.js HTTPS** - SSL/TLS support

## Documentation

- **[Security Setup Guide](docs/SECURITY-SETUP.md)** - Comprehensive security configuration
- **[Authentication Architecture](docs/AUTHENTICATION-ARCHITECTURE.md)** - Future authentication planning
- **[Certificate Management](certs/README.md)** - HTTPS certificate setup
## Nightly brief endpoints

Read-only views of the nightly ledger (`data/ledger/decisions.jsonl`), used by the Today page.

| Endpoint | Returns |
|---|---|
| `GET /api/nightly/dates` | Ledger dates, newest first |
| `GET /api/nightly/latest` | The newest night: rows, summary, and a `stale` flag |
| `GET /api/nightly/:date` | One night (`YYYY-MM-DD`) |

The ledger path comes from `NIGHTLY_LEDGER_PATH` (default `/app/data/ledger/decisions.jsonl`). In Docker, `./data` is mounted read-only at `/app/data`; this service never writes to it. A night is `stale` when it is older than the most recent weekday night (after 6 PM Chicago time the current weekday counts). `skipped_lines` counts ledger lines that could not be read.

### Stock detail

`GET /api/nightly/stock/:ticker?date=YYYY-MM-DD` returns the ticker's history across ledger nights and that night's 12 stage write-ups (from `<NIGHTLY_LOGS_PATH>/<date>/pipeline.json`, default `/app/logs/nightly`). `stages` is `null` when that night's write-ups are missing. Tickers must match `^[A-Z][A-Z0-9.\-]{0,9}$`.

### Watchlist and run status (read-only)

- `GET /api/watchlist` - the stocks in `data/watchlist/watchlist.json` (mounted read-only at `/app/data`, override with `WATCHLIST_PATH`), each joined to its latest ledger call (`latest` is `null` if never analysed), plus counts by schedule. An unreadable file returns `available: false`, not an error. It also returns `pending`, the changes still waiting for the next nightly run.
- `POST /api/watchlist/requests` - ask to add a stock (`{action:"add", ticker, list:"core"|"brands", cadence, lesson?}`) or change a schedule (`{action:"set_cadence", ticker, cadence}`). The API never edits `watchlist.json`: it appends one line to `data/requests/watchlist.jsonl` (mounted at `/app/requests`, override with `WATCHLIST_REQUESTS_PATH`), and `tools/nightly-run.ps1` applies the queue at the start of the next run and records each result in `watchlist.done.jsonl`. Replies: 202 `{id}`, 400 invalid, 404 unknown stock, 409 already listed or already pending, 415 not JSON, 429 more than 25 waiting. There is no remove.
- `GET /api/nightly/status` - the newest night's `status.txt` lines (the local `Page:` line is dropped) and the models recorded for the newest ledger night. Either part is `null` when missing.

### Scorecard

`npm run score` (in `services/web-api`, run on your PC) scores every ledger call and writes `logs/nightly/scorecard.json`; `tools/nightly-run.ps1` runs it after each brief (non-fatal, output in `logs/nightly/score.log`). It reads daily history from the yahoo-finance service; `nightly-run.ps1` sets `YAHOO_URL` from the port Compose publishes, and a hand run must set it.

- Horizons of 1, 3 and 5 trading days from the call-day close, counted only once matured, as excess return over SPY.
- Trigger calls: a breakout fills at the higher of the open and the trigger, a pullback at the lower; touching the walk-away price first cancels the call.
- If history cannot be fetched, the previous `scorecard.json` is kept and the script exits non-zero.
- `GET /api/nightly/scorecard` serves the file (`{ scorecard: null }` when absent). This supersedes `tools/score-ledger.ps1`.

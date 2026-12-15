# TradeLedger — Cloud-Synced Trading Journal

TradeLedger is an offline-first trading journal and risk-estimation web app built with HTML5, CSS3 and vanilla JavaScript. It can run as a Telegram Mini App or in a normal browser. Signed-in users can synchronize account records and linked trade screenshots with a private Supabase cloud project; local browser storage remains the immediate working copy. The static frontend is hosted separately from the authentication and data services.

## 1. Run it on Windows

1. Download `trading-journal.zip` and choose **Extract All**.
2. Open the extracted `trading-journal` folder.
3. In File Explorer, click the address bar, type `cmd`, and press Enter.
4. Run `py -m http.server 8000`.
5. Open `http://localhost:8000` in Edge or Chrome.
6. To stop the local server, return to Command Prompt and press Ctrl+C.

A local HTTP server is recommended because browser modules and IndexedDB behave more consistently on `localhost` than when opening the HTML file directly.

## 2. Included features

### Dashboard
- Personal statistics calculated from saved records, not fabricated sample performance.
- Today, this week, this month, last month and all-time performance period selector.
- Open/planned trade counts, win rate, realized net P&L, gross profit/loss, profit factor, average results and largest winners/losers.
- Monthly realized P&L trend and recent trade list.

### Beginner-friendly XAUUSD risk calculator
- Screenshot-inspired Buy/Long and Sell/Short controls.
- **Risk by lot size:** compare 0.01, 0.02, 0.05, 0.10, 0.20, 0.50, 1.00 and selected lot sizes.
- **Lot size by risk:** calculate a suggested lot size from balance, risk percentage and stop distance; round DOWN to the configured lot step.
- Estimated loss, configured costs, account risk, potential profit, risk/reward, risk budget and over-budget warning.
- Transfer values into the Trade Planner and copy the suggested lot size.
- Broker contract details are kept in Settings, not the everyday calculator panel.

### Instrument profiles and costs
- Editable symbol, category, quote currency, contract size, min lot, lot step, max lot, tick size/value, variable costs, fixed costs and broker notes.
- Default XAUUSD profile uses an illustrative 100-ounce contract per standard lot.
- No profile is silently assumed for other symbols; create and verify the correct profile before relying on calculations.

### Trade Planner
- Create, edit, duplicate, delete and transfer plans to the journal.
- Planned direction, entry, stop, target, lot size, account balance, risk %, strategy, setup description, market conditions, invalidation conditions and notes.

### Trade Journal
- Create, view in table, edit, duplicate and delete Planned, Open, Closed and Cancelled records.
- Entry/exit dates and prices, SL/TP, lot size, balance, planned risk, actual realized P&L, costs, strategy, setup, session, entry/exit reasoning, tags, emotions and rule-following assessment.
- Search notes/symbol and filter by status, direction and strategy.
- Open trades are never included in realized P&L. Closed results use the manually entered realized P&L.

### Screenshots and psychology review
- Attach one JPG, PNG or WebP screenshot per trade (maximum 2 MB per image).
- Images are stored in browser IndexedDB, separately from journal metadata.
- View a saved chart from the journal and include images in JSON backups.
- Record emotions before/during/after, plan-following, stop discipline, excess risk, entry timing, stop movement, early exits, revenge trading, FOMO, calm/focus and review notes.

### Calendar
- Monthly navigation and selected-day trade list.
- Daily realized P&L uses the actual exit date; closed records without an exit date are not assigned to a calendar day.
- Best/worst displayed daily P&L and winning/losing day counts.

### Analytics
- Closed-trade win rate, net P&L, gross profit/loss, profit factor, average winner/loser, break-even count and current win/loss streak.
- P&L by instrument, strategy, session, pre-trade emotion and rule-following assessment.
- Cumulative realized P&L display.
- Psychology and grouping results are descriptive patterns only, not evidence of causation or predictions.

### Backup and restore
- JSON export/restore includes settings, instrument profiles, plans, journal records and supported screenshots.
- Restore validates the structure and asks before replacing existing local data.
- CSV export, CSV template download and CSV import with duplicate detection; import adds rows and skips likely duplicates.
- Strongly confirmed local data reset.

### Other
- Dark and light themes.
- Responsive desktop/mobile layout.
- Telegram Web App SDK readiness/viewport integration and normal-browser fallback.
- Schema-versioned local data with a basic v1-to-v2 field migration.

## 3. Important risk calculation assumptions

The simple model used when it is appropriate is:

- Price distance = absolute(entry − stop)
- Gross loss = price distance × contract size × lots
- Estimated total loss = gross loss + configured fixed and per-lot costs
- Account risk = estimated total loss ÷ account balance × 100
- Risk budget = account balance × risk percentage ÷ 100

For the default illustrative XAUUSD profile, 1.00 lot represents 100 troy ounces. Under that example, a $1.00 price move is approximately $100 per 1.00 lot, or $1 per 0.01 lot. **This is not a promise that your broker uses these specifications.** Verify your own broker/account contract size, tick value, minimum lot, lot step, commission, spread and other charges before relying on any result.

The current risk engine does not automatically convert quote currency into account currency, fetch live prices, or calculate all Forex/crypto/CFD contract types from tick-value specifications. If the configured simple contract-size model is not appropriate for an instrument, do not use the result. Costs are included only when you enter them. Stop execution may differ due to slippage, gaps and market conditions. Estimates are not guarantees, financial advice, trade signals or trade execution.

## 4. Privacy, authentication and data storage

- TradeLedger uses Supabase Authentication for email-based sign-in.
- Each signed-in user has a separate local browser data scope. Journal metadata and preferences are saved locally first, then synchronized to that user's private Supabase account records when online.
- Linked trade screenshots are stored locally in IndexedDB and synchronized to a private Supabase Storage bucket. Storage access is restricted by user-specific folder policies.
- Supabase Row Level Security policies restrict account rows to their owning authenticated user. The browser uses only the public/publishable Supabase key; privileged secret keys must never be placed in this repository or frontend code.
- Offline changes remain on the device and are queued for retry when connectivity returns. Review any sync conflict before choosing which version to keep.
- Cloud recovery is designed to restore data when a user's local workspace is empty; keep independent JSON backups as an additional recovery option.
- Clearing browser data can remove the local copy. Export backups regularly and store them securely.
- A backup file may contain private trade details and chart images; protect it accordingly.
- The current synchronization implementation is not a substitute for a production security review, tested disaster-recovery plan, or formal service-level guarantee. Do not describe the app as broker-connected, real-time market-data connected, or trade-executing.

## 5. Free GitHub Pages deployment

1. Create/sign in to a free GitHub account at https://github.com.
2. Create a repository such as `tradeledger`.
3. Extract the ZIP. Upload the **contents** of the `trading-journal` folder into the repository root so `index.html` is at the root.
4. Open repository **Settings → Pages**.
5. Under Build and deployment, choose **Deploy from a branch**, select `main` and `/ (root)`, then Save.
6. Wait for GitHub Pages to publish. Copy the HTTPS URL shown in Pages, usually `https://YOUR-USERNAME.github.io/tradeledger/`.
7. Open the URL on desktop and mobile. Test journal storage, backup and screenshots.

No paid domain is required.

## 6. Telegram Mini App setup

For a dedicated step-by-step deployment checklist, see [TELEGRAM-SETUP.md](TELEGRAM-SETUP.md).


1. In Telegram, open **@BotFather** and send `/newbot`.
2. Follow the prompts. BotFather gives you a bot token. Keep it private; **never paste the token into this static app or public repository**.
3. Deploy TradeLedger to a public HTTPS URL using the GitHub Pages steps above.
4. In BotFather, use `/mybots`, select the bot, then find **Bot Settings → Configure Mini App** (menu wording may change) and set the HTTPS URL. If available, configure the Main Mini App URL.
5. Launch the app from Telegram and test on Telegram Desktop and a phone.

This is a static Mini App frontend with email authentication and Supabase-backed account synchronization. Telegram launch does not itself authenticate a TradeLedger account; users sign in through the app. The app does not connect to a broker, fetch live market prices, or execute trades. Payment processing and subscription entitlements are not yet integrated.

## 7. Folder structure

```text
trading-journal/
├── index.html
├── style.css
├── README.md
├── package.json
├── js/
│   ├── app.js
│   ├── analytics.js
│   ├── attachments.js
│   ├── calendar.js
│   ├── calculator.js
│   ├── import-export.js
│   ├── journal.js
│   ├── planner.js
│   ├── settings.js
│   ├── storage.js
│   └── utils.js
├── samples/
│   └── trades-template.csv
└── tests/
    └── core.test.js
```

## 8. Test report

Automated tests run with `node --test` (Node.js is only needed to run tests, not to use the app):

- XAUUSD illustrative loss/reward math — passed.
- Buy/Sell stop-side validation — passed.
- Lot-step downward rounding and risk-budget constraint — passed.
- Minimum-lot-over-budget warning — passed.
- CSV commas, escaped quotes and embedded line breaks — passed.
- Analytics excludes open trades from realized P&L — passed.
- All JavaScript modules pass `node --check` syntax validation.

Not independently verified in this environment: live Exness contract settings, actual GitHub Pages publication, Telegram BotFather setup, cross-device synchronization (not implemented), and all browser-specific screenshot storage quotas. The browser application should still be tested locally before relying on it for real trade decisions.

## 9. Test commands (optional)

```bash
node --test
```

Node.js is not required to run the actual application.


## 10. Subscription foundation

The repository includes a secure, provider-neutral subscription database foundation. It is not active until its SQL migration is applied in Supabase. No payment provider, checkout, subscription price, or paid feature restriction is currently enabled. See [Subscription foundation](docs/SUBSCRIPTIONS.md) before applying the migration.

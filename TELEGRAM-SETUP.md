# TradeLedger Telegram Mini App — setup guide

This project already loads the official Telegram Web App JavaScript bridge from Telegram and calls `ready()` and `expand()` when opened inside Telegram. It also remains usable in a normal browser.

## What this version does

- Opens as a Telegram Mini App from your bot's Main Mini App button or menu button after you configure the URL in BotFather.
- Uses Telegram's Web App viewport integration where available.
- Keeps the complete TradeLedger frontend: dashboard, beginner-friendly estimated XAUUSD risk calculator, journal, planner, calendar, analytics, settings, screenshots and backup/restore.
- Does not need a bot token in the frontend and does not send your journal data to a server.

## Important data-storage limitation

This is the local-storage version. Trade records and preferences are saved in the browser storage belonging to the Telegram WebView/browser on that device; screenshots use IndexedDB. It does **not** provide cross-device cloud sync or guaranteed recovery if app/browser data is cleared. Export JSON backups regularly and store them somewhere safe.

Do not treat Telegram's `initDataUnsafe` values as authentication. If you later add cloud accounts or server-side data, a backend must validate Telegram's raw `initData` signature before trusting a Telegram user identity. Never put a Telegram bot token in this static frontend or a public repository.

## Publish free static hosting with GitHub Pages

1. Create a GitHub account and a new repository, for example `tradeledger`.
2. Upload the **contents** of this project folder to the repository root. `index.html` must be at the root.
3. In the repository, open **Settings → Pages**.
4. Choose **Deploy from a branch**, select `main` and `/(root)`, then save.
5. Wait for GitHub Pages to publish. Copy the HTTPS URL shown there, for example `https://YOUR-USERNAME.github.io/tradeledger/`.
6. Open that URL in a normal browser first. Test navigation, calculator, adding a trade, attaching a screenshot, and JSON backup/restore.

## Connect the Telegram bot

1. Open Telegram and search for the verified `@BotFather` account.
2. Send `/newbot` and follow the prompts to create a bot. Choose a display name and a unique username ending in `bot`.
3. BotFather will provide a bot token. Keep it private. You do not need to paste it into this project for a static Mini App launch.
4. In BotFather, use `/mybots`, choose your bot, and open **Bot Settings → Configure Mini App**. Set the Main Mini App URL to the HTTPS GitHub Pages URL. Menu labels may change slightly in Telegram.
5. If BotFather offers a menu-button configuration, you can also set the same HTTPS URL there.
6. Open your bot's chat and launch the Mini App. Test it in Telegram Desktop and the Telegram mobile app.

## Before using it for real trading records

- Confirm that your data saves after closing and reopening the Mini App on the same device.
- Export a JSON backup and confirm you can restore it.
- The XAUUSD calculation is an estimate using the editable instrument profile. The default 100-ounce contract is illustrative, not a verified Exness specification.
- Estimates do not guarantee execution price, slippage, spreads, commissions, or final loss.

## What is not included

- No live Exness/broker connection or trade execution.
- No live market-price feed.
- No server-side Telegram identity validation because there is no backend in this local-first build.
- No cross-device cloud synchronization.

Those features require additional backend/security work. A bot token alone is not a safe way to add them to a static site.

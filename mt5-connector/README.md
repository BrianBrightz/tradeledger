# TradeLedger MT5 connector — first demo milestone

This is a **free, read-only, demo-only** Windows collector. It connects to a locally installed MetaTrader 5 terminal using the official MetaTrader5 Python package and exports a JSON snapshot for validation.

It does not upload anything yet. The next milestone will add a secure, authenticated upload to TradeLedger after we validate the fields and map MT5 deals into journal trades.

## Safety

- Use a DEMO account only for this first milestone.
- Enter the MT5 investor/read-only password, never the master trading password.
- The script rejects accounts that MT5 identifies as contest or real.
- Credentials are prompted privately and are not written to the export.
- The script only calls account/history/position read functions. It contains no order placement, modification, or closing calls.
- Export files are local and are ignored by Git.

## Requirements

- Windows 10/11
- MetaTrader 5 desktop terminal installed
- Python 3.10 or newer (64-bit recommended)
- A DEMO MT5 account and its investor password

## Setup

1. Open the TradeLedger repository folder on Windows.
2. Open Command Prompt in the `mt5-connector` folder.
3. Create a virtual environment:

   ```powershell
   py -m venv .venv
   .venv\Scripts\activate
   ```

4. Install the dependency:

   ```powershell
   py -m pip install --upgrade pip
   py -m pip install -r requirements.txt
   ```

5. Open the MT5 desktop terminal and make sure it is online. You can leave it signed into the demo account or let the collector log in with the investor credentials.

## First collection

From the `mt5-connector` folder run:

```powershell
py sync_mt5_demo.py
```

Enter the demo account number, exact server name, and investor password when prompted. The password entry is hidden.

By default, the collector requests history from 1 January 2010 through the current time. You can choose another start date:

```powershell
py sync_mt5_demo.py --history-from 2026-01-01
```

If MT5 is installed in a non-standard location, pass its terminal executable:

```powershell
py sync_mt5_demo.py --terminal-path "C:\Program Files\Broker MT5\terminal64.exe"
```

The JSON export is written to `mt5-connector/exports/`. It includes account metadata, current open positions, and raw historical deals. Credentials are never included.

## Important data-model note

MT5 history is a stream of **deals**, not necessarily one row per completed trade. An entry, partial close, final close, commission, and swap can be represented by separate deal records. TradeLedger must group them carefully by MT5 position identifier before creating journal entries. This first step deliberately preserves the raw deal records so we can verify them before importing anything.

## Next milestone

After a successful demo export, we will:
1. Validate the exported account and deal fields.
2. Build a deduplicated position/deal mapping and P&L reconciliation.
3. Add a secure server-side upload path to the existing TradeLedger Supabase project.
4. Add a connection panel and per-account sync status to TradeLedger.

Do not upload the JSON file publicly; it contains private account and trading history.

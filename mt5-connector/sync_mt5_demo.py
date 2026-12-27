#!/usr/bin/env python3
"""Read-only, demo-only MT5 history collector for TradeLedger.

This first milestone exports a local JSON snapshot for validation. It does not
upload data and contains no order-placement or order-modification calls.
"""
from __future__ import annotations

import argparse
import getpass
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def as_dict(item: Any) -> dict[str, Any]:
    return item._asdict() if hasattr(item, "_asdict") else dict(item)


def safe_account_info(info: Any) -> dict[str, Any]:
    raw = as_dict(info)
    fields = (
        "login", "server", "company", "currency", "name", "trade_mode",
        "leverage", "balance", "equity", "margin", "margin_free",
    )
    return {key: raw.get(key) for key in fields if key in raw}


def safe_position(position: Any) -> dict[str, Any]:
    raw = as_dict(position)
    fields = (
        "ticket", "time", "time_msc", "type", "magic", "identifier",
        "reason", "volume", "price_open", "sl", "tp", "price_current",
        "swap", "profit", "symbol", "comment", "external_id",
    )
    return {key: raw.get(key) for key in fields if key in raw}


def safe_deal(deal: Any) -> dict[str, Any]:
    raw = as_dict(deal)
    fields = (
        "ticket", "order", "time", "time_msc", "type", "entry", "magic",
        "position_id", "reason", "volume", "price", "commission", "swap",
        "profit", "fee", "symbol", "comment", "external_id",
    )
    return {key: raw.get(key) for key in fields if key in raw}


def collect(mt5: Any, login: int, password: str, server: str,
            history_from: datetime, terminal_path: str | None = None) -> dict[str, Any]:
    init_kwargs = {}
    if terminal_path:
        init_kwargs["path"] = terminal_path
    if not mt5.initialize(**init_kwargs):
        raise RuntimeError(f"Could not initialize MT5 terminal: {mt5.last_error()}")

    try:
        if not mt5.login(login=login, password=password, server=server):
            raise RuntimeError(f"MT5 investor login failed: {mt5.last_error()}")

        account = mt5.account_info()
        if account is None:
            raise RuntimeError(f"Could not read MT5 account details: {mt5.last_error()}")

        account_data = safe_account_info(account)
        # First milestone is deliberately restricted to demo accounts.
        # MetaTrader account trade_mode: 0=demo, 1=contest, 2=real.
        if account_data.get("trade_mode") != 0:
            raise RuntimeError(
                "Safety stop: this first connector accepts DEMO accounts only. "
                "No trading records were exported."
            )

        positions = mt5.positions_get()
        if positions is None:
            raise RuntimeError(f"Could not read open positions: {mt5.last_error()}")

        now = datetime.now(timezone.utc)
        deals = mt5.history_deals_get(history_from, now)
        if deals is None:
            raise RuntimeError(f"Could not read deal history: {mt5.last_error()}")

        return {
            "schema_version": 1,
            "source": "MetaTrader5",
            "read_only": True,
            "exported_at_utc": now.isoformat(),
            "history_from_utc": history_from.isoformat(),
            "account": account_data,
            "open_positions": [safe_position(item) for item in positions],
            # Raw MT5 deals are retained separately. TradeLedger will later
            # group entry/exit/partial-close deals by position_id.
            "deals": [safe_deal(item) for item in deals],
            "counts": {
                "open_positions": len(positions),
                "deals": len(deals),
            },
        }
    finally:
        mt5.shutdown()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Export read-only MT5 DEMO account history for TradeLedger."
    )
    parser.add_argument(
        "--history-from", default="2010-01-01",
        help="First history date (YYYY-MM-DD); default: 2010-01-01",
    )
    parser.add_argument(
        "--terminal-path", default=None,
        help="Optional path to terminal64.exe if MT5 is installed in a non-standard location.",
    )
    parser.add_argument("--output-dir", default="exports")
    args = parser.parse_args()

    try:
        start = datetime.strptime(args.history_from, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError:
        parser.error("--history-from must use YYYY-MM-DD")

    try:
        import MetaTrader5 as mt5
    except ImportError:
        print("Missing dependency. Run: py -m pip install -r requirements.txt")
        return 2

    print("\nTradeLedger MT5 Demo Sync — read-only collector")
    print("This first version exports a local file only; it does not upload anything.")
    try:
        login_text = input("MT5 demo account number: ").strip()
        login = int(login_text)
        server = input("MT5 server name (exactly as shown in MT5): ").strip()
        password = getpass.getpass("MT5 INVESTOR / READ-ONLY password: ")
        if not server or not password:
            raise ValueError("Server and investor password are required.")

        snapshot = collect(mt5, login, password, server, start, args.terminal_path)
        output_dir = Path(args.output_dir)
        output_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        output_path = output_dir / f"tradeledger-mt5-demo-{login}-{stamp}.json"
        output_path.write_text(json.dumps(snapshot, indent=2, ensure_ascii=False), encoding="utf-8")

        print("\nDemo account connected successfully.")
        print(f"Open positions read: {snapshot['counts']['open_positions']}")
        print(f"Historical deals read: {snapshot['counts']['deals']}")
        print(f"Local export created: {output_path.resolve()}")
        print("No orders were placed, changed, or closed.")
        return 0
    except Exception as exc:
        print(f"\nSync collection stopped: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

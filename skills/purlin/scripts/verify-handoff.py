# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Check a Purlin agent handoff record. JSON on stdout, diagnostics on stderr.

Usage:
  uv run scripts/verify-handoff.py --help
  uv run scripts/verify-handoff.py --file handoff.json
  cat handoff.json | uv run scripts/verify-handoff.py
  uv run scripts/verify-handoff.py --file handoff.json --dry-run

Exit codes: 0 ok, 1 validation failure, 2 usage/IO error.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

REQUIRED = ("issue", "changed", "tests", "commit")
FIELDS = ("issue", "changed", "tests", "commit", "remaining", "blocked_on")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", help="JSON handoff file; omit to read stdin")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="validate and report without emitting the normalized record",
    )
    return parser.parse_args()


def load(args: argparse.Namespace) -> dict:
    raw = Path(args.file).read_text(encoding="utf-8") if args.file else sys.stdin.read()
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("handoff must be a JSON object")
    return data


def check(data: dict) -> list[str]:
    errors = []
    for key in REQUIRED:
        value = data.get(key)
        if value is None or (isinstance(value, str) and not value.strip()):
            errors.append(f"missing_or_empty:{key}")
    if "tests" in data and not isinstance(data["tests"], (str, list)):
        errors.append("type:tests:expected string or list")
    return errors


def main() -> int:
    args = parse_args()
    try:
        data = load(args)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"handoff input error: {exc}", file=sys.stderr)
        return 2

    errors = check(data)
    result = {
        "ok": not errors,
        "errors": errors,
        "fields": [k for k in FIELDS if k in data],
        "record": None if args.dry_run else {k: data[k] for k in FIELDS if k in data},
    }
    print(json.dumps(result, ensure_ascii=False, separators=(",", ":"))[:10_000])
    return 0 if not errors else 1


if __name__ == "__main__":
    raise SystemExit(main())

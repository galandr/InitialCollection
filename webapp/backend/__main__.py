"""Run the data server: python -m backend [--host H] [--port P] [--csv FILE] [--interval S]"""

from __future__ import annotations

import argparse
import os

import uvicorn


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m backend", description=__doc__)
    parser.add_argument("--host", default=os.environ.get("BACKEND_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("BACKEND_PORT", "8001")))
    parser.add_argument("--csv", help="CSV file to serve (env DATA_CSV, default data/sample.csv.gz; .gz/.zip/.bz2/.xz work)")
    parser.add_argument("--interval", type=float, help="Seconds between rows (env FEED_INTERVAL, default 1)")
    parser.add_argument("--reload", action="store_true", help="Auto-reload on code changes (development)")
    args = parser.parse_args()

    # Passed through the environment so it also works with --reload (which re-imports the app).
    if args.csv:
        os.environ["DATA_CSV"] = os.path.abspath(args.csv)
    if args.interval is not None:
        os.environ["FEED_INTERVAL"] = str(args.interval)

    uvicorn.run(
        "backend.app:create_app",
        factory=True,
        host=args.host,
        port=args.port,
        reload=args.reload,
        timeout_graceful_shutdown=3,  # open SSE streams would otherwise hold shutdown forever
    )


if __name__ == "__main__":
    main()

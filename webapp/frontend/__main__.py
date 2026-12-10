"""Run the frontend server: python -m frontend [--host H] [--port P] [--backend-url URL]"""

from __future__ import annotations

import argparse
import os

import uvicorn


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m frontend", description=__doc__)
    parser.add_argument("--host", default=os.environ.get("FRONTEND_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("FRONTEND_PORT", "8000")))
    parser.add_argument(
        "--backend-url",
        help="Data server URL as seen by the browser (env BACKEND_URL; "
        "default: same host as the page, port BACKEND_PORT or 8001)",
    )
    parser.add_argument("--reload", action="store_true", help="Auto-reload on code changes (development)")
    args = parser.parse_args()

    if args.backend_url:
        os.environ["BACKEND_URL"] = args.backend_url

    uvicorn.run(
        "frontend.app:create_app",
        factory=True,
        host=args.host,
        port=args.port,
        reload=args.reload,
    )


if __name__ == "__main__":
    main()

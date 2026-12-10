"""Frontend server: serves the HTML page and the JS/CSS assets stored in ./static."""

from __future__ import annotations

import json
import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

STATIC_DIR = Path(__file__).resolve().parent / "static"


def create_app(backend_url: str | None = None, backend_port: int | None = None) -> FastAPI:
    """Build the frontend app.

    backend_url: full URL of the data server as the *browser* sees it (env BACKEND_URL).
    If unset, the page uses its own hostname with backend_port (env BACKEND_PORT, default 8001).
    """
    backend_url = backend_url or os.environ.get("BACKEND_URL") or None
    backend_port = backend_port or int(os.environ.get("BACKEND_PORT", "8001"))

    app = FastAPI(title="Frontend", version="0.1.0", docs_url=None, redoc_url=None, openapi_url=None)

    @app.get("/", include_in_schema=False)
    async def index() -> FileResponse:
        return FileResponse(STATIC_DIR / "index.html")

    @app.get("/config.js", include_in_schema=False)
    async def config_js() -> Response:
        config = {"backendUrl": backend_url, "backendPort": backend_port}
        body = f"window.APP_CONFIG = {json.dumps(config)};\n"
        return Response(body, media_type="text/javascript", headers={"Cache-Control": "no-store"})

    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
    return app

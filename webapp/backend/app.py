"""Data server: publishes one CSV row per second over REST and Server-Sent Events."""

from __future__ import annotations

import asyncio
import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from .csv_source import CsvRowCycler
from .feed import RowFeed

DEFAULT_CSV = Path(__file__).resolve().parent.parent / "data" / "sample.csv.gz"
KEEPALIVE_SECONDS = 15.0


def _sse(record: dict[str, Any]) -> str:
    return f"id: {record['seq']}\nevent: row\ndata: {json.dumps(record)}\n\n"


def create_app(
    csv_path: str | Path | None = None,
    interval: float | None = None,
    history: int | None = None,
    cors_origins: list[str] | None = None,
    start_feed: bool = True,
) -> FastAPI:
    """Build the data-server app. Unset arguments fall back to environment variables."""
    csv_path = Path(csv_path or os.environ.get("DATA_CSV", DEFAULT_CSV))
    interval = interval if interval is not None else float(os.environ.get("FEED_INTERVAL", "1.0"))
    history = history if history is not None else int(os.environ.get("FEED_HISTORY", "1000"))
    if cors_origins is None:
        cors_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "*").split(",") if o.strip()]

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        feed = RowFeed(CsvRowCycler(csv_path), interval=interval, history=history)
        app.state.feed = feed
        if start_feed:
            feed.start()
        try:
            yield
        finally:
            await feed.stop()

    app = FastAPI(title="Data server", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_methods=["GET"],
        allow_headers=["Last-Event-ID"],
    )

    def feed_of(request: Request) -> RowFeed:
        return request.app.state.feed

    @app.get("/api/health")
    async def health(request: Request) -> dict[str, Any]:
        return {"status": "ok", "seq": feed_of(request).seq}

    @app.get("/api/table/schema")
    async def schema(request: Request) -> dict[str, Any]:
        feed = feed_of(request)
        return {
            "columns": feed.source.columns,
            "column_types": feed.source.column_types,
            "source_rows": len(feed.source),
            "source_file": feed.source.path.name,
            "interval_seconds": feed.interval,
            "history_size": feed.history.maxlen,
        }

    @app.get("/api/table/rows")
    async def rows(
        request: Request,
        after: int = Query(0, ge=0, description="Return rows with seq greater than this"),
        limit: int | None = Query(None, ge=0, le=10000, description="Return at most the newest N rows"),
    ) -> dict[str, Any]:
        feed = feed_of(request)
        return {"latest_seq": feed.seq, "rows": feed.rows_after(after, limit)}

    @app.get("/api/table/stream")
    async def stream(
        request: Request,
        after: int = Query(0, ge=0, description="Replay buffered rows with seq greater than this first"),
        last_event_id: str | None = Header(None),
    ) -> StreamingResponse:
        """SSE stream of rows. Browsers resend Last-Event-ID on reconnect, which wins over `after`."""
        feed = feed_of(request)
        if last_event_id:
            try:
                after = int(last_event_id)
            except ValueError:
                raise HTTPException(400, "Last-Event-ID must be an integer") from None

        async def events() -> AsyncIterator[str]:
            queue = feed.subscribe()
            try:
                last_sent = after
                yield "retry: 2000\n\n"
                for record in feed.rows_after(after):
                    last_sent = record["seq"]
                    yield _sse(record)
                while feed.is_subscribed(queue):
                    try:
                        record = await asyncio.wait_for(queue.get(), timeout=KEEPALIVE_SECONDS)
                    except asyncio.TimeoutError:
                        if await request.is_disconnected():
                            break
                        yield ": keepalive\n\n"
                        continue
                    if record["seq"] > last_sent:
                        last_sent = record["seq"]
                        yield _sse(record)
            finally:
                feed.unsubscribe(queue)

        return StreamingResponse(
            events(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    return app

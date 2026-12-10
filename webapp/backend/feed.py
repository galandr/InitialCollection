"""A ticking feed: every `interval` seconds it publishes the next CSV row.

Published rows get a monotonically increasing sequence number (`seq`, starting at 1) so
clients can ask for "everything after seq N" and resume after a disconnect.
"""

from __future__ import annotations

import asyncio
import time
from collections import deque
from typing import Any

from .csv_source import CsvRowCycler


class RowFeed:
    def __init__(self, source: CsvRowCycler, interval: float = 1.0, history: int = 1000) -> None:
        self.source = source
        self.interval = interval
        self.history: deque[dict[str, Any]] = deque(maxlen=history)
        self.seq = 0
        self._subscribers: set[asyncio.Queue[dict[str, Any]]] = set()
        self._task: asyncio.Task[None] | None = None

    # -- lifecycle -----------------------------------------------------------------
    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._run(), name="row-feed")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def _run(self) -> None:
        loop = asyncio.get_running_loop()
        next_tick = loop.time()
        while True:
            self.publish_next()
            # Schedule against a fixed clock so the cadence does not drift.
            next_tick += self.interval
            await asyncio.sleep(max(0.0, next_tick - loop.time()))

    # -- publishing ----------------------------------------------------------------
    def publish_next(self) -> dict[str, Any]:
        source_index, values = self.source.next_row()
        self.seq += 1
        record = {
            "seq": self.seq,
            "source_row": source_index,
            "timestamp": time.time(),
            "values": values,
        }
        self.history.append(record)
        for queue in list(self._subscribers):
            try:
                queue.put_nowait(record)
            except asyncio.QueueFull:
                # A client that cannot keep up is dropped; it will reconnect and resume.
                self._subscribers.discard(queue)
        return record

    # -- reading -------------------------------------------------------------------
    def rows_after(self, after: int = 0, limit: int | None = None) -> list[dict[str, Any]]:
        """Rows with seq > after that are still in the history buffer (oldest first)."""
        rows = [r for r in self.history if r["seq"] > after]
        if limit is not None and limit >= 0:
            rows = rows[-limit:] if limit else []
        return rows

    def subscribe(self, maxsize: int = 256) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=maxsize)
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        self._subscribers.discard(queue)

    def is_subscribed(self, queue: asyncio.Queue[dict[str, Any]]) -> bool:
        return queue in self._subscribers

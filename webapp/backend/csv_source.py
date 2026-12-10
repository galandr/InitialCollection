"""Load a CSV file and hand out its rows one at a time, wrapping around at the end."""

from __future__ import annotations

import csv
from pathlib import Path
from typing import Any


def _coerce(value: str) -> Any:
    """Convert a CSV cell to int or float when possible, otherwise keep the string."""
    text = value.strip()
    if text == "":
        return None
    for cast in (int, float):
        try:
            return cast(text)
        except ValueError:
            continue
    return text


class CsvRowCycler:
    """Holds the rows of a CSV file and returns them in order, restarting at the first row."""

    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)
        if not self.path.is_file():
            raise FileNotFoundError(f"CSV file not found: {self.path}")

        with self.path.open(newline="", encoding="utf-8-sig") as fh:
            reader = csv.reader(fh)
            try:
                header = next(reader)
            except StopIteration:
                raise ValueError(f"CSV file is empty: {self.path}") from None
            self.columns: list[str] = [h.strip() for h in header]
            self.rows: list[list[Any]] = [
                [_coerce(cell) for cell in row] for row in reader if any(c.strip() for c in row)
            ]

        if not self.rows:
            raise ValueError(f"CSV file has a header but no data rows: {self.path}")

        self._position = 0

    def __len__(self) -> int:
        return len(self.rows)

    def next_row(self) -> tuple[int, dict[str, Any]]:
        """Return (source_row_index, row_as_dict) and advance, wrapping to row 0 after the last."""
        index = self._position
        values = self.rows[index]
        self._position = (index + 1) % len(self.rows)
        return index, dict(zip(self.columns, values))

"""Load a CSV file with pandas and hand out its rows one at a time, wrapping around at the end.

Compressed files (.csv.gz, .csv.bz2, .csv.zip, .csv.xz, .csv.zst) are read transparently.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd


def _to_json_value(value: Any) -> Any:
    """Turn a numpy/pandas scalar into a plain Python value; missing values become None."""
    if value is None or value is pd.NA or value is pd.NaT:
        return None
    if isinstance(value, np.generic):
        value = value.item()
    if isinstance(value, float) and math.isnan(value):
        return None
    return value


class CsvRowCycler:
    """Holds the rows of a CSV file and returns them in order, restarting at the first row."""

    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)
        if not self.path.is_file():
            raise FileNotFoundError(f"CSV file not found: {self.path}")

        try:
            df = pd.read_csv(self.path, skip_blank_lines=True)
        except pd.errors.EmptyDataError:
            raise ValueError(f"CSV file is empty: {self.path}") from None
        df.columns = [str(c).strip() for c in df.columns]
        if df.empty:
            raise ValueError(f"CSV file has a header but no data rows: {self.path}")

        self.frame = df
        self.columns: list[str] = list(df.columns)
        # One numpy array per column: indexing a single row is cheap and avoids building
        # a pandas Series on every tick.
        self._arrays = [df[c].to_numpy() for c in self.columns]
        self._position = 0

    def __len__(self) -> int:
        return len(self.frame)

    def next_row(self) -> tuple[int, dict[str, Any]]:
        """Return (source_row_index, row_as_dict) and advance, wrapping to row 0 after the last."""
        index = self._position
        row = {c: _to_json_value(a[index]) for c, a in zip(self.columns, self._arrays)}
        self._position = (index + 1) % len(self.frame)
        return index, row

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


CATEGORICAL_MAX_UNIQUE = 20  # columns with at most this many distinct values get a checkbox filter


def describe_column(series: pd.Series) -> dict[str, Any]:
    """Type information the frontend uses to pick a filter and pivot options for a column.

    type: "integer" | "float" | "boolean" | "string"
    categorical: few distinct values -> filter by picking values, can be pivoted on
    values: the distinct values (categorical columns only); min/max for numeric columns
    """
    if pd.api.types.is_bool_dtype(series):
        kind = "boolean"
    elif pd.api.types.is_integer_dtype(series):
        kind = "integer"
    elif pd.api.types.is_float_dtype(series):
        kind = "float"
    else:
        kind = "string"

    info: dict[str, Any] = {"name": str(series.name), "type": kind}
    distinct = series.dropna().unique()
    info["categorical"] = kind != "float" and len(distinct) <= CATEGORICAL_MAX_UNIQUE
    if info["categorical"]:
        info["values"] = sorted(_to_json_value(v) for v in distinct)
    if kind in ("integer", "float") and len(distinct):
        info["min"] = _to_json_value(series.min())
        info["max"] = _to_json_value(series.max())
    return info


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
        self.column_types: list[dict[str, Any]] = [describe_column(df[c]) for c in self.columns]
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

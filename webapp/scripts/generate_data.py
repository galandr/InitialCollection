"""Generate the large demo dataset: data/sample.csv.gz (1,000,000 rows by default).

The first rows are the original ../SampleData.csv (floats written with 6 decimals). The remaining rows are
synthetic but follow its statistics:
  X        ~ uniform integers over the observed range
  Y        ~ log-normal fitted to the observed Y
  Category ~ 1 or 2 with the observed frequency
  Value    = least-squares fit of Value on (X, Y, Category) + Gaussian noise with the
             residual standard deviation of that fit

Usage (from webapp/):  python scripts/generate_data.py [--rows N] [--seed S] [--out PATH]
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

WEBAPP = Path(__file__).resolve().parent.parent
SEED_CSV = WEBAPP.parent / "SampleData.csv"
DEFAULT_OUT = WEBAPP / "data" / "sample.csv.gz"


def generate(seed_df: pd.DataFrame, rows: int, seed: int) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    n = rows - len(seed_df)
    if n < 0:
        raise ValueError(f"--rows must be at least {len(seed_df)} (the seed file's length)")

    x = rng.integers(seed_df["X"].min(), seed_df["X"].max() + 1, size=n)
    log_y = np.log(seed_df["Y"])
    y = np.exp(rng.normal(log_y.mean(), log_y.std(ddof=1), size=n))
    p_cat2 = (seed_df["Category"] == 2).mean()
    category = np.where(rng.random(n) < p_cat2, 2, 1)

    design = np.column_stack([np.ones(len(seed_df)), seed_df["X"], seed_df["Y"], seed_df["Category"]])
    coef, *_ = np.linalg.lstsq(design, seed_df["Value"], rcond=None)
    resid_sd = float(np.std(seed_df["Value"] - design @ coef, ddof=design.shape[1]))
    value = coef[0] + coef[1] * x + coef[2] * y + coef[3] * category + rng.normal(0, resid_sd, size=n)

    synthetic = pd.DataFrame({"X": x, "Y": y, "Category": category, "Value": value})
    return pd.concat([seed_df, synthetic], ignore_index=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--rows", type=int, default=1_000_000)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()

    seed_df = pd.read_csv(SEED_CSV)
    df = generate(seed_df, args.rows, args.seed)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    # Fixed mtime keeps the gzip bytes identical across runs with the same seed.
    df.to_csv(args.out, index=False, float_format="%.6f",
              compression={"method": "gzip", "compresslevel": 9, "mtime": 0})
    print(f"wrote {len(df):,} rows to {args.out} ({args.out.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()

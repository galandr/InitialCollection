import asyncio
import gzip
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.csv_source import CsvRowCycler
from backend.feed import RowFeed


@pytest.fixture
def csv_file(tmp_path: Path) -> Path:
    path = tmp_path / "data.csv"
    path.write_text("A,B,Name\n1,1.5,x\n2,2.5,y\n3,3.5,z\n", encoding="utf-8")
    return path


def test_cycler_wraps_to_first_row(csv_file):
    cycler = CsvRowCycler(csv_file)
    assert cycler.columns == ["A", "B", "Name"]
    indices = [cycler.next_row()[0] for _ in range(7)]
    assert indices == [0, 1, 2, 0, 1, 2, 0]


def test_cycler_coerces_numbers(csv_file):
    _, row = CsvRowCycler(csv_file).next_row()
    assert row == {"A": 1, "B": 1.5, "Name": "x"}


def test_column_types(tmp_path):
    path = tmp_path / "types.csv"
    rows = "\n".join(f"{i},{i}.5,{i % 2 + 1},name{i}" for i in range(30))
    path.write_text("Int,Float,Cat,Text\n" + rows + "\n", encoding="utf-8")
    types = {t["name"]: t for t in CsvRowCycler(path).column_types}
    assert types["Int"] == {"name": "Int", "type": "integer", "categorical": False, "min": 0, "max": 29}
    assert types["Float"]["type"] == "float" and not types["Float"]["categorical"]
    assert types["Cat"] == {"name": "Cat", "type": "integer", "categorical": True, "values": [1, 2], "min": 1, "max": 2}
    assert types["Text"] == {"name": "Text", "type": "string", "categorical": False}


def test_cycler_reads_gzip(tmp_path):
    path = tmp_path / "data.csv.gz"
    with gzip.open(path, "wt", encoding="utf-8") as fh:
        fh.write("A,B\n1,2.5\n3,4.5\n")
    cycler = CsvRowCycler(path)
    assert len(cycler) == 2
    assert cycler.next_row() == (0, {"A": 1, "B": 2.5})


def test_cycler_values_are_json_safe(tmp_path):
    path = tmp_path / "gaps.csv"
    path.write_text("A,B,C\n1,,x\n2,3.5,\n", encoding="utf-8")
    cycler = CsvRowCycler(path)
    rows = [cycler.next_row()[1] for _ in range(2)]
    assert rows == [{"A": 1, "B": None, "C": "x"}, {"A": 2, "B": 3.5, "C": None}]
    assert type(rows[0]["A"]) is int  # plain Python types, not numpy scalars
    json.dumps(rows, allow_nan=False)


def test_default_dataset_has_a_million_rows():
    from backend.app import DEFAULT_CSV

    cycler = CsvRowCycler(DEFAULT_CSV)
    assert len(cycler) == 1_000_000
    assert cycler.columns == ["X", "Y", "Category", "Value"]


def test_cycler_rejects_empty_file(tmp_path):
    path = tmp_path / "empty.csv"
    path.write_text("A,B\n", encoding="utf-8")
    with pytest.raises(ValueError):
        CsvRowCycler(path)


def test_feed_seq_history_and_rows_after(csv_file):
    feed = RowFeed(CsvRowCycler(csv_file), history=4)
    for _ in range(5):
        feed.publish_next()
    assert [r["seq"] for r in feed.history] == [2, 3, 4, 5]
    assert [r["source_row"] for r in feed.history] == [1, 2, 0, 1]
    assert [r["seq"] for r in feed.rows_after(3)] == [4, 5]
    assert [r["seq"] for r in feed.rows_after(0, limit=2)] == [4, 5]


def test_feed_ticks_on_interval(csv_file):
    async def run():
        feed = RowFeed(CsvRowCycler(csv_file), interval=0.05)
        queue = feed.subscribe()
        feed.start()
        got = [await asyncio.wait_for(queue.get(), 1) for _ in range(4)]
        await feed.stop()
        return got

    got = asyncio.run(run())
    assert [r["seq"] for r in got] == [1, 2, 3, 4]
    assert [r["source_row"] for r in got] == [0, 1, 2, 0]


def test_rest_endpoints(csv_file):
    app = create_app(csv_path=csv_file, start_feed=False)
    with TestClient(app) as client:
        feed = app.state.feed
        for _ in range(3):
            feed.publish_next()

        schema = client.get("/api/table/schema").json()
        assert schema["columns"] == ["A", "B", "Name"]
        assert schema["source_rows"] == 3
        assert [t["type"] for t in schema["column_types"]] == ["integer", "float", "string"]

        body = client.get("/api/table/rows", params={"after": 1}).json()
        assert body["latest_seq"] == 3
        assert [r["seq"] for r in body["rows"]] == [2, 3]
        assert body["rows"][0]["values"] == {"A": 2, "B": 2.5, "Name": "y"}


def test_cors_allows_frontend_origin(csv_file):
    app = create_app(csv_path=csv_file, start_feed=False, cors_origins=["http://localhost:8000"])
    with TestClient(app) as client:
        res = client.get("/api/health", headers={"Origin": "http://localhost:8000"})
        assert res.headers["access-control-allow-origin"] == "http://localhost:8000"

from datetime import datetime
import math
from pathlib import Path
from typing import Any

import duckdb


def _serialize_value(value: Any) -> Any:
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, datetime):
        return value.isoformat()
    return value


def read_parquet_page(path: Path, limit: int, offset: int) -> dict[str, Any]:
    if not path.is_file():
        raise FileNotFoundError(str(path))

    path_str = str(path)
    with duckdb.connect(":memory:") as con:
        desc = con.execute(
            "DESCRIBE SELECT * FROM read_parquet(?)", [path_str]
        ).fetchall()
        columns = [{"name": row[0], "type": row[1]} for row in desc]

        total_rows = con.execute(
            "SELECT COUNT(*) FROM read_parquet(?)", [path_str]
        ).fetchone()[0]

        cursor = con.execute(
            "SELECT * FROM read_parquet(?) LIMIT ? OFFSET ?",
            [path_str, limit, offset],
        )
        col_names = [col[0] for col in cursor.description]
        rows = [
            {name: _serialize_value(val) for name, val in zip(col_names, row)}
            for row in cursor.fetchall()
        ]

    return {
        "total_rows": total_rows,
        "limit": limit,
        "offset": offset,
        "columns": columns,
        "rows": rows,
    }


def get_video_status(output_dir: Path, video_id: str) -> tuple[str, str | None] | None:
    videos_path = output_dir / "videos.parquet"
    if not videos_path.is_file():
        return None
    try:
        with duckdb.connect(":memory:") as con:
            row = con.execute(
                "SELECT status, error FROM read_parquet(?) WHERE video_id = ? LIMIT 1",
                [str(videos_path), video_id],
            ).fetchone()
    except duckdb.Error:
        return None
    if not row:
        return None
    status, error = row
    return (
        str(status) if status is not None else "",
        str(error) if error is not None else None,
    )


def resolve_frame_timestamp(output_dir: Path, video_id: str, frame_idx: int) -> float:
    detections_path = output_dir / "detections" / f"{video_id}.parquet"
    videos_path = output_dir / "videos.parquet"

    with duckdb.connect(":memory:") as con:
        if detections_path.is_file():
            row = con.execute(
                "SELECT timestamp_sec FROM read_parquet(?) WHERE frame_idx = ? LIMIT 1",
                [str(detections_path), frame_idx],
            ).fetchone()
            if row and row[0] is not None:
                return max(0.0, float(row[0]))

        if videos_path.is_file():
            row = con.execute(
                "SELECT video_fps FROM read_parquet(?) WHERE video_id = ? LIMIT 1",
                [str(videos_path), video_id],
            ).fetchone()
            if row and row[0] and float(row[0]) > 0:
                return max(0.0, frame_idx / float(row[0]))

    return max(0.0, frame_idx / 30.0)

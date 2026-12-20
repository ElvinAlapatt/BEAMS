from fastapi import APIRouter, HTTPException, Query, Response

from config import OUTPUT_DIR
from services.frames import extract_frame_jpeg
from services.parquet import (
    get_video_status,
    read_parquet_page,
    resolve_frame_timestamp,
)

router = APIRouter(prefix="/api/videos", tags=["videos"])


def _ensure_available(video_id: str) -> None:
    status = get_video_status(OUTPUT_DIR, video_id)
    if status is None or status[0] != "failed":
        return
    detail = f"Video {video_id} failed processing"
    if status[1]:
        detail = f"{detail}: {status[1]}"
    raise HTTPException(status_code=404, detail=detail)


@router.get("")
def list_videos(
    limit: int = Query(default=100, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> dict:
    videos_path = OUTPUT_DIR / "videos.parquet"
    try:
        return read_parquet_page(videos_path, limit=limit, offset=offset)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="videos.parquet not found")


@router.get("/{video_id}/detections")
def list_detections(
    video_id: str,
    limit: int = Query(default=500, ge=1, le=5000),
    offset: int = Query(default=0, ge=0),
) -> dict:
    _ensure_available(video_id)
    detections_path = OUTPUT_DIR / "detections" / f"{video_id}.parquet"
    try:
        return read_parquet_page(detections_path, limit=limit, offset=offset)
    except FileNotFoundError:
        raise HTTPException(
            status_code=404, detail=f"Detections not found for video_id={video_id}"
        )


@router.get("/{video_id}/frame")
def get_video_frame(
    video_id: str,
    frame_idx: int | None = Query(default=None, ge=0),
    t: float | None = Query(default=None, ge=0.0),
) -> Response:
    if frame_idx is None and t is None:
        raise HTTPException(
            status_code=400, detail="Provide either 'frame_idx' or 't' query parameter"
        )

    _ensure_available(video_id)
    video_path = OUTPUT_DIR / f"{video_id}.mp4"
    timestamp_sec = (
        float(t)
        if t is not None
        else resolve_frame_timestamp(OUTPUT_DIR, video_id, frame_idx)
    )

    try:
        jpeg_bytes = extract_frame_jpeg(video_path, timestamp_sec)
    except FileNotFoundError:
        raise HTTPException(
            status_code=404, detail=f"Video file not found for video_id={video_id}"
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc))

    return Response(
        content=jpeg_bytes,
        media_type="image/jpeg",
        headers={"Cache-Control": "public, max-age=3600"},
    )

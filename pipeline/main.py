import argparse
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from functools import lru_cache
import hashlib
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import urlparse
import cv2
import pyarrow as pa
import pyarrow.parquet as pq
import torch
from tqdm import tqdm
from ultralytics import YOLO
import yt_dlp

VIDEO_EXTENSIONS = {
    ".mp4",
    ".mkv",
    ".avi",
    ".mov",
    ".webm",
    ".m4v",
    ".flv",
    ".wmv",
    ".mpg",
    ".mpeg",
    ".ts",
    ".3gp",
    ".ogv",
}

VIDEOS_SCHEMA = pa.schema(
    [
        ("video_id", pa.string()),
        ("title", pa.string()),  # Video title
        ("status", pa.string()),  # completed or failed
        ("error", pa.string()),  # Error message if failed, else null
        ("conf", pa.float32()),  # Detection confidence threshold used
        ("duration_sec", pa.float32()),  # Length of video processed, in seconds
        ("video_fps", pa.float32()),  # Native frame rate of the video
        ("processed_fps", pa.float32()),  # Frame rate actually analyzed (after stride)
        ("total_frames", pa.int64()),  # Frames in the video (counted while reading)
        ("processed_frames", pa.int64()),  # Frames actually run through the detector
        ("width", pa.int32()),  # Frame width in pixels
        ("height", pa.int32()),  # Frame height in pixels
        ("started_at", pa.timestamp("us", tz="UTC")),
        ("finished_at", pa.timestamp("us", tz="UTC")),
    ]
)

DETECTIONS_SCHEMA = pa.schema(
    [
        ("video_id", pa.string()),
        ("frame_idx", pa.int64()),  # Frame number in the original video
        ("timestamp_sec", pa.float32()),  # Time of the frame in seconds
        ("brand_id", pa.int16()),  # Class ID from the model
        ("brand_name", pa.string()),  # Brand label
        ("confidence", pa.float32()),  # Detection confidence
        ("cx", pa.float32()),
        ("cy", pa.float32()),  # Center of the box in pixels
        ("w", pa.float32()),
        ("h", pa.float32()),  # Box width and height in pixels
        ("screen_pct", pa.float32()),  # Box area as a percentage of the frame
        ("angle_deg", pa.float32()),  # Rotation of the oriented box in degrees
    ]
)


@dataclass(frozen=True)
class VideoInfo:
    video_id: str
    title: str
    path: Path | None = None
    duration: float | None = None
    fps: float | None = None
    width: int | None = None
    height: int | None = None


class _FFmpegWriter:
    def __init__(self, process: subprocess.Popen):
        self._process = process
        self._closed = False

    def isOpened(self) -> bool:
        return not self._closed and self._process.poll() is None

    def write(self, frame) -> None:
        if self._closed or self._process.stdin is None:
            raise RuntimeError("Video writer is closed")
        try:
            self._process.stdin.write(frame.tobytes())
        except (BrokenPipeError, OSError) as exc:
            raise RuntimeError("FFmpeg writer failed") from exc

    def release(self) -> None:
        if self._closed:
            return
        self._closed = True
        if self._process.stdin is not None:
            try:
                self._process.stdin.close()
            except (BrokenPipeError, OSError):
                pass
        code = self._process.wait()
        if code != 0:
            raise RuntimeError(f"FFmpeg failed with exit code {code}")


def _positive_float(value: str) -> float:
    try:
        result = float(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("must be a number") from exc
    if not math.isfinite(result) or result <= 0:
        raise argparse.ArgumentTypeError("must be greater than 0")
    return result


def _positive_int(value: str) -> int:
    try:
        result = int(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("must be an integer") from exc
    if result <= 0:
        raise argparse.ArgumentTypeError("must be greater than 0")
    return result


def _probability(value: str) -> float:
    try:
        result = float(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError("must be a number") from exc
    if not math.isfinite(result) or not 0 <= result <= 1:
        raise argparse.ArgumentTypeError("must be between 0 and 1")
    return result


def _float_or_none(value) -> float | None:
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def _int_or_none(value) -> int | None:
    try:
        result = int(value)
    except (TypeError, ValueError):
        return None
    return result if result > 0 else None


def _as_utc(value):
    if not isinstance(value, datetime):
        return value
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


@lru_cache(maxsize=1)
def _ffmpeg_path() -> str | None:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return None
    try:
        result = subprocess.run(
            [ffmpeg, "-hide_banner", "-encoders"],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError:
        return None
    if result.returncode == 0 and "libx264" in result.stdout:
        return ffmpeg
    return None


@lru_cache(maxsize=1)
def _half_precision_kwargs() -> dict[str, object]:
    try:
        from ultralytics.cfg import DEFAULT_CFG_DICT
    except Exception:
        return {"half": True}
    if "quantize" in DEFAULT_CFG_DICT:
        return {"quantize": 16}
    return {"half": True}


def make_writer(path: Path, fps: float, size: tuple[int, int]):
    ffmpeg = _ffmpeg_path()
    if ffmpeg:
        command = [
            ffmpeg,
            "-y",
            "-loglevel",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "bgr24",
            "-s",
            f"{size[0]}x{size[1]}",
            "-r",
            f"{fps:.6f}",
            "-i",
            "-",
            "-an",
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(path),
        ]
        try:
            process = subprocess.Popen(
                command,
                stdin=subprocess.PIPE,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except OSError:
            process = None
        if process is not None:
            writer = _FFmpegWriter(process)
            if writer.isOpened():
                return writer
            try:
                writer.release()
            except Exception:
                pass
    for codec in ("avc1", "mp4v"):
        writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*codec), fps, size)
        if writer.isOpened():
            if codec == "mp4v":
                print(
                    "Warning: H.264 encoder unavailable; output may not play in browsers.",
                    file=sys.stderr,
                )
            return writer
        writer.release()
    raise RuntimeError(f"Could not open video writer for {path}")


def build_metadata(
    video_id: str,
    title: str,
    status: str,
    error: str | None,
    conf: float,
    duration_sec: float,
    video_fps: float,
    processed_fps: float,
    total_frames: int,
    processed_frames: int,
    width: int,
    height: int,
    started_at: datetime,
) -> dict:
    return {
        "video_id": video_id,
        "title": title,
        "status": status,
        "error": error,
        "conf": conf,
        "duration_sec": duration_sec,
        "video_fps": video_fps,
        "processed_fps": processed_fps,
        "total_frames": total_frames,
        "processed_frames": processed_frames,
        "width": width,
        "height": height,
        "started_at": started_at,
        "finished_at": datetime.now(timezone.utc),
    }


def save_video_metadata(output_dir: Path, meta: dict) -> Path | None:
    out = output_dir / "videos.parquet"
    now_utc = datetime.now(timezone.utc)
    row = {
        "video_id": str(meta.get("video_id", "")),
        "title": str(meta.get("title", "")),
        "status": str(meta.get("status", "completed")),
        "error": str(meta.get("error")) if meta.get("error") is not None else None,
        "conf": float(meta.get("conf", 0.25) if meta.get("conf") is not None else 0.25),
        "duration_sec": float(meta.get("duration_sec", 0.0) or 0.0),
        "video_fps": float(meta.get("video_fps", 30.0) or 30.0),
        "processed_fps": float(meta.get("processed_fps", 30.0) or 30.0),
        "total_frames": int(meta.get("total_frames", 0) or 0),
        "processed_frames": int(meta.get("processed_frames", 0) or 0),
        "width": int(meta.get("width", 0) or 0),
        "height": int(meta.get("height", 0) or 0),
        "started_at": meta.get("started_at") or now_utc,
        "finished_at": meta.get("finished_at") or now_utc,
    }
    row["started_at"] = _as_utc(row["started_at"]) or now_utc
    row["finished_at"] = _as_utc(row["finished_at"]) or now_utc
    try:
        new_tbl = pa.Table.from_pylist([row], schema=VIDEOS_SCHEMA)
    except Exception as e:
        print(f"Error building metadata row for {out}: {e}", file=sys.stderr)
        return None
    if out.exists():
        try:
            existing = []
            for r in pq.read_table(out).to_pylist():
                if r.get("video_id") != row["video_id"]:
                    r.setdefault("status", "completed")
                    r.setdefault("error", None)
                    r.setdefault("conf", row["conf"])
                    r["started_at"] = _as_utc(r.get("started_at"))
                    r["finished_at"] = _as_utc(r.get("finished_at"))
                    existing.append(r)
            new_tbl = pa.Table.from_pylist(existing + [row], schema=VIDEOS_SCHEMA)
        except Exception as e:
            print(
                f"Error reading existing metadata file {out}: {e}. Skipping write to avoid data loss.",
                file=sys.stderr,
            )
            return None
    try:
        pq.write_table(new_tbl, out, compression="zstd")
    except Exception as e:
        print(f"Error writing metadata file {out}: {e}", file=sys.stderr)
        return None
    return out


def save_detections(output_dir: Path, video_id: str, rows: list[dict]) -> Path:
    detections_dir = output_dir / "detections"
    detections_dir.mkdir(parents=True, exist_ok=True)
    out = detections_dir / f"{video_id}.parquet"
    table = pa.Table.from_pylist(rows, schema=DETECTIONS_SCHEMA)
    pq.write_table(table, out, compression="zstd")
    return out


def normalize_youtube_url(source: str) -> str:
    value = source.strip()
    if value.startswith(("http://", "https://")):
        return value
    if value.startswith(
        (
            "www.",
            "youtube.com",
            "m.youtube.com",
            "music.youtube.com",
            "youtu.be",
        )
    ):
        return "https://" + value
    return value


def is_youtube_url(source: str) -> bool:
    parsed = urlparse(normalize_youtube_url(source))
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").lower()
    return (
        host == "youtube.com"
        or host.endswith(".youtube.com")
        or host == "youtu.be"
        or host.endswith(".youtu.be")
    )


def extract_yt_id(url: str) -> str:
    match = re.search(
        r"(?:v=|\/embed\/|\/v\/|youtu\.be\/|\/shorts\/|\/live\/)([a-zA-Z0-9_-]{11})",
        url,
    )
    if match:
        return match.group(1)
    return "video"


def safe_video_id(value: str) -> str:
    result = "".join(c for c in value if c.isalnum() or c in "-_")
    return result or "video"


def local_video_id(path: Path) -> str:
    digest = hashlib.sha1(str(path).encode("utf-8")).hexdigest()[:8]
    return f"{safe_video_id(path.stem)}-{digest}"


def local_video_info(source: str) -> VideoInfo:
    path = Path(source).expanduser().resolve()
    if not path.is_file():
        raise FileNotFoundError(f"Video file not found: {path}")
    if path.suffix.lower() not in VIDEO_EXTENSIONS:
        raise ValueError(f"Unsupported video extension: {path.suffix}")
    if path.stat().st_size <= 0:
        raise ValueError(f"Video file is empty: {path}")
    return VideoInfo(video_id=local_video_id(path), title=path.name, path=path)


def get_video_items(source: str) -> list[str]:
    raw = source.strip()
    if not raw:
        raise ValueError("Source cannot be empty.")
    path = Path(raw).expanduser()
    if path.exists():
        if path.is_file():
            if path.suffix.lower() not in VIDEO_EXTENSIONS:
                raise ValueError(f"Unsupported video extension: {path.suffix}")
            return [str(path.resolve())]
        if path.is_dir():
            videos = sorted(
                str(p.resolve())
                for p in path.iterdir()
                if p.is_file() and p.suffix.lower() in VIDEO_EXTENSIONS
            )
            if not videos:
                raise ValueError(f"No video files found in directory: {path}")
            return videos
    if is_youtube_url(raw):
        normalized = normalize_youtube_url(raw)
        ydl_opts = {
            "quiet": True,
            "no_warnings": True,
            "extract_flat": "in_playlist",
        }
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(normalized, download=False)
        if not info:
            raise RuntimeError(f"Could not resolve source: {raw}")
        if "entries" in info:
            urls = []
            for entry in info["entries"]:
                if not entry:
                    continue
                url = entry.get("url")
                if not url or not str(url).startswith(("http://", "https://")):
                    video_id = entry.get("id")
                    if video_id:
                        url = f"https://www.youtube.com/watch?v={video_id}"
                if url:
                    urls.append(str(url))
            return list(dict.fromkeys(urls))
        return [normalized]
    if raw.startswith(("http://", "https://")):
        raise ValueError("Only YouTube URLs or local video paths are supported.")
    raise FileNotFoundError(f"Source not found: {raw}")


def probe_youtube(source: str) -> tuple[VideoInfo, dict]:
    normalized = normalize_youtube_url(source)
    if not is_youtube_url(normalized):
        raise ValueError(f"Invalid YouTube URL: {source}")
    options = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": 30,
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(normalized, download=False)
    if not info:
        raise RuntimeError(f"Could not resolve YouTube URL: {source}")
    video_id = str(info.get("id") or extract_yt_id(normalized))
    title = str(info.get("title") or video_id)
    return (
        VideoInfo(
            video_id=video_id,
            title=title,
            duration=_float_or_none(info.get("duration")),
            fps=_float_or_none(info.get("fps")),
            width=_int_or_none(info.get("width")),
            height=_int_or_none(info.get("height")),
        ),
        info,
    )


def download_youtube(source: str, raw_info: dict, temp_dir: Path) -> Path:
    normalized = normalize_youtube_url(source)
    if not is_youtube_url(normalized):
        raise ValueError(f"Invalid YouTube URL: {source}")
    print(f"Downloading: {normalized}")
    options = {
        "format": "bestvideo[ext=mp4]/bestvideo/best[ext=mp4]/best",
        "outtmpl": str(temp_dir / "%(id)s.%(ext)s"),
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "overwrites": True,
        "restrictfilenames": True,
        "windowsfilenames": True,
        "retries": 3,
        "fragment_retries": 3,
        "socket_timeout": 30,
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        info = None
        if hasattr(ydl, "process_ie_result"):
            try:
                info = ydl.process_ie_result(dict(raw_info), download=True)
            except Exception:
                info = None
        if not info:
            info = ydl.extract_info(normalized, download=True)
        if not info:
            raise RuntimeError(f"Could not download YouTube video: {source}")
        candidates = []
        for download in info.get("requested_downloads") or []:
            filepath = download.get("filepath")
            if filepath:
                candidate = Path(filepath)
                if not candidate.is_absolute():
                    candidate = temp_dir / candidate
                candidates.append(candidate)
        candidates.append(Path(ydl.prepare_filename(info)))
        video_id = str(info.get("id") or "")
        if video_id:
            candidates.extend(
                sorted(
                    p for p in temp_dir.iterdir() if p.name.startswith(video_id + ".")
                )
            )
        for candidate in candidates:
            if (
                candidate.is_file()
                and candidate.suffix.lower() in VIDEO_EXTENSIONS
                and candidate.stat().st_size > 0
            ):
                return candidate
    raise RuntimeError(f"Downloaded video file not found for: {source}")


def is_already_processed(output_dir: Path, video_id: str) -> bool:
    meta_path = output_dir / "videos.parquet"
    if not meta_path.exists():
        return False
    try:
        for row in pq.read_table(meta_path).to_pylist():
            if row.get("video_id") == video_id and row.get("status") == "completed":
                out_video = output_dir / f"{video_id}.mp4"
                out_detections = output_dir / "detections" / f"{video_id}.parquet"
                if (
                    out_video.exists()
                    and out_detections.exists()
                    and out_video.stat().st_size > 0
                    and out_detections.stat().st_size > 0
                ):
                    return True
    except Exception:
        return False
    return False


def process_video(
    get_model: Callable[[], YOLO],
    output_dir: Path,
    source: str,
    target_fps: float | None = None,
    conf: float = 0.25,
    reprocess: bool = False,
    device: str = "cpu",
    batch_size: int = 8,
    annotate: bool = True,
) -> str:
    started_at = datetime.now(timezone.utc)
    safe_id = (
        safe_video_id(extract_yt_id(source))
        if is_youtube_url(source)
        else local_video_id(Path(source).expanduser().resolve())
    )
    precision = _half_precision_kwargs() if device != "cpu" else {}
    title = source
    duration = None
    video_fps = 0.0
    processed_fps = 0.0
    eff_stride = 1
    w = 0
    h = 0
    frame_idx = 0
    processed_frames_count = 0
    reported_total = 0
    total = None
    cap = None
    writer = None
    temp_dir = None
    tmp_video = None
    detections = []
    try:
        if is_youtube_url(source):
            info, raw_info = probe_youtube(source)
        else:
            info, raw_info = local_video_info(source), None
        safe_id = safe_video_id(info.video_id)
        title = info.title
        duration = info.duration
        if not reprocess and is_already_processed(output_dir, safe_id):
            print(f"Skipping already processed video: {safe_id} ({title})")
            return "skipped"
        model = get_model()
        if info.path is None:
            if raw_info is None:
                raise RuntimeError(f"Missing YouTube metadata for: {source}")
            temp_dir = tempfile.TemporaryDirectory(prefix="beams-")
            downloaded_path = download_youtube(source, raw_info, Path(temp_dir.name))
            info = replace(info, path=downloaded_path)
        if info.path is None or not info.path.is_file():
            raise FileNotFoundError(f"Video file not found for: {source}")
        cap = cv2.VideoCapture(str(info.path))
        if not cap.isOpened():
            raise RuntimeError(f"Could not open video: {info.path}")
        raw_width = _float_or_none(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        raw_height = _float_or_none(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        w = int(raw_width) if raw_width and raw_width > 0 else 0
        h = int(raw_height) if raw_height and raw_height > 0 else 0
        if w <= 0 or h <= 0:
            ok, first_frame = cap.read()
            if not ok:
                raise RuntimeError(f"Could not read video dimensions: {info.path}")
            h, w = first_frame.shape[:2]
            cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
        raw_fps = _float_or_none(cap.get(cv2.CAP_PROP_FPS))
        if raw_fps and raw_fps > 0:
            video_fps = raw_fps
        else:
            video_fps = info.fps or 30.0
        if not math.isfinite(video_fps) or video_fps <= 0:
            video_fps = 30.0
        raw_total = _float_or_none(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        if raw_total and raw_total > 0:
            reported_total = int(raw_total)
            total = reported_total
        else:
            total = int((info.duration or 0) * video_fps) or None
        if target_fps is not None:
            eff_stride = max(1, round(video_fps / target_fps))
        else:
            eff_stride = 1
        processed_fps = max(0.1, float(video_fps / eff_stride))
        out_video = output_dir / f"{safe_id}.mp4"
        tmp_video = output_dir / f"{safe_id}.tmp.mp4"
        writer = make_writer(tmp_video, processed_fps, (w, h))
        if not writer.isOpened():
            raise RuntimeError(f"Could not open video writer for {tmp_video}")
        print(f"\nProcessing: '{title}'")
        print(
            f"[{w}x{h} @ video_fps={video_fps:.1f} -> processed_fps={processed_fps:.1f} (stride={eff_stride}) | Device: {device}]"
        )
        with (
            torch.inference_mode(),
            tqdm(
                total=total,
                desc="Annotating",
                unit="frames",
            ) as pbar,
        ):
            while cap.isOpened():
                batch_frames = []
                batch_meta = []
                while len(batch_frames) < batch_size:
                    ret, frame = cap.read()
                    if not ret:
                        break
                    batch_frames.append(frame)
                    batch_meta.append((frame_idx, round(frame_idx / video_fps, 3)))
                    frame_idx += 1
                    pbar.update(1)
                    for _ in range(eff_stride - 1):
                        if not cap.grab():
                            break
                        frame_idx += 1
                        pbar.update(1)
                if not batch_frames:
                    break
                results = model.predict(
                    batch_frames,
                    conf=conf,
                    device=device,
                    **precision,
                    verbose=False,
                )
                for res, (idx, ts), frame in zip(results, batch_meta, batch_frames):
                    if res.obb is not None and len(res.obb):
                        class_ids = res.obb.cls.cpu().tolist()
                        confidences = res.obb.conf.cpu().tolist()
                        boxes = res.obb.xywhr.cpu().tolist()
                        for cls_id, confidence, (cx, cy, bw, bh, rotation) in zip(
                            class_ids, confidences, boxes
                        ):
                            brand_name = model.names.get(int(cls_id), str(cls_id))
                            angle_deg = float(math.degrees(rotation))
                            detections.append(
                                {
                                    "video_id": safe_id,
                                    "frame_idx": idx,
                                    "timestamp_sec": ts,
                                    "brand_id": int(cls_id),
                                    "brand_name": str(brand_name),
                                    "confidence": float(confidence),
                                    "cx": float(cx),
                                    "cy": float(cy),
                                    "w": float(bw),
                                    "h": float(bh),
                                    "screen_pct": float((bw * bh) / (w * h) * 100.0),
                                    "angle_deg": angle_deg,
                                }
                            )
                    output_frame = (
                        res.plot(line_width=1, font_size=0.4, labels=True, conf=True)
                        if annotate
                        else frame
                    )
                    writer.write(output_frame)
                    processed_frames_count += 1
        cap.release()
        cap = None
        writer.release()
        writer = None
        if processed_frames_count == 0:
            raise RuntimeError(f"No frames could be read from: {info.path}")
        actual_duration = frame_idx / video_fps if video_fps > 0 else 0.0
        if reported_total > 0:
            tolerance = max(2, eff_stride, int(reported_total * 0.01))
            if frame_idx < reported_total - tolerance:
                raise RuntimeError(
                    f"Video ended early: decoded {frame_idx}/{reported_total} frames"
                )
        if (
            duration
            and duration > 0
            and actual_duration < duration - max(1.0, duration * 0.02)
        ):
            raise RuntimeError(
                f"Video ended early: {actual_duration:.1f}s/{duration:.1f}s"
            )
        parquet_path = save_detections(output_dir, safe_id, detections)
        saved = save_video_metadata(
            output_dir,
            build_metadata(
                safe_id,
                title,
                "completed",
                None,
                conf,
                float(actual_duration),
                float(video_fps),
                float(processed_fps),
                int(frame_idx),
                int(processed_frames_count),
                int(w),
                int(h),
                started_at,
            ),
        )
        if saved is None:
            raise RuntimeError(f"Failed to save metadata for {safe_id}")
        os.replace(tmp_video, out_video)
        tmp_video = None
        print(f"Video saved: {out_video}")
        print(f"Saved {len(detections)} detections: {parquet_path}")
        return "completed"
    except Exception as e:
        print(f"Error processing video '{source}': {e}", file=sys.stderr)
        failed_duration = (
            float(frame_idx / video_fps) if video_fps > 0 else float(duration or 0.0)
        )
        saved = save_video_metadata(
            output_dir,
            build_metadata(
                safe_id,
                title,
                "failed",
                str(e),
                conf,
                failed_duration,
                float(video_fps),
                float(processed_fps),
                int(frame_idx),
                int(processed_frames_count),
                int(w),
                int(h),
                started_at,
            ),
        )
        if saved is None:
            print(
                f"Error: could not record failed status for {safe_id}",
                file=sys.stderr,
            )
        return "failed"
    finally:
        if cap is not None and cap.isOpened():
            cap.release()
        if writer is not None:
            try:
                writer.release()
            except Exception as e:
                print(f"Failed to finalize video: {e}", file=sys.stderr)
        if tmp_video is not None:
            try:
                tmp_video.unlink(missing_ok=True)
            except OSError as e:
                print(
                    f"Failed to remove temporary video {tmp_video}: {e}",
                    file=sys.stderr,
                )
        if temp_dir is not None:
            try:
                temp_dir.cleanup()
            except Exception as e:
                print(
                    f"Failed to clean temporary directory: {e}",
                    file=sys.stderr,
                )


def run_pipeline(
    source: str,
    fps: float | None = None,
    conf: float = 0.25,
    reprocess: bool = False,
    batch_size: int = 8,
    annotate: bool = True,
) -> tuple[int, int, int]:
    base_dir = Path(__file__).resolve().parent.parent
    model_path = base_dir / "model.pt"
    output_dir = (base_dir / "outputs").resolve()
    video_items = get_video_items(source)
    if not video_items:
        raise ValueError("No videos found.")
    if not model_path.is_file():
        raise FileNotFoundError(
            f"Model file not found: {model_path}. Commit it with Git LFS or place it at the repository root."
        )
    output_dir.mkdir(parents=True, exist_ok=True)
    device = "0" if torch.cuda.is_available() else "cpu"
    if device != "cpu":
        torch.backends.cudnn.benchmark = True
    model = None

    def get_model() -> YOLO:
        nonlocal model
        if model is None:
            model = YOLO(str(model_path))
        return model

    completed = 0
    skipped = 0
    failed = 0
    print(f"Found {len(video_items)} video(s) to process.")
    for index, item in enumerate(video_items, 1):
        if len(video_items) > 1:
            print(f"\n--- Video [{index}/{len(video_items)}] ---")
        status = process_video(
            get_model,
            output_dir,
            item,
            target_fps=fps,
            conf=conf,
            reprocess=reprocess,
            device=device,
            batch_size=batch_size,
            annotate=annotate,
        )
        if status == "completed":
            completed += 1
        elif status == "skipped":
            skipped += 1
        else:
            failed += 1
    return completed, skipped, failed


def main() -> int:
    parser = argparse.ArgumentParser(
        prog="main.py",
        epilog="Example: uv run main.py --source video.mp4 --fps 2",
    )
    parser.add_argument(
        "--source",
        required=True,
        metavar="SOURCE",
        help="YouTube video/playlist URL or local video file/folder",
    )
    parser.add_argument(
        "--fps",
        type=_positive_float,
        metavar="N",
        help="frames/sec to process (default: native)",
    )
    parser.add_argument(
        "--conf",
        type=_probability,
        default=0.25,
        metavar="0-1",
        help="min detection confidence (default: %(default)s)",
    )
    parser.add_argument(
        "--reprocess",
        action="store_true",
        help="reprocess videos even if already completed",
    )
    parser.add_argument(
        "--batch",
        type=_positive_int,
        default=8,
        metavar="N",
        help="frames per inference batch (default: %(default)s)",
    )
    parser.add_argument(
        "--no-annotate",
        action="store_true",
        help="write frames without detection overlays (faster)",
    )
    args = parser.parse_args()
    try:
        completed, skipped, failed = run_pipeline(
            args.source,
            fps=args.fps,
            conf=args.conf,
            reprocess=args.reprocess,
            batch_size=args.batch,
            annotate=not args.no_annotate,
        )
    except Exception as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1
    print(f"\nCompleted: {completed} | Skipped: {skipped} | Failed: {failed}")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())

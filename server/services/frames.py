from pathlib import Path
import shutil
import subprocess


def extract_frame_jpeg(video_path: Path, timestamp_sec: float) -> bytes:
    if not video_path.is_file():
        raise FileNotFoundError(str(video_path))

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg binary not found on PATH")

    ts = f"{max(0.0, timestamp_sec):.6f}"
    result = subprocess.run(
        [
            ffmpeg,
            "-v",
            "error",
            "-ss",
            ts,
            "-i",
            str(video_path),
            "-frames:v",
            "1",
            "-f",
            "image2",
            "-c:v",
            "mjpeg",
            "-q:v",
            "3",
            "pipe:1",
        ],
        capture_output=True,
        check=False,
    )
    if result.returncode != 0:
        err = result.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(err or f"ffmpeg exited with code {result.returncode}")
    if not result.stdout:
        raise ValueError(f"No frame found at timestamp {ts}s")
    return result.stdout

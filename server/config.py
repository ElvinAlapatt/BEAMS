import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
OUTPUT_DIR = Path(
    os.getenv("BEAMS_OUTPUT_DIR", str(BASE_DIR.parent / "outputs"))
).resolve()

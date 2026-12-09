from fastapi import APIRouter

from config import OUTPUT_DIR

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "output_dir": str(OUTPUT_DIR),
        "exists": OUTPUT_DIR.is_dir(),
    }

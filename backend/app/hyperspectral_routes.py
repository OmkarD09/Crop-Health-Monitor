"""Authenticated, bounded route for research-only local GeoTIFF / ENVI hyperspectral cubes."""
from __future__ import annotations

from fastapi import APIRouter, File, HTTPException, UploadFile

from app.accounts import User
from app.hyperspectral_lab import MAX_LAB_UPLOAD_BYTES, analyze_local_hyperspectral_tiff

router = APIRouter(prefix="/api/hyperspectral", tags=["Hyperspectral Lab"])


@router.post("/analyze")
async def analyze_uploaded_hyperspectral(
    user: User,
    geotiff: UploadFile = File(...),
    envi_hdr: UploadFile | None = File(default=None),
):
    """Run pure-NumPy PCA, K-Means, Isolation Forest, and NDVI/NDRE on an uploaded GeoTIFF."""
    tif_bytes = await geotiff.read(MAX_LAB_UPLOAD_BYTES + 1)
    if len(tif_bytes) > MAX_LAB_UPLOAD_BYTES:
        raise HTTPException(422, "GeoTIFF file exceeds the 25 MB upload limit.")

    hdr_text: str | None = None
    if envi_hdr is not None:
        hdr_bytes = await envi_hdr.read(256 * 1024)
        hdr_text = hdr_bytes.decode("utf-8", errors="ignore")

    try:
        return analyze_local_hyperspectral_tiff(
            tif_bytes,
            hdr_text=hdr_text,
            filename=geotiff.filename or "upload.tif",
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

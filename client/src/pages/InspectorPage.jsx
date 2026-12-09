import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ImageOff,
  Loader2,
} from 'lucide-preact'
import { getFrameUrl } from '../api/videos.js'
import {
  extractUniqueBrands,
  formatDuration,
  formatNumber,
  formatTimestamp,
  groupDetectionsByFrame,
} from '../utils/format.js'

export function InspectorPage({
  video,
  detections,
  loading,
  error,
  requestedFrameIdx,
  onClearRequestedFrame,
}) {
  const [brandFilter, setBrandFilter] = useState('')
  const [framePos, setFramePos] = useState(0)
  const imgRef = useRef(null)
  const [imgState, setImgState] = useState({ src: null, status: 'loading' })

  const allFrames = useMemo(
    () => groupDetectionsByFrame(detections),
    [detections]
  )
  const brands = useMemo(() => extractUniqueBrands(detections), [detections])

  const visibleFrames = useMemo(() => {
    if (!brandFilter) return allFrames
    return allFrames.filter((f) =>
      f.detections.some((d) => d.brand_name === brandFilter)
    )
  }, [allFrames, brandFilter])

  useEffect(() => {
    setBrandFilter('')
    setFramePos(0)
  }, [video?.video_id])

  useEffect(() => {
    if (requestedFrameIdx === null || requestedFrameIdx === undefined) return
    if (allFrames.length === 0) return
    setBrandFilter('')
    const idx = allFrames.findIndex((f) => f.frame_idx === requestedFrameIdx)
    if (idx >= 0) {
      setFramePos(idx)
    }
    onClearRequestedFrame()
  }, [requestedFrameIdx, allFrames, onClearRequestedFrame])

  useEffect(() => {
    if (framePos >= visibleFrames.length) {
      setFramePos(0)
    }
  }, [visibleFrames.length, framePos])

  const activeFrame = visibleFrames[framePos] || null
  const frameSrc =
    video && activeFrame
      ? getFrameUrl(video.video_id, { frameIdx: activeFrame.frame_idx })
      : null

  const imgStatus = !frameSrc
    ? 'loading'
    : imgState.src === frameSrc
      ? imgState.status
      : 'loading'

  useEffect(() => {
    const img = imgRef.current
    if (!frameSrc || !img || !img.complete) return
    setImgState({
      src: frameSrc,
      status: img.naturalWidth > 0 ? 'loaded' : 'error',
    })
  }, [frameSrc])

  useEffect(() => {
    const onKeyDown = (e) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return
      }
      if (e.key === 'ArrowLeft') {
        setFramePos((p) => Math.max(0, p - 1))
      } else if (e.key === 'ArrowRight') {
        setFramePos((p) => Math.min(visibleFrames.length - 1, p + 1))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [visibleFrames.length])

  if (!video) {
    return (
      <div className="rounded-lg border border-[#2e2e2e] bg-[#1c1c1c] p-14 text-center text-xs text-[#a1a1a1]">
        Select a video from the sidebar.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#2e2e2e] bg-[#1c1c1c] px-4 py-3">
        <div className="min-w-0">
          <h1 className="truncate text-sm font-medium text-[#ededed]">
            {video.title || video.video_id}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#a1a1a1] tabular-nums">
            <span>{formatDuration(video.duration_sec)}</span>
            <span>·</span>
            <span>
              {video.width}×{video.height}
            </span>
            <span>·</span>
            <span>{detections.length} detections</span>
            <span>·</span>
            <span>{brands.length} brands</span>
          </div>
        </div>

        <select
          value={brandFilter}
          onChange={(e) => {
            setBrandFilter(e.currentTarget.value)
            setFramePos(0)
          }}
          className="rounded-md border border-[#2e2e2e] bg-[#121212] px-3 py-1.5 text-xs text-[#ededed] focus:border-[#3ecf8e] focus:outline-none"
        >
          {/* <option value="">All Brands ({allFrames.length} frames)</option> */}
          <option value="">All Brands</option>
          {brands.map((b) => (
            <option key={b.name} value={b.name}>
              {b.name} ({b.count})
            </option>
          ))}
        </select>
      </div>

      {loading && (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-[#2e2e2e] bg-[#1c1c1c] p-16 text-xs text-[#a1a1a1]">
          <Loader2 className="h-4 w-4 animate-spin text-[#3ecf8e]" />
          Loading...
        </div>
      )}

      {!loading && error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
          {error}
        </div>
      )}

      {!loading && !error && visibleFrames.length === 0 && (
        <div className="rounded-lg border border-[#2e2e2e] bg-[#1c1c1c] p-14 text-center text-xs text-[#a1a1a1]">
          No frames available.
        </div>
      )}

      {!loading && !error && activeFrame && (
        <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-12">
          <section className="overflow-hidden rounded-lg border border-[#2e2e2e] bg-[#1c1c1c] xl:col-span-8">
            <div className="flex items-center justify-between border-b border-[#262626] bg-[#171717] px-4 py-2.5 text-xs tabular-nums">
              <div className="flex items-center gap-2 text-[#a1a1a1]">
                <span>{formatTimestamp(activeFrame.timestamp_sec)}</span>
              </div>

              {frameSrc && (
                <a
                  href={frameSrc}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#a1a1a1] transition hover:text-[#ededed]"
                >
                  Open
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            <div className="relative aspect-video w-full bg-[#0a0a0a]">
              {imgStatus === 'loading' && (
                <div className="absolute inset-0 flex items-center justify-center bg-[#0a0a0a]/80">
                  <Loader2 className="h-5 w-5 animate-spin text-[#3ecf8e]" />
                </div>
              )}
              {imgStatus === 'error' ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-[#a1a1a1]">
                  <ImageOff className="h-5 w-5" />
                  Unavailable
                </div>
              ) : (
                <img
                  key={frameSrc}
                  ref={imgRef}
                  src={frameSrc}
                  alt={`Frame ${activeFrame.frame_idx}`}
                  onLoad={() =>
                    setImgState({ src: frameSrc, status: 'loaded' })
                  }
                  onError={() =>
                    setImgState({ src: frameSrc, status: 'error' })
                  }
                  className="h-full w-full object-contain"
                />
              )}
            </div>

            <div className="flex items-center gap-3 border-t border-[#262626] bg-[#171717] px-4 py-2.5">
              <button
                type="button"
                disabled={framePos <= 0}
                onClick={() => setFramePos((p) => Math.max(0, p - 1))}
                className="inline-flex items-center gap-1 rounded-md border border-[#2e2e2e] bg-[#232323] px-2.5 py-1 text-xs font-medium text-[#ededed] transition hover:border-[#3e3e3e] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>

              <input
                type="range"
                min={0}
                max={Math.max(0, visibleFrames.length - 1)}
                value={framePos}
                onInput={(e) => setFramePos(Number(e.currentTarget.value))}
                className="h-1 flex-1 cursor-pointer accent-[#3ecf8e]"
              />

              <span className="min-w-[64px] text-center font-mono text-[11px] text-[#a1a1a1] tabular-nums">
                {framePos + 1} / {visibleFrames.length}
              </span>

              <button
                type="button"
                disabled={framePos >= visibleFrames.length - 1}
                onClick={() =>
                  setFramePos((p) => Math.min(visibleFrames.length - 1, p + 1))
                }
                className="inline-flex items-center gap-1 rounded-md border border-[#2e2e2e] bg-[#232323] px-2.5 py-1 text-xs font-medium text-[#ededed] transition hover:border-[#3e3e3e] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>

          <aside className="flex flex-col overflow-hidden rounded-lg border border-[#2e2e2e] bg-[#1c1c1c] xl:col-span-4 xl:[contain:size]">
            <div className="flex items-center justify-between border-b border-[#262626] bg-[#171717] px-4 py-2.5 text-xs">
              <span className="font-medium text-[#ededed]">
                Detections ({activeFrame.detections.length})
              </span>
              <span className="font-mono text-[11px] text-[#b4b4b4] tabular-nums">
                Clutter {activeFrame.clutter}
              </span>
            </div>

            <div className="max-h-[540px] min-h-0 flex-1 divide-y divide-[#262626] overflow-y-auto xl:max-h-none">
              {activeFrame.detections.map((det, idx) => {
                const pct = Math.min(
                  100,
                  Math.max(0, (det.confidence || 0) * 100)
                )
                const highlighted = brandFilter && det.brand_name === brandFilter
                return (
                  <div
                    key={`${det.brand_id}-${idx}`}
                    className={`px-4 py-3 transition-colors ${highlighted ? 'bg-[#232323]' : 'hover:bg-[#202020]'
                      }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#ededed]">
                        {det.brand_name}
                      </span>
                      <span className="font-mono text-[11px] font-medium text-[#3ecf8e] tabular-nums">
                        {pct.toFixed(1)}%
                      </span>
                    </div>

                    <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[#2a2a2a]">
                      <div
                        className="h-full rounded-full bg-[#3ecf8e]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#b4b4b4] tabular-nums">
                      <span title="Logo box area as a percentage of the frame">
                        Area {formatNumber(det.screen_pct, 2)}%
                      </span>
                      <span title="Distance from the frame center (0 = center, 1 = corner)">
                        Center offset {formatNumber(det.center_dist, 2)}
                      </span>
                      <span title="Rotation of the oriented bounding box">
                        Rotation {formatNumber(det.angle_deg, 1)}°
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}

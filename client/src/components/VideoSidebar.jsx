import { useMemo, useState } from 'preact/hooks'
import { Film, Search } from 'lucide-preact'
import { formatDuration } from '../utils/format.js'

export function VideoSidebar({
  videos,
  totalRows,
  selectedVideoId,
  onSelectVideo,
  loading,
  error,
}) {
  const [query, setQuery] = useState('')

  const filteredVideos = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return videos
    return videos.filter(
      (v) =>
        (v.title || '').toLowerCase().includes(term) ||
        (v.video_id || '').toLowerCase().includes(term)
    )
  }, [videos, query])

  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-[#2e2e2e] bg-[#171717] lg:sticky lg:top-12 lg:h-[calc(100vh-3rem)] lg:w-72 lg:border-r lg:border-b-0">
      <div className="border-b border-[#262626] p-3">
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] font-medium tracking-wider text-[#a1a1a1] uppercase">
            Videos
          </span>
          <span className="font-mono text-[11px] text-[#a1a1a1] tabular-nums">
            {videos.length}
            {totalRows > videos.length ? ` / ${totalRows}` : ''}
          </span>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#a1a1a1]" />
          <input
            type="text"
            value={query}
            onInput={(e) => setQuery(e.currentTarget.value)}
            placeholder="Filter videos..."
            className="w-full rounded-md border border-[#2e2e2e] bg-[#121212] py-1.5 pr-3 pl-8 text-xs text-[#ededed] placeholder:text-[#a1a1a1] focus:border-[#3ecf8e] focus:outline-none"
          />
        </div>
      </div>

      <div className="max-h-60 flex-1 space-y-0.5 overflow-y-auto p-2 lg:max-h-none">
        {loading && (
          <div className="space-y-1.5 p-1">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-12 animate-pulse rounded-md bg-[#232323]"
              />
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="rounded-md border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {!loading && !error && filteredVideos.length === 0 && (
          <p className="px-2 py-8 text-center text-xs text-[#a1a1a1]">
            No videos found
          </p>
        )}

        {!loading &&
          !error &&
          filteredVideos.map((video) => {
            const active = video.video_id === selectedVideoId
            const failed = video.status && video.status !== 'completed'
            return (
              <button
                key={video.video_id}
                type="button"
                onClick={() => onSelectVideo(video.video_id)}
                className={`group flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition ${active
                    ? 'bg-[#232323] text-[#ededed] ring-1 ring-[#333333]'
                    : 'text-[#a1a1a1] hover:bg-[#1f1f1f] hover:text-[#ededed]'
                  }`}
              >
                <Film
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${active
                      ? 'text-[#3ecf8e]'
                      : 'text-[#a1a1a1] group-hover:text-[#a1a1a1]'
                    }`}
                />
                <div className="min-w-0 flex-1">
                  <p
                    className={`truncate text-xs font-medium ${active ? 'text-[#ededed]' : 'text-[#cfcfcf]'
                      }`}
                  >
                    {video.title || video.video_id}
                  </p>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#a1a1a1] tabular-nums">
                    <span className="font-mono text-[10px]">
                      {video.video_id}
                    </span>
                    <span>·</span>
                    <span>{formatDuration(video.duration_sec)}</span>
                    <span>·</span>
                    <span>{video.processed_frames ?? 0}f</span>
                    {failed && (
                      <span className="ml-auto text-[10px] text-rose-400">
                        failed
                      </span>
                    )}
                  </div>
                </div>
              </button>
            )
          })}
      </div>
    </aside>
  )
}

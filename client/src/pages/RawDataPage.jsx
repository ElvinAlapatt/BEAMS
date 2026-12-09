import { useEffect, useState } from 'preact/hooks'
import { getDetections } from '../api/videos.js'
import { DataTable } from '../components/DataTable.jsx'

const PAGE_SIZE = 100

export function RawDataPage({
  selectedVideo,
  videosData,
  videosLoading,
  videosError,
  videosOffset,
  onVideosPageChange,
  onInspectFrame,
}) {
  const [tableTab, setTableTab] = useState('detections')
  const [offset, setOffset] = useState(0)
  const [detPage, setDetPage] = useState({
    columns: [],
    rows: [],
    total_rows: 0,
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    setOffset(0)
  }, [selectedVideo?.video_id, tableTab])

  useEffect(() => {
    if (tableTab !== 'detections' || !selectedVideo?.video_id) return

    const controller = new AbortController()
    setLoading(true)
    setError(null)

    getDetections(
      selectedVideo.video_id,
      { limit: PAGE_SIZE, offset },
      controller.signal
    )
      .then((data) => {
        setDetPage(data)
        setLoading(false)
      })
      .catch((err) => {
        if (err.code === 'ERR_CANCELED') return
        setError(err.message)
        setLoading(false)
      })

    return () => controller.abort()
  }, [selectedVideo?.video_id, tableTab, offset])

  const isVideosTab = tableTab === 'videos'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg border border-[#2e2e2e] bg-[#171717] p-0.5">
          <button
            type="button"
            onClick={() => setTableTab('detections')}
            className={`rounded-md px-3 py-1 text-xs font-medium transition ${!isVideosTab
                ? 'bg-[#232323] text-[#ededed] ring-1 ring-[#363636]'
                : 'text-[#a1a1a1] hover:text-[#ededed]'
              }`}
          >
            Detections{selectedVideo ? ` · ${selectedVideo.video_id}` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTableTab('videos')}
            className={`rounded-md px-3 py-1 text-xs font-medium transition ${isVideosTab
                ? 'bg-[#232323] text-[#ededed] ring-1 ring-[#363636]'
                : 'text-[#a1a1a1] hover:text-[#ededed]'
              }`}
          >
            Videos ({videosData.total_rows || 0})
          </button>
        </div>
      </div>

      {isVideosTab ? (
        <DataTable
          columns={videosData.columns || []}
          rows={videosData.rows || []}
          totalRows={videosData.total_rows || 0}
          limit={videosData.limit || PAGE_SIZE}
          offset={videosOffset || videosData.offset || 0}
          onPageChange={onVideosPageChange}
          loading={videosLoading}
          error={videosError}
        />
      ) : !selectedVideo ? (
        <div className="rounded-lg border border-[#2e2e2e] bg-[#1c1c1c] p-14 text-center text-xs text-[#a1a1a1]">
          Select a video from the sidebar.
        </div>
      ) : (
        <DataTable
          columns={detPage.columns || []}
          rows={detPage.rows || []}
          totalRows={detPage.total_rows || 0}
          limit={PAGE_SIZE}
          offset={offset}
          onPageChange={setOffset}
          onInspectFrame={onInspectFrame}
          loading={loading}
          error={error}
        />
      )}
    </div>
  )
}

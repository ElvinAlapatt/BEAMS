import { useCallback, useEffect, useMemo, useState } from 'preact/hooks'
import { Loader2 } from 'lucide-preact'
import { getAllDetections, getHealth, getVideos } from './api/videos.js'
import { Navbar } from './components/Navbar.jsx'
import { ServerDownPage } from './components/ServerDownPage.jsx'
import { VideoSidebar } from './components/VideoSidebar.jsx'
import { InspectorPage } from './pages/InspectorPage.jsx'
import { RawDataPage } from './pages/RawDataPage.jsx'

const SERVER_RETRY_MS = 5000
const DEFAULT_VIDEOS_LIMIT = 100

export function App() {
  const [activePage, setActivePage] = useState('inspector')
  const [serverStatus, setServerStatus] = useState('checking')
  const [serverError, setServerError] = useState(null)

  const [videosOffset, setVideosOffset] = useState(0)
  const [videosData, setVideosData] = useState({
    columns: [],
    rows: [],
    total_rows: 0,
    limit: DEFAULT_VIDEOS_LIMIT,
    offset: 0,
  })
  const [videosLoading, setVideosLoading] = useState(true)
  const [videosError, setVideosError] = useState(null)

  const [selectedVideoId, setSelectedVideoId] = useState(null)
  const [requestedFrameIdx, setRequestedFrameIdx] = useState(null)

  const [detections, setDetections] = useState([])
  const [detectionsVideoId, setDetectionsVideoId] = useState(null)
  const [detectionsLoading, setDetectionsLoading] = useState(false)
  const [detectionsError, setDetectionsError] = useState(null)

  useEffect(() => {
    let active = true
    let timer

    const checkHealth = async () => {
      try {
        await getHealth()
        if (!active) return
        setServerError(null)
        setServerStatus('ok')
      } catch (err) {
        if (!active) return
        setServerError(err.message || 'Unable to reach the server')
        setServerStatus('down')
      } finally {
        if (active) {
          timer = setTimeout(checkHealth, SERVER_RETRY_MS)
        }
      }
    }

    checkHealth()

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    if (serverStatus !== 'ok') return

    const controller = new AbortController()

    setVideosLoading(true)
    setVideosError(null)
    getVideos({ limit: DEFAULT_VIDEOS_LIMIT, offset: videosOffset }, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setVideosData(data)
        setVideosLoading(false)
        setSelectedVideoId((prev) => {
          const rows = data.rows || []
          if (rows.some((video) => video.video_id === prev)) return prev
          return rows[0]?.video_id || null
        })
      })
      .catch((err) => {
        if (controller.signal.aborted || err.code === 'ERR_CANCELED') return
        setVideosError(err.message)
        setVideosLoading(false)
      })

    return () => controller.abort()
  }, [serverStatus, videosOffset])

  useEffect(() => {
    if (serverStatus !== 'ok' || !selectedVideoId) return

    const controller = new AbortController()
    setDetectionsLoading(true)
    setDetectionsError(null)

    getAllDetections(selectedVideoId, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setDetections(data.rows || [])
        setDetectionsVideoId(selectedVideoId)
        setDetectionsLoading(false)
      })
      .catch((err) => {
        if (controller.signal.aborted || err.code === 'ERR_CANCELED') return
        setDetections([])
        setDetectionsVideoId(selectedVideoId)
        setDetectionsError(err.message)
        setDetectionsLoading(false)
      })

    return () => controller.abort()
  }, [serverStatus, selectedVideoId])

  const selectedVideo = useMemo(
    () =>
      (videosData.rows || []).find((v) => v.video_id === selectedVideoId) ||
      null,
    [videosData.rows, selectedVideoId]
  )

  const handleVideosOffsetChange = useCallback((value) => {
    setVideosOffset(value)
  }, [])

  const handleInspectFrame = useCallback((frameIdx) => {
    setRequestedFrameIdx(frameIdx)
    setActivePage('inspector')
  }, [])

  const clearRequestedFrame = useCallback(() => {
    setRequestedFrameIdx(null)
  }, [])

  if (serverStatus === 'down') {
    return <ServerDownPage error={serverError} />
  }

  if (serverStatus === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 bg-[#121212] text-xs text-[#a1a1a1]">
        <Loader2 className="h-4 w-4 animate-spin text-[#3ecf8e]" />
        Connecting to server…
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#121212] text-[#ededed]">
      <Navbar activePage={activePage} onPageChange={setActivePage} />

      <div className="flex flex-col lg:flex-row">
        <VideoSidebar
          videos={videosData.rows || []}
          totalRows={videosData.total_rows || 0}
          selectedVideoId={selectedVideoId}
          onSelectVideo={(id) => {
            setRequestedFrameIdx(null)
            setSelectedVideoId(id)
          }}
          loading={videosLoading}
          error={videosError}
        />

        <main className="min-w-0 flex-1 p-4 sm:p-6">
          {activePage === 'inspector' ? (
            <InspectorPage
              video={selectedVideo}
              detections={
                detectionsVideoId === selectedVideoId ? detections : []
              }
              loading={
                detectionsLoading ||
                (Boolean(selectedVideoId) &&
                  detectionsVideoId !== selectedVideoId)
              }
              error={detectionsError}
              requestedFrameIdx={requestedFrameIdx}
              onClearRequestedFrame={clearRequestedFrame}
            />
          ) : (
            <RawDataPage
              selectedVideo={selectedVideo}
              videosData={videosData}
              videosLoading={videosLoading}
              videosError={videosError}
              videosOffset={videosOffset}
              onVideosPageChange={handleVideosOffsetChange}
              onInspectFrame={handleInspectFrame}
            />
          )}
        </main>
      </div>
    </div>
  )
}

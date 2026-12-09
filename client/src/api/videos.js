import { API_BASE, apiClient } from './client.js'

export async function getHealth(signal) {
  const { data } = await apiClient.get('/health', { signal, timeout: 4000 })
  if (!data || data.status !== 'ok') {
    throw new Error('Unexpected health check response from server')
  }
  return data
}

export async function getVideos({ limit = 100, offset = 0 } = {}, signal) {
  const { data } = await apiClient.get('/videos', {
    params: { limit, offset },
    signal,
  })
  return data
}

export async function getDetections(
  videoId,
  { limit = 100, offset = 0 } = {},
  signal
) {
  const { data } = await apiClient.get(
    `/videos/${encodeURIComponent(videoId)}/detections`,
    {
      params: { limit, offset },
      signal,
    }
  )
  return data
}

export async function getAllDetections(videoId, signal) {
  const pageSize = 5000
  let offset = 0
  let totalRows = 0
  let columns = []
  const rows = []

  while (true) {
    const page = await getDetections(
      videoId,
      { limit: pageSize, offset },
      signal
    )
    if (columns.length === 0) {
      columns = page.columns || []
      totalRows = page.total_rows || 0
    }
    const batch = page.rows || []
    rows.push(...batch)
    offset += batch.length
    if (batch.length === 0 || offset >= totalRows) {
      break
    }
  }

  return { total_rows: totalRows, columns, rows }
}

export function getFrameUrl(videoId, { frameIdx, t } = {}) {
  const params = new URLSearchParams()
  if (frameIdx !== undefined && frameIdx !== null) {
    params.set('frame_idx', String(frameIdx))
  } else if (t !== undefined && t !== null) {
    params.set('t', String(t))
  }
  const base = API_BASE.replace(/\/$/, '')
  return `${base}/videos/${encodeURIComponent(videoId)}/frame?${params.toString()}`
}

export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) {
    return '—'
  }
  const total = Math.max(0, Math.round(seconds))
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function formatTimestamp(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) {
    return '0.00s'
  }
  return `${Number(seconds).toFixed(2)}s`
}

export function formatNumber(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—'
  }
  return Number(value).toFixed(digits)
}

export function formatCellValue(value) {
  if (value === null || value === undefined) {
    return '—'
  }
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : value.toFixed(4)
  }
  return String(value)
}

export function groupDetectionsByFrame(rows) {
  const map = new Map()
  for (const row of rows) {
    const key = row.frame_idx
    if (!map.has(key)) {
      map.set(key, {
        frame_idx: row.frame_idx,
        timestamp_sec: row.timestamp_sec,
        clutter: row.clutter ?? 0,
        detections: [],
      })
    }
    map.get(key).detections.push(row)
  }
  return Array.from(map.values()).sort((a, b) => a.frame_idx - b.frame_idx)
}

export function extractUniqueBrands(rows) {
  const counts = new Map()
  for (const row of rows) {
    const name = row.brand_name || `Brand #${row.brand_id}`
    counts.set(name, (counts.get(name) || 0) + 1)
  }
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
}

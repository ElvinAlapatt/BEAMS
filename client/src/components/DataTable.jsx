import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-preact'
import { formatCellValue } from '../utils/format.js'

export function DataTable({
  columns,
  rows,
  totalRows,
  limit,
  offset,
  onPageChange,
  onInspectFrame,
  loading,
  error,
}) {
  if (loading) {
    return (
      <div className="rounded-lg border border-[#2e2e2e] bg-[#1c1c1c] p-10 text-center text-xs text-[#a1a1a1]">
        Loading...
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
        {error}
      </div>
    )
  }

  const startRow = totalRows === 0 ? 0 : offset + 1
  const endRow = Math.min(offset + rows.length, totalRows)
  const canPrev = offset > 0
  const canNext = offset + rows.length < totalRows

  return (
    <div className="overflow-hidden rounded-lg border border-[#2e2e2e] bg-[#171717]">
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-left text-xs">
          <thead className="border-b border-[#2e2e2e] bg-[#1c1c1c]">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.name}
                  scope="col"
                  className="border-r border-[#262626] px-3.5 py-2.5 font-medium whitespace-nowrap text-[#d4d4d4] last:border-r-0"
                >
                  <span>{col.name}</span>
                  <span className="ml-1.5 font-mono text-[10px] font-normal text-[#a1a1a1]">
                    {col.type}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#232323] bg-[#141414]">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={Math.max(columns.length, 1)}
                  className="px-4 py-10 text-center text-[#a1a1a1]"
                >
                  No rows
                </td>
              </tr>
            ) : (
              rows.map((row, idx) => (
                <tr key={idx} className="transition-colors hover:bg-[#1f1f1f]">
                  {columns.map((col) => {
                    const value = row[col.name]
                    const isFrameLink =
                      onInspectFrame &&
                      col.name === 'frame_idx' &&
                      value !== null &&
                      value !== undefined
                    return (
                      <td
                        key={col.name}
                        className="border-r border-[#222222] px-3.5 py-2 whitespace-nowrap text-[#cccccc] last:border-r-0 tabular-nums"
                      >
                        {isFrameLink ? (
                          <button
                            type="button"
                            onClick={() => onInspectFrame(value)}
                            className="inline-flex items-center gap-0.5 rounded border border-[#3ecf8e]/30 bg-[#3ecf8e]/10 px-2 py-0.5 font-mono text-[11px] font-medium text-[#3ecf8e] transition hover:bg-[#3ecf8e] hover:text-[#121212]"
                            title="View frame"
                          >
                            {value}
                            <ArrowUpRight className="h-3 w-3" />
                          </button>
                        ) : (
                          <span
                            className={
                              value === null || value === undefined
                                ? 'text-[#9a9a9a]'
                                : typeof value === 'number'
                                  ? 'font-mono text-[11px] text-[#d4d4d4]'
                                  : ''
                            }
                          >
                            {formatCellValue(value)}
                          </span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2e2e2e] bg-[#1c1c1c] px-4 py-2 text-xs text-[#a1a1a1]">
        <span className="font-mono text-[11px] tabular-nums">
          {startRow}–{endRow} of {totalRows} rows
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canPrev}
            onClick={() => onPageChange(Math.max(0, offset - limit))}
            className="inline-flex items-center gap-1 rounded-md border border-[#2e2e2e] bg-[#232323] px-2.5 py-1 text-xs font-medium text-[#ededed] transition hover:border-[#3e3e3e] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Prev
          </button>
          <button
            type="button"
            disabled={!canNext}
            onClick={() => onPageChange(offset + limit)}
            className="inline-flex items-center gap-1 rounded-md border border-[#2e2e2e] bg-[#232323] px-2.5 py-1 text-xs font-medium text-[#ededed] transition hover:border-[#3e3e3e] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}

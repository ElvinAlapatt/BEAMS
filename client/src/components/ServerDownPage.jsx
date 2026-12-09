import { ServerCrash } from 'lucide-preact'

export function ServerDownPage({ error }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0d0d0d] px-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/10">
        <ServerCrash className="h-7 w-7 text-rose-400" />
      </div>

      <h1 className="mt-6 text-xl font-semibold text-[#ededed]">
        Server Unavailable
      </h1>

      {error && (
        <div className="mt-5 w-full max-w-lg rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-left">
          <p className="text-[11px] font-medium tracking-wider text-rose-300 uppercase">
            Error
          </p>
          <p className="mt-1 font-mono text-xs break-words text-rose-200">
            {error}
          </p>
        </div>
      )}
    </div>
  )
}

import { Layers, Table2 } from 'lucide-preact'

export function Navbar({ activePage, onPageChange }) {
  return (
    <header className="sticky top-0 z-20 border-b border-[#2e2e2e] bg-[#171717]/95 backdrop-blur-md">
      <div className="relative flex h-12 items-center justify-center px-4 sm:px-5">
        <nav className="flex items-center gap-1 rounded-lg border border-[#2e2e2e] bg-[#121212] p-0.5">
          <button
            type="button"
            onClick={() => onPageChange('inspector')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${activePage === 'inspector'
                ? 'bg-[#232323] text-[#ededed] shadow-xs ring-1 ring-[#363636]'
                : 'text-[#a1a1a1] hover:text-[#ededed]'
              }`}
          >
            <Layers
              className={`h-3.5 w-3.5 ${activePage === 'inspector' ? 'text-[#3ecf8e]' : ''
                }`}
            />
            Inspector
          </button>
          <button
            type="button"
            onClick={() => onPageChange('raw')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${activePage === 'raw'
                ? 'bg-[#232323] text-[#ededed] shadow-xs ring-1 ring-[#363636]'
                : 'text-[#a1a1a1] hover:text-[#ededed]'
              }`}
          >
            <Table2
              className={`h-3.5 w-3.5 ${activePage === 'raw' ? 'text-[#3ecf8e]' : ''
                }`}
            />
            Raw Data
          </button>
        </nav>
      </div>
    </header>
  )
}

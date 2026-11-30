import type { GpuMemory } from './api'
import { bytes } from './format'

/** A share of a whole, as a bar and in words. */
export function Meter({ label, used, total }: { label: string; used: number | null; total: number | null }) {
  const share = used != null && total ? Math.min(1, used / total) : 0
  return (
    <div className="studio-meter">
      <div className="studio-meter-head">
        <span>{label}</span>
        <span className="desk-text-muted">{bytes(used)} of {bytes(total)}</span>
      </div>
      <div className="studio-meter-track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={total ?? 0} aria-valuenow={used ?? 0}>
        <div className="studio-meter-fill" style={{ width: `${share * 100}%` }} data-high={share > 0.85 || undefined} />
      </div>
    </div>
  )
}

export function gpuMeters(gpu: readonly GpuMemory[]) {
  return gpu.flatMap(g => [
    ...(g.vramTotal ? [<Meter key={`${g.card}-vram`} label={`GPU memory (VRAM, ${g.card}, all processes)`} used={g.vramUsed} total={g.vramTotal} />] : []),
    ...(g.gttTotal ? [<Meter key={`${g.card}-gtt`} label={`GPU-mapped system memory (GTT, all processes)`} used={g.gttUsed} total={g.gttTotal} />] : []),
  ])
}

import { DIMENSIONS } from '../lib/types'
import type { Dim, DimScores } from '../lib/types'
import { diffColor, formatDiff } from '../lib/scoring'

const R = 140
// 四周預留標籤空間：左右 119、上下 60 單位，最長的「100 (+80)」也放得下
const W = 480
const H = 400
const CX = W / 2
const CY = H / 2
const FONT = '"PingFang TC", "Microsoft JhengHei", "Noto Sans TC", sans-serif'

const point = (i: number, value: number): [number, number] => {
  const a = -Math.PI / 2 + (i * Math.PI) / 3
  const r = (R * value) / 100
  return [CX + r * Math.cos(a), CY + r * Math.sin(a)]
}
const polygon = (f: (i: number) => number) =>
  DIMENSIONS.map((_, i) => point(i, f(i)).map((n) => n.toFixed(2)).join(',')).join(' ')

interface Props {
  scores: DimScores
  average: DimScores
  name: string
  /** 沒有觸球紀錄的項目：不顯示分數與差距 */
  noTouch?: Dim[]
  /** 沒有紀錄、分數只是起始分的項目：不和全隊平均比較 */
  blank?: Dim[]
  /** 資料少的項目，名稱後加 * */
  few?: Dim[]
  /** 精簡版：放大字級、不顯示差距與刻度文字 */
  compact?: boolean
}

export default function RadarChart({ scores, average, name, compact, noTouch = [], blank = [], few = [] }: Props) {
  const summary = DIMENSIONS.map((d) => `${d.label} ${noTouch.includes(d.key) ? '無紀錄' : scores[d.key]}（平均 ${average[d.key]}${few.includes(d.key) ? '，資料少' : ''}）`).join('、')
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      height="100%"
      role="img"
      aria-label={`${name}六維能力：${summary}`}
      style={{ display: 'block', overflow: 'visible', fontFamily: FONT }}
    >
      {[100, 80, 60, 40, 20].map((t) => (
        <polygon
          key={t}
          points={polygon(() => t)}
          fill={t === 100 ? '#F8FAFC' : 'none'}
          stroke={t === 100 ? '#94A3B8' : '#E2E8F0'}
          strokeWidth={1}
        />
      ))}
      {DIMENSIONS.map((d, i) => {
        const [x, y] = point(i, 100)
        return <line key={d.key} x1={CX} y1={CY} x2={x} y2={y} stroke="#E2E8F0" strokeWidth={1} />
      })}
      <polygon
        points={polygon((i) => scores[DIMENSIONS[i].key])}
        fill="#2563EB"
        fillOpacity={0.2}
        stroke="#2563EB"
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
      <polygon
        points={polygon((i) => average[DIMENSIONS[i].key])}
        fill="none"
        stroke="#64748B"
        strokeWidth={2}
        strokeDasharray="6 4"
        strokeLinejoin="round"
      />
      {!compact &&
        [20, 40, 60, 80, 100].map((t) => (
          <text key={t} x={CX + 5} y={CY - (R * t) / 100 + 12} fontSize={10} fill="#475569" stroke="#fff" strokeWidth={3} paintOrder="stroke">
            {t}
          </text>
        ))}
      {DIMENSIONS.map((d, i) => {
        const [px, py] = point(i, scores[d.key])
        const [vx, vy] = point(i, 100)
        const side = i === 0 || i === 3 ? 0 : i < 3 ? 1 : -1
        const x = vx + side * 14
        // 兩行標籤的第一行基線
        const y = i === 0 ? vy - 34 : i === 3 ? vy + 26 : vy - 4
        const empty = noTouch.includes(d.key)
        const diff = scores[d.key] - average[d.key]
        return (
          <g key={d.key}>
            <circle cx={px} cy={py} r={4.5} fill={empty ? '#94A3B8' : '#2563EB'} stroke="#fff" strokeWidth={2}>
              <title>{`${d.label}：個人 ${empty ? '無紀錄' : scores[d.key]}，全隊平均 ${average[d.key]}`}</title>
            </circle>
            <text textAnchor={side === 0 ? 'middle' : side > 0 ? 'start' : 'end'} fill="#0F172A">
              <tspan x={x} y={y} fontSize={compact ? 19 : 15} fontWeight={600} fill="#475569">
                {d.label}
                {few.includes(d.key) && '*'}
              </tspan>
              <tspan x={x} y={y + 23} fontSize={empty ? 16 : compact ? 23 : 20} fontWeight={empty ? 600 : 700} fill={empty ? '#64748B' : undefined}>
                {empty ? '無紀錄' : scores[d.key]}
              </tspan>
              {!compact && !empty && !blank.includes(d.key) && (
                <tspan dx={4} fontSize={14} fontWeight={600} fill={diffColor(diff)}>
                  ({formatDiff(diff)})
                </tspan>
              )}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function RadarLegend({ name, few }: { name: string; few?: boolean }) {
  return (
    <div className="flex items-center justify-center gap-6 text-[13px] whitespace-nowrap text-slate-600">
      <span className="flex items-center gap-2">
        <svg width="28" height="10" aria-hidden="true">
          <line x1="0" y1="5" x2="28" y2="5" stroke="#64748B" strokeWidth="2" strokeDasharray="6 4" />
        </svg>
        全隊平均
      </span>
      <span className="flex items-center gap-2">
        <svg width="28" height="12" aria-hidden="true">
          <rect width="28" height="12" fill="#2563EB" fillOpacity="0.2" />
          <line x1="0" y1="6" x2="28" y2="6" stroke="#2563EB" strokeWidth="2.5" />
        </svg>
        {name}
      </span>
      {few && <span>* 資料少，僅供參考</span>}
    </div>
  )
}

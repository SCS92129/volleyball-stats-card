import { DIMENSIONS, POSITIONS } from '../lib/types'
import { FEW_NOTE, formatDiff } from '../lib/scoring'
import type { Rated } from '../lib/scoring'
import { CLOSE, ENOUGH_GAMES, RECENT_GAMES, enoughData } from '../lib/season'
import type { View } from '../lib/season'

export default function StarterTab({ view }: { view: View }) {
  const { rated } = view.rating
  const groups = POSITIONS.map((position) => ({
    position,
    // 資料足夠的排前面，再依綜合評分
    rows: rated
      .filter((r) => r.player.position === position)
      .sort((a, b) => Number(enoughData(b)) - Number(enoughData(a)) || b.overall - a.overall),
  })).filter((g) => g.rows.length)

  return (
    <div className="space-y-5">
      <section className="panel p-4 sm:p-5">
        <h2 className="text-lg font-bold">先發參考</h2>
        <p className="mt-1 text-sm text-slate-600">
          用所有比賽的數據，只比較同位置的球員（以最近一場填的位置為準）。括號內是和同位置第一位的差距，相差 {CLOSE}{' '}
          分以內可視為差不多。* 代表{FEW_NOTE}，僅供參考。
        </p>
        <p className="mt-1 text-sm text-slate-600">
          這裡不使用、也不顯示「當天狀態」。隊友默契、輪轉搭配、抗壓性與對手強弱不在數據內，請由教練綜合判斷。
        </p>
      </section>
      {groups.map(({ position, rows }) => (
        <PositionPanel key={position} position={position} rows={rows} />
      ))}
    </div>
  )
}

function PositionPanel({ position, rows }: { position: string; rows: Rated[] }) {
  const [top] = rows
  const comparable = rows.length > 1 && enoughData(top)
  // 權重為 0 的項目和這個位置無關，不列出
  const dims = DIMENSIONS.filter((d) => !top.weightless.includes(d.key))
  const note = (r: Rated) => {
    if (!enoughData(r)) return `資料不足（不到 ${ENOUGH_GAMES} 場）`
    if (r === top) return comparable && enoughData(rows[1]) ? '目前第一' : ''
    return top.overall - r.overall <= CLOSE ? '和第一位差不多' : ''
  }
  return (
    <section className="panel overflow-hidden">
      <h3 className="px-4 py-3 font-bold sm:px-5">
        {position}（{rows.length} 位）
      </h3>
      <div className="overflow-x-auto border-t border-slate-200">
        <table className="w-full text-center text-sm whitespace-nowrap tabular-nums">
          <thead className="bg-slate-50 text-slate-700">
            <tr>
              <th className="px-4 py-2.5 text-left sm:px-5">球員</th>
              <th className="px-3 font-medium">出賽</th>
              <th className="px-3">綜合評分</th>
              <th className="px-3 font-medium">最近 {RECENT_GAMES} 場</th>
              {dims.map((d) => (
                <th key={d.key} className="px-3 font-medium">
                  {d.label}
                </th>
              ))}
              <th className="px-3 font-medium">備註</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const compare = r !== top && enoughData(r) && enoughData(top)
              const change = r.recent && r.recent.overall - r.overall
              return (
                <tr key={r.player.id} className={`border-t border-slate-200 ${enoughData(r) ? '' : 'text-slate-500'}`}>
                  <td className="px-4 py-2.5 text-left font-medium sm:px-5">
                    #{r.player.number || '－'} {r.player.name || '未命名'}
                  </td>
                  <td className="px-3">
                    {r.history?.length} 場 {r.sets} 局
                  </td>
                  <td className="px-3 font-bold">
                    {r.overall}
                    {compare && <Diff value={r.overall - top.overall} />}
                  </td>
                  <td className="px-3">
                    {r.recent ? r.recent.overall : '－'}
                    {change !== undefined && Math.abs(change) >= CLOSE && (
                      <span className={change > 0 ? 'text-green-700' : 'text-red-700'}>
                        {change > 0 ? ' ▲ 進步' : ' ▼ 下滑'}
                      </span>
                    )}
                  </td>
                  {dims.map(({ key }) => (
                    <td key={key} className="px-3">
                      {r.excluded.includes(key) ? (
                        '－'
                      ) : (
                        <>
                          {r.scores[key]}
                          {r.few.includes(key) && <span className="text-amber-700">*</span>}
                          {compare && !top.excluded.includes(key) && <Diff value={r.scores[key] - top.scores[key]} />}
                        </>
                      )}
                    </td>
                  ))}
                  <td className="px-3 text-slate-600">{note(r)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const Diff = ({ value }: { value: number }) => (
  <span className="ml-1 text-xs font-normal text-slate-500">({formatDiff(value)})</span>
)

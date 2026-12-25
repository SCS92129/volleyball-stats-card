import { useState } from 'react'
import { ENOUGH_TOUCHES, ERRORS, boxScore, isFew, percent, rankBy } from '../lib/boxscore'
import type { Line, Rate } from '../lib/boxscore'
import { ENOUGH_GAMES } from '../lib/season'
import type { View } from '../lib/season'

interface Column {
  key: string
  label: string
  value: (l: Line) => number | Rate | null
  /** 在比率後面列出次數；效率的分子是淨得分，列出來反而難懂 */
  counts?: boolean
  /** 越低越好，由低到高排名 */
  lowFirst?: boolean
}
const COLUMNS: Column[] = [
  { key: 'points', label: '總得分', value: (l) => l.points },
  { key: 'perSet', label: '每局得分', value: (l) => l.points / l.sets },
  { key: 'attack', label: '攻擊得分', value: (l) => l.attack },
  { key: 'block', label: '攔網得分', value: (l) => l.block },
  { key: 'serve', label: '發球得分', value: (l) => l.serve },
  { key: 'attackRate', label: '攻擊成功率', value: (l) => l.attackRate, counts: true },
  { key: 'efficiency', label: '攻擊效率', value: (l) => l.attackEfficiency },
  { key: 'receive', label: '接發到位率', value: (l) => l.receiveRate, counts: true },
  { key: 'serveError', label: '發球失誤率', value: (l) => l.serveErrorRate, counts: true, lowFirst: true },
  { key: 'errors', label: '失誤', value: (l) => l.errorTotal },
]
const counts = (r: Rate | null) => (r ? `（${r.hit}/${r.of}）` : '')
const Star = () => <span className="text-amber-700">*</span>

function Cell({ column: { key, value, counts: show }, line }: { column: Column; line: Line }) {
  const v = value(line)
  if (typeof v === 'number') return key === 'perSet' ? v.toFixed(1) : v
  return (
    <>
      {percent(v)}
      {isFew(v) && <Star />}
      {show && <span className="text-xs font-normal text-slate-500">{counts(v)}</span>}
    </>
  )
}

export default function StatsTab({ view }: { view: View }) {
  const { players, team } = boxScore(view.games, view.identity, view.includes)
  const all = view.scope === 'all'
  const share = (n: number, total: number) => percent(total ? { hit: n, of: total } : null)
  return (
    <div className="space-y-5">
      <section className="panel p-4 sm:p-5">
        <h2 className="text-lg font-bold">團隊數據</h2>
        <p className="text-sm text-slate-600">
          {view.label} ｜ {view.basis}
          {all && '，次數為各場合計'}
        </p>
        {all && team.games < ENOUGH_GAMES && (
          <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            目前只有 {team.games} 場，場次少，先看大方向；滿 {ENOUGH_GAMES} 場再看趨勢較可靠。
          </p>
        )}
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
          <Figure label="總得分" value={String(team.points)} note={`每局 ${(team.points / team.sets).toFixed(1)} 分`} />
          <Figure label="失誤" value={String(team.errorTotal)} note={`每局 ${(team.errorTotal / team.sets).toFixed(1)} 次`} />
          <Figure label="攻擊成功率" rate={team.attackRate} note={`得分 ÷ 攻擊次數${counts(team.attackRate)}`} />
          <Figure label="攻擊效率" rate={team.attackEfficiency} note="（得分 － 失分）÷ 攻擊次數" />
          <Figure label="接發到位率" rate={team.receiveRate} note={`到位 ÷ 接發次數${counts(team.receiveRate)}`} />
        </dl>
        <p className="mt-4 text-sm text-slate-600">
          總得分是自己打下的分數，不含對手失誤送的分，所以會比記分板少。「－」代表沒有記攻擊次數或到位
          {all && '；比率只計有記錄的場次'}。* 代表不到 {ENOUGH_TOUCHES} 次，僅供參考。
        </p>
      </section>

      <div className="grid gap-5 md:grid-cols-2">
        <Breakdown
          title="得分來源"
          unit="得分"
          rows={[
            ['攻擊', team.attack],
            ['攔網', team.block],
            ['發球', team.serve],
          ]}
          total={team.points}
          share={share}
        />
        <Breakdown
          title="失誤來源"
          unit="失誤"
          rows={ERRORS.map((e) => [e.label, team.errors[e.key]])}
          total={team.errorTotal}
          share={share}
        />
      </div>

      <Leaders players={players} all={all} />
    </div>
  )
}

const Figure = ({ label, value, rate, note }: { label: string; value?: string; rate?: Rate | null; note: string }) => (
  <div>
    <dt className="text-sm text-slate-600">{label}</dt>
    <dd className="text-3xl font-bold tabular-nums">
      {value ?? percent(rate ?? null)}
      {rate && isFew(rate) && <Star />}
    </dd>
    <dd className="text-xs text-slate-500">{note}</dd>
  </div>
)

interface BreakdownProps {
  title: string
  unit: string
  rows: [string, number][]
  total: number
  share: (n: number, total: number) => string
}
function Breakdown({ title, unit, rows, total, share }: BreakdownProps) {
  return (
    <section className="panel overflow-hidden">
      <h3 className="px-4 py-3 font-bold sm:px-5">{title}</h3>
      <table className="w-full border-t border-slate-200 text-right text-sm tabular-nums">
        <thead className="bg-slate-50 text-slate-700">
          <tr>
            <th className="px-4 py-2 text-left font-medium sm:px-5">項目</th>
            <th className="px-3 font-medium">{unit}</th>
            <th className="px-4 font-medium sm:px-5">占比</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, n]) => (
            <tr key={label} className="border-t border-slate-200">
              <td className="px-4 py-2 text-left sm:px-5">{label}</td>
              <td className="px-3 font-bold">{n}</td>
              <td className="px-4 sm:px-5">{share(n, total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Leaders({ players, all }: { players: Line[]; all: boolean }) {
  const [sortKey, setSortKey] = useState('points')
  const sort = COLUMNS.find((c) => c.key === sortKey)!
  const rows = rankBy(players, sort.value, sort.lowFirst)
  return (
    <section className="panel overflow-hidden">
      <div className="px-4 py-3 sm:px-5">
        <h3 className="font-bold">球員得分排名</h3>
        <p className="text-sm text-slate-600">
          點選欄位名稱，依該項由高到低排名；發球失誤率越低越好，由低到高。括號內是次數，* 代表不到 {ENOUGH_TOUCHES} 次、僅供參考，排在次數足夠的球員後面。
        </p>
      </div>
      <div className="overflow-x-auto border-t border-slate-200">
        <table className="w-full text-center text-sm whitespace-nowrap tabular-nums">
          <thead className="bg-slate-50 text-slate-700">
            <tr>
              <th className="px-3 py-2.5">名次</th>
              <th className="px-3 text-left">球員</th>
              <th className="px-3 font-medium">上場</th>
              {COLUMNS.map((c) => (
                <th key={c.key} aria-sort={c !== sort ? undefined : c.lowFirst ? 'ascending' : 'descending'} className="px-1">
                  <button
                    className={`rounded px-2 py-1 ${c === sort ? 'font-bold text-blue-700' : 'font-medium'}`}
                    onClick={() => setSortKey(c.key)}
                  >
                    {c.label}
                    {c === sort && (c.lowFirst ? ' ▲' : ' ▼')}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ line: l, rank }) => (
              <tr key={l.key} className="border-t border-slate-200">
                <td className="px-3 py-2.5 font-bold">{rank ?? '－'}</td>
                <td className="px-3 text-left font-medium">
                  #{l.number || '－'} {l.name || '未命名'}
                </td>
                <td className="px-3 text-slate-600">
                  {all && `${l.games} 場 `}
                  {l.sets} 局
                </td>
                {COLUMNS.map((c) => (
                  <td key={c.key} className={`px-3 ${c === sort ? 'bg-blue-50 font-bold' : ''}`}>
                    <Cell column={c} line={l} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

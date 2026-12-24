import { useState } from 'react'
import { DIMENSIONS, STAT_FIELDS } from '../lib/types'
import type { Player } from '../lib/types'
import { conditionText } from '../lib/condition'
import { FEW_NOTE } from '../lib/scoring'
import type { Rated, TeamRating } from '../lib/scoring'
import { MAX_STARTERS } from '../lib/storage'
import type { View } from '../lib/season'
import { download, renderPng, safeName } from '../lib/export'
import RadarChart, { RadarLegend } from './RadarChart'

function MiniCard({ rated, team }: { rated: Rated; team: TeamRating }) {
  const { player, scores, overall } = rated
  return (
    <div className="flex h-full flex-col rounded-xl border border-[#E2E8F0] bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="shrink-0 rounded-lg bg-[#0F172A] px-2.5 py-1 text-lg font-bold text-white">
            #{player.number || '－'}
          </span>
          <div className="min-w-0">
            <p className="truncate leading-tight font-bold">{player.name || '未命名'}</p>
            <p className="text-sm text-[#475569]">{player.position}</p>
          </div>
        </div>
        <div className="shrink-0 rounded-lg border border-[#3B82F6] bg-[#1E3A8A] px-3 py-1 text-center whitespace-nowrap text-white">
          <span className="mr-1.5 text-xs text-[#DBEAFE]">綜合</span>
          <span className="text-2xl leading-none font-bold">{overall}</span>
        </div>
      </div>
      <div className="mt-2 min-h-0 flex-1">
        <RadarChart compact scores={scores} average={team.average} name={player.name} noTouch={rated.noTouch} few={rated.few} />
      </div>
    </div>
  )
}

const POSTER_W = 1500
const POSTER_H = 1080

function TeamPoster({ starters, team, view }: { starters: Rated[]; team: TeamRating; view: View }) {
  return (
    <div
      className="flex flex-col overflow-hidden bg-[#F1F5F9] text-[#0F172A]"
      style={{ width: POSTER_W, height: POSTER_H }}
    >
      <header className="flex h-[100px] shrink-0 items-center justify-between border-b-4 border-[#2563EB] bg-[#0F172A] px-8">
        <div className="min-w-0 flex-1 pr-6">
          <h2 className="truncate text-[30px] leading-tight font-bold text-white">
            {view.team || '球隊'}｜先發球員六維能力總覽
          </h2>
          <p className="mt-1 truncate text-[17px] text-[#CBD5E1]">
            {view.label} ｜ 統計基準（{view.basis}）
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3 rounded-xl border-2 border-[#3B82F6] bg-[#1E3A8A] px-5 py-1.5 whitespace-nowrap text-white">
          <span className="text-[16px] text-[#DBEAFE]">全隊平均</span>
          <span className="text-[44px] leading-none font-bold">{team.overall}</span>
        </div>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-3 grid-rows-2 gap-4 px-6 pt-5">
        {starters.map((r) => (
          <div key={r.player.id} className="min-h-0">
            <MiniCard rated={r} team={team} />
          </div>
        ))}
      </div>
      <footer className="flex h-[48px] shrink-0 items-center justify-center">
        <RadarLegend name="球員個人" few={starters.some((r) => r.few.length > 0)} />
      </footer>
    </div>
  )
}

interface Column {
  key: string
  label: string
  value: (r: Rated) => number
  /** 沒有紀錄時顯示「－」並排在最後 */
  empty?: (r: Rated) => boolean
  few?: (r: Rated) => boolean
}
const SCORE_COLUMNS: Column[] = [
  { key: 'overall', label: '綜合評分', value: (r) => r.overall },
  ...DIMENSIONS.map((d) => ({ key: d.key, label: d.label, value: (r: Rated) => (r.noTouch.includes(d.key) ? -1 : r.scores[d.key]), empty: (r: Rated) => r.noTouch.includes(d.key), few: (r: Rated) => r.few.includes(d.key) })),
  { key: 'foul', label: '犯規失分', value: (r) => r.player.stats.foul },
]
const NORMAL_COLUMN: Column = {
  key: 'normal',
  label: '狀態正常時',
  value: (r) => (r.normal === null ? -1 : (r.normal ?? r).overall),
  empty: (r) => r.normal === null,
}
const RAW_COLUMNS: Column[] = STAT_FIELDS.map((f) => ({
  key: f.key,
  label: f.label,
  value: (r) => r.player.stats[f.key],
}))

function Ranking({ team, season }: { team: TeamRating; season: boolean }) {
  const [raw, setRaw] = useState(false)
  const [sortKey, setSortKey] = useState('overall')
  const hasNormal = !raw && team.rated.some((r) => r.normal !== undefined)
  const columns = raw
    ? RAW_COLUMNS
    : hasNormal
      ? [SCORE_COLUMNS[0], NORMAL_COLUMN, ...SCORE_COLUMNS.slice(1)]
      : SCORE_COLUMNS
  const sort = columns.find((c) => c.key === sortKey) ?? columns[0]
  const rows = [...team.rated].sort((a, b) => sort.value(b) - sort.value(a))
  // 同分同名次
  const rank = (r: Rated) => 1 + rows.filter((x) => sort.value(x) > sort.value(r)).length

  return (
    <section className="panel">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div>
          <h2 className="text-lg font-bold">全隊數據排名</h2>
          <p className="text-sm text-slate-600">
            點選欄位名稱，依該項由高到低排名。
            {!raw && rows.some((r) => r.few.length > 0) && `* 代表${FEW_NOTE}，僅供參考。`}
            {season && (raw ? '次數為各場合計。' : '能力分數以每局平均計算，犯規為合計。')}
            {hasNormal && '「狀態正常時」只計當天狀態正常的場次，場次少時僅供參考。'}
          </p>
        </div>
        <div className="flex rounded-lg border border-slate-300 p-0.5" role="group" aria-label="數據類型">
          {['能力分數', '原始次數'].map((label, i) => (
            <button
              key={label}
              aria-pressed={raw === Boolean(i)}
              className={`rounded-md px-3 py-1.5 text-sm ${raw === Boolean(i) ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              onClick={() => {
                setRaw(Boolean(i))
                setSortKey(i ? RAW_COLUMNS[0].key : 'overall')
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto border-t border-slate-200">
        <table className="w-full text-sm whitespace-nowrap">
          <thead className="bg-slate-50 text-slate-700">
            <tr>
              <th className="px-3 py-2.5">名次</th>
              <th className="px-3 text-left">球員</th>
              <th className="px-3">位置</th>
              {season && <th className="px-3">出賽</th>}
              {columns.map((c) => (
                <th key={c.key} aria-sort={c === sort ? 'descending' : undefined} className="px-1">
                  <button
                    className={`rounded px-2 py-1 ${c === sort ? 'font-bold text-blue-700' : 'font-medium'}`}
                    onClick={() => setSortKey(c.key)}
                  >
                    {c.label}
                    {c === sort && ' ▼'}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.player.id} className="border-t border-slate-200 text-center tabular-nums">
                <td className="px-3 py-2.5 font-bold">{rank(r)}</td>
                <td className="px-3 text-left font-medium">
                  #{r.player.number || '－'} {r.player.name || '未命名'}
                  {r.player.condition && (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">
                      {conditionText(r.player.condition)}
                    </span>
                  )}
                </td>
                <td className="px-3 text-slate-600">{r.player.position}</td>
                {season && <td className="px-3 text-slate-600">{r.history?.length} 場</td>}
                {columns.map((c) => (
                  <td key={c.key} className={`px-3 ${c === sort ? 'bg-blue-50 font-bold' : ''}`}>
                    {c.empty?.(r) ? '－' : c.value(r)}
                    {c.few?.(r) && <span className="text-amber-700">*</span>}
                  </td>
                ))}
              </tr>
            ))}
            {!raw && (
              <tr className="border-t-2 border-slate-300 bg-slate-50 text-center text-slate-700 tabular-nums">
                <td colSpan={season ? 4 : 3} className="px-3 py-2.5 text-left font-medium">
                  全隊平均
                </td>
                <td className="px-3">{team.overall}</td>
                {hasNormal && <td>－</td>}
                {DIMENSIONS.map((d) => (
                  <td key={d.key}>{team.average[d.key]}</td>
                ))}
                <td>{(rows.reduce((n, r) => n + r.player.stats.foul, 0) / rows.length).toFixed(1)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

interface Props {
  view: View
  onToggleStarter: (p: Player) => void
}

export default function TeamTab({ view, onToggleStarter }: Props) {
  const team = view.rating
  const [status, setStatus] = useState<'idle' | 'busy' | 'error'>('idle')
  const starters = team.rated.filter((r) => r.player.starter).slice(0, MAX_STARTERS)
  const full = starters.length >= MAX_STARTERS

  const exportPng = async () => {
    setStatus('busy')
    try {
      const blob = await renderPng(
        <TeamPoster starters={starters} team={team} view={view} />,
        POSTER_W,
        POSTER_H,
      )
      download(blob, safeName(`${view.team || '球隊'}_${view.fileLabel}_全隊六宮格`) + '.png')
      setStatus('idle')
    } catch (e) {
      console.error(e)
      setStatus('error')
    }
  }

  return (
    <div className="space-y-5">
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">先發球員六宮格</h2>
          <button className="btn btn-primary" disabled={status === 'busy' || !starters.length} onClick={exportPng}>
            {status === 'busy' ? '產生圖片中…' : '匯出全隊六宮格 PNG'}
          </button>
        </div>
        {status === 'error' && <p className="mb-3 text-sm text-red-700">圖片產生失敗，請再試一次。</p>}
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-600">
            先發名單 {starters.length}／{MAX_STARTERS}
          </span>
          {team.rated.map(({ player: p }) => (
            <button
              key={p.id}
              aria-pressed={p.starter}
              disabled={!p.starter && full}
              title={!p.starter && full ? '先取消一位先發球員，才能換上這位' : undefined}
              className={`rounded-full border px-3 py-1.5 disabled:opacity-50 ${
                p.starter ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-700'
              }`}
              onClick={() => onToggleStarter(p)}
            >
              #{p.number || '－'} {p.name || '未命名'}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {starters.map((r) => (
            <MiniCard key={r.player.id} rated={r} team={team} />
          ))}
        </div>
        <div className="mt-3">
          <RadarLegend name="球員個人" few={starters.some((r) => r.few.length > 0)} />
        </div>
      </section>
      <Ranking team={team} season={view.scope === 'all'} />
    </div>
  )
}

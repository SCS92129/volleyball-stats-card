import { useState } from 'react'
import JSZip from 'jszip'
import type { Store } from '../lib/types'
import { careerCsv } from '../lib/career'
import { cardFilename, download, renderPng, safeName } from '../lib/export'
import { canMerge, label, rosterList } from '../lib/roster'
import type { RosterEntry } from '../lib/roster'
import { hasRecord } from '../lib/scoring'
import { SEASON_ID, buildView, newestFirst } from '../lib/season'
import { semesterOf } from '../lib/semester'
import PlayerCard, { CARD_H, CARD_W } from './PlayerCard'

interface Props {
  store: Store
  setStore: (f: (s: Store) => Store) => void
}

export default function RosterSection({ store, setStore }: Props) {
  const list = rosterList(newestFirst(store.games), store.roster, hasRecord)
  const [merging, setMerging] = useState<string>()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const active = list.filter((r) => !r.graduated)
  const graduates = list.filter((r) => r.graduated)

  const setGraduated = (key: string, on: boolean) =>
    setStore((s) => {
      const rest = s.roster.graduated.filter((k) => k !== key)
      return { ...s, roster: { ...s.roster, graduated: on ? [...rest, key] : rest } }
    })
  const merge = (from: RosterEntry, to: RosterEntry) => {
    setMerging(undefined)
    if (!window.confirm(`確定把「${label(from)}」合併到「${label(to)}」？兩邊的比賽會算成同一個人，之後可以再分開。`)) return
    setStore((s) => {
      const notes = { ...s.season.notes }
      if (notes[from.key] && !notes[to.key]) notes[to.key] = notes[from.key]
      return {
        ...s,
        season: {
          notes,
          starters: s.season.starters && [...new Set(s.season.starters.map((k) => (k === from.key ? to.key : k)))],
        },
        roster: {
          graduated: s.roster.graduated.filter((k) => k !== from.key),
          merged: { ...s.roster.merged, [from.key]: to.key },
        },
      }
    })
  }
  const split = (key: string) =>
    setStore((s) => {
      const { [key]: _, ...merged } = s.roster.merged
      return { ...s, roster: { ...s.roster, merged } }
    })
  const career = async (r: RosterEntry) => {
    setBusy(r.key)
    setError('')
    try {
      const view = buildView(store, 'all', true)
      const rated = view.rating.rated.find((x) => x.player.id === SEASON_ID + r.key)!
      const zip = new JSZip()
      zip.file(
        cardFilename(rated.player, true),
        await renderPng(<PlayerCard rated={rated} team={view.rating} view={view} />, CARD_W, CARD_H),
      )
      zip.file('歷年各場數據.csv', careerCsv(rated, r.key, view.identity))
      download(await zip.generateAsync({ type: 'blob' }), safeName(`${r.number}_${r.name || '未命名'}_生涯紀錄`) + '.zip')
    } catch (e) {
      console.error(e)
      setError('生涯紀錄產生失敗，請再試一次。')
    } finally {
      setBusy('')
    }
  }

  const row = (r: RosterEntry) => {
    const last = r.games[0]?.match.date
    const targets = list.filter((x) => x.key !== r.key && canMerge(r, x))
    return (
      <li key={r.key} className="flex flex-wrap items-center gap-3 border-t border-slate-200 px-4 py-3 sm:px-5">
        <div className="min-w-0 flex-1 basis-56">
          <p className="font-bold break-words">
            {label(r)}
            {r.oldNumbers.length > 0 && (
              <span className="ml-1 font-normal text-slate-600">
                （曾用 {r.oldNumbers.map((n) => `#${n}`).join('、')}）
              </span>
            )}
          </p>
          <p className="text-sm text-slate-600">
            {r.position} ｜ 出賽 {r.games.length} 場{last && ` ｜ 最近：${semesterOf(last).label}`}
          </p>
          {r.aliases.map((a) => (
            <p key={a.key} className="text-sm text-slate-600">
              已合併 {a.label}
              <button className="ml-2 text-blue-700 underline" aria-label={`把 ${a.label} 分開`} onClick={() => split(a.key)}>
                分開
              </button>
            </p>
          ))}
          {!r.name && <p className="text-sm text-amber-800">沒有姓名，只能用背號認人。請到各場比賽補上姓名。</p>}
        </div>
        {merging === r.key ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              autoFocus
              aria-label={`把 ${label(r)} 合併到`}
              className="field w-auto"
              defaultValue=""
              onChange={(e) => merge(r, list.find((x) => x.key === e.target.value)!)}
            >
              <option value="" disabled>
                {targets.length ? '和哪位是同一人？' : '沒有可以合併的球員'}
              </option>
              {targets.map((t) => (
                <option key={t.key} value={t.key}>
                  {label(t)}
                </option>
              ))}
            </select>
            <button className="btn" onClick={() => setMerging(undefined)}>
              取消
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button className="btn" aria-label={`${label(r)} ${r.graduated ? '改回在校' : '標記畢業'}`} onClick={() => setGraduated(r.key, !r.graduated)}>
              {r.graduated ? '改回在校' : '標記畢業'}
            </button>
            <button className="btn" aria-label={`合併 ${label(r)}`} onClick={() => setMerging(r.key)}>
              合併
            </button>
            <button
              className="btn"
              aria-label={`下載 ${label(r)} 的生涯紀錄`}
              disabled={!r.games.length || !!busy}
              onClick={() => void career(r)}
            >
              {busy === r.key ? '產生中…' : '生涯紀錄'}
            </button>
          </div>
        )}
      </li>
    )
  }

  return (
    <section className="panel overflow-hidden">
      <div className="p-4 sm:p-5">
        <h2 className="text-lg font-bold">球員名單（在校 {active.length} 位）</h2>
        <p className="text-sm text-slate-600">
          以姓名認人，換背號後成績會自動接在一起。標記畢業後，「所有比賽」、先發參考與新比賽的名單不再列入，過去的單場比賽不受影響。
        </p>
        <p className="text-sm text-slate-600">
          同一人在不同場的姓名寫法不同時，用「合併」接起來；同一場都在名單上的兩個人不能合併。
        </p>
        {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
      </div>
      <ul>{active.map(row)}</ul>
      {graduates.length > 0 && (
        <details className="group border-t border-slate-200">
          <summary className="flex cursor-pointer items-baseline bg-slate-100 px-4 py-2.5 font-bold sm:px-5">
            畢業生（{graduates.length} 位）
            <span className="ml-auto text-sm font-normal text-slate-600">
              <span className="group-open:hidden">展開</span>
              <span className="hidden group-open:inline">收合</span>
            </span>
          </summary>
          <ul>{graduates.map(row)}</ul>
        </details>
      )}
    </section>
  )
}

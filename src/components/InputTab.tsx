import { useRef, useState } from 'react'
import { POSITIONS, STAT_FIELDS, emptyStats } from '../lib/types'
import type { AppState, Match, Player, PlayerData, Position } from '../lib/types'
import { decodeCsv, parseCsv, playerKey, templateCsv, toCsv } from '../lib/csv'
import type { CsvResult } from '../lib/csv'
import { attackShort, hasRecord, setsPlayed } from '../lib/scoring'
import { MAX_STARTERS, newPlayer } from '../lib/storage'
import { sampleState } from '../lib/sample'
import { repeatedNames } from '../lib/roster'
import { LEVELS, PARTS } from '../lib/condition'
import type { Level } from '../lib/condition'
import SheetSection from './SheetSection'
import type { SheetResult } from './SheetSection'
import { download, safeName } from '../lib/export'

interface Props {
  gameId: string
  state: AppState
  setState: (f: (s: AppState) => AppState) => void
  onNewGame: () => void
  onImportNew: (players: PlayerData[], sets: number) => void
}

const GROUPS = [...new Set(STAT_FIELDS.map((f) => f.group))].map((group) => ({
  group,
  span: STAT_FIELDS.filter((f) => f.group === group).length,
}))
const tint = (group: string) => (group === '舉球' ? 'bg-sky-50' : group === '犯規' ? 'bg-red-50' : '')
const firstOfGroup = (i: number) => i === 0 || STAT_FIELDS[i].group !== STAT_FIELDS[i - 1].group
const digits = (s: string) => s.normalize('NFKC').replace(/\D/g, '')

export default function InputTab({ gameId, state, setState, onNewGame, onImportNew }: Props) {
  const { match, players } = state
  const fileRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<{ name: string; result: CsvResult; sets: number } | null>(null)

  const setMatch = (patch: Partial<Match>) => setState((s) => ({ ...s, match: { ...s.match, ...patch } }))
  const patchPlayer = (id: string, f: (p: Player) => Player) =>
    setState((s) => ({ ...s, players: s.players.map((p) => (p.id === id ? f(p) : p)) }))

  const readFile = async (file: File) => {
    const result = parseCsv(decodeCsv(await file.arrayBuffer()))
    setPending({ name: file.name, result, sets: result.maxRows > 1 ? result.maxRows : match.sets })
  }

  const applyImport = (mode: 'replace' | 'add') => {
    if (!pending) return
    const { result, sets } = pending
    setState((s) => {
      if (mode === 'replace') {
        return {
          ...s,
          match: { ...s.match, sets },
          // CSV 不含當天狀態，沿用同一位球員原本填的
          players: result.players.map((p, i) => {
            const condition = s.players.find((x) => playerKey(x) === playerKey(p))?.condition
            return { ...newPlayer(p, i < MAX_STARTERS), ...(condition && { condition }) }
          }),
        }
      }
      const incoming = new Map(result.players.map((p) => [playerKey(p), p]))
      const players = s.players.map((p) => {
        const add = incoming.get(playerKey(p))
        // 合計局數會變多，先把「打滿」換成實際數字
        const own = hasRecord(p) ? setsPlayed(p, s.match.sets) : 0
        if (!add) return own ? { ...p, sets: own } : p
        incoming.delete(playerKey(p))
        const stats = { ...p.stats }
        for (const f of STAT_FIELDS) stats[f.key] += add.stats[f.key]
        return { ...p, stats, sets: own + (hasRecord(add) ? (add.sets ?? sets) : 0) || undefined }
      })
      let starters = players.filter((p) => p.starter).length
      for (const p of incoming.values())
        players.push(newPlayer({ ...p, sets: p.sets ?? sets }, starters++ < MAX_STARTERS))
      return { ...s, match: { ...s.match, sets: s.match.sets + sets }, players }
    })
    setPending(null)
  }

  const applySheet = ({ totals, sets }: SheetResult) =>
    setState((s) => {
      let merged = false
      const players = s.players.map((p) => {
        const t = totals.find((x) => x.id === p.id)
        if (!t) return p
        // A、B 表各自只取代自己的欄位；另一張已填的數據保留
        const rest = STAT_FIELDS.some((f) => !(f.key in t.stats) && p.stats[f.key] > 0)
        merged ||= rest
        const played = !rest ? t.playedSets : p.sets && Math.max(p.sets, t.playedSets ?? 0)
        return { ...p, stats: { ...p.stats, ...t.stats }, sets: played }
      })
      let starters = players.filter((p) => p.starter).length
      for (const { id, number, name, stats, playedSets } of totals) {
        if (!s.players.some((p) => p.id === id))
          players.push(
            newPlayer({ number, name, stats: { ...emptyStats(), ...stats }, sets: playedSets }, starters++ < MAX_STARTERS),
          )
      }
      return { ...s, match: { ...s.match, sets: merged ? Math.max(s.match.sets, sets) : sets }, players }
    })

  const seen = new Set<string>()
  const duplicated = new Set<string>()
  for (const p of players) {
    if (p.number && seen.has(p.number)) duplicated.add(p.number)
    seen.add(p.number)
  }

  const sameName = [...repeatedNames([{ players }])]
  const unnamed = players.filter((p) => !p.name.trim() && hasRecord(p))

  return (
    <div className="space-y-5">
      <section className="panel p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">賽事資訊</h2>
            <p className="text-sm text-slate-600">修改會自動保存在這場比賽，過去的比賽請到「比賽紀錄」查看。</p>
          </div>
          <button className="btn btn-primary" onClick={onNewGame}>
            開始新比賽
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <label className="text-sm text-slate-600">
            隊名
            <input className="field mt-1" value={match.team} onChange={(e) => setMatch({ team: e.target.value })} />
          </label>
          <label className="text-sm text-slate-600">
            對手名稱
            <input
              className="field mt-1"
              value={match.opponent}
              onChange={(e) => setMatch({ opponent: e.target.value })}
            />
          </label>
          <label className="text-sm text-slate-600">
            比賽日期
            <input
              type="date"
              className="field mt-1"
              value={match.date}
              onChange={(e) => setMatch({ date: e.target.value })}
            />
          </label>
          <label className="text-sm text-slate-600">
            統計局數
            <input
              type="number"
              min={1}
              className="field mt-1"
              value={match.sets}
              onChange={(e) => setMatch({ sets: Math.max(1, Math.floor(Number(e.target.value)) || 1) })}
            />
          </label>
        </div>
      </section>

      <SheetSection gameId={gameId} players={players} onApply={applySheet} />

      <section className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div>
            <h2 className="text-lg font-bold">球員數據</h2>
            <p className="text-sm text-slate-600">
              填入這場比賽全部局數的合計次數。整列都是 0 的球員視為未出賽，不列入評分。
            </p>
            <p className="mt-1 text-sm text-slate-600">
              「上場局數」空白代表打滿整場；沒有打滿的球員請填實際局數，分數會以每局平均計算。
            </p>
            <p className="mt-1 text-sm text-slate-600">
              「當天狀態」請由球員自願提供，不影響分數，也不會出現在下載的分析卡與 CSV；完整備份檔會包含，請勿傳到群組。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={() => download(templateCsv(), '記分表_標準範本.csv')}>
              下載 CSV 範本
            </button>
            <button
              className="btn"
              disabled={!players.length}
              onClick={() =>
                download(toCsv(players), safeName(`${match.team}_${match.date || '未填日期'}_球員數據`) + '.csv')
              }
            >
              匯出目前數據
            </button>
            <button className="btn btn-primary" onClick={() => fileRef.current?.click()}>
              匯入 CSV
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              aria-label="選擇 CSV 檔案"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void readFile(file)
              }}
            />
          </div>
        </div>

        {pending && (
          <div role="status" className="mx-4 mb-4 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm sm:mx-5">
            <p className="font-bold">{pending.name}</p>
            {pending.result.errors.length > 0 ? (
              <>
                <p className="mt-1 text-red-700">無法匯入，請修正後重新選擇檔案：</p>
                <ul className="mt-1 max-h-40 list-disc overflow-auto pl-5 text-red-700">
                  {pending.result.errors.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
                <button className="btn mt-3" onClick={() => setPending(null)}>
                  關閉
                </button>
              </>
            ) : (
              <>
                <p className="mt-1">
                  讀到 {pending.result.rowCount} 筆資料，相同背號＋姓名加總後共 {pending.result.players.length}{' '}
                  位球員。
                </p>
                {pending.result.warnings.length > 0 && (
                  <ul className="mt-1 list-disc pl-5 text-amber-800">
                    {pending.result.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label className="mr-2 flex items-center gap-2">
                    此檔案包含的局數
                    <input
                      type="number"
                      min={1}
                      className="field w-20"
                      value={pending.sets}
                      onChange={(e) =>
                        setPending({ ...pending, sets: Math.max(1, Math.floor(Number(e.target.value)) || 1) })
                      }
                    />
                  </label>
                  <button
                    className="btn btn-primary"
                    onClick={() => onImportNew(pending.result.players, pending.sets)}
                  >
                    存成新比賽
                  </button>
                  <button className="btn" onClick={() => applyImport('replace')}>
                    取代目前名單（共 {pending.sets} 局）
                  </button>
                  <button className="btn" onClick={() => applyImport('add')}>
                    累加到目前名單（共 {match.sets + pending.sets} 局）
                  </button>
                  <button className="btn" onClick={() => setPending(null)}>
                    取消
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        <div className="relative overflow-x-auto border-t border-slate-200">
          <table className="w-full border-collapse text-sm whitespace-nowrap">
            <thead className="bg-slate-50 text-slate-700">
              <tr>
                <th rowSpan={2} className="sticky left-0 z-10 bg-slate-50 px-2 py-2">
                  背號
                </th>
                <th rowSpan={2} className="px-2">姓名</th>
                <th rowSpan={2} className="px-2">位置</th>
                <th rowSpan={2} className="px-2">上場局數</th>
                <th rowSpan={2} className="px-2">當天狀態</th>
                {GROUPS.map((g) => (
                  <th
                    key={g.group}
                    colSpan={g.span}
                    className={`border-l border-slate-300 px-2 pt-2 ${tint(g.group)} ${
                      g.group === '舉球' ? 'text-blue-700' : g.group === '犯規' ? 'text-red-700' : ''
                    }`}
                  >
                    {g.group}
                  </th>
                ))}
                <th rowSpan={2} className="border-l border-slate-300 px-2">
                  <span className="sr-only">操作</span>
                </th>
              </tr>
              <tr>
                {STAT_FIELDS.map((f, i) => (
                  <th
                    key={f.key}
                    className={`px-1 pb-2 text-xs font-medium ${firstOfGroup(i) ? 'border-l border-slate-300' : ''} ${tint(f.group)}`}
                  >
                    {f.short}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.id} className="border-t border-slate-200">
                  <td className="sticky left-0 z-10 bg-white p-1">
                    <input
                      aria-label="背號"
                      inputMode="numeric"
                      className={`field w-14 text-center font-bold ${duplicated.has(p.number) ? 'border-red-500' : ''}`}
                      value={p.number}
                      onChange={(e) => {
                        const number = digits(e.target.value).slice(0, 3)
                        patchPlayer(p.id, (x) => ({ ...x, number }))
                      }}
                    />
                  </td>
                  <td className="p-1">
                    <input
                      aria-label={`#${p.number} 姓名`}
                      className="field w-28"
                      value={p.name}
                      onChange={(e) => patchPlayer(p.id, (x) => ({ ...x, name: e.target.value }))}
                    />
                  </td>
                  <td className="p-1">
                    <select
                      aria-label={`#${p.number} 位置`}
                      className="field w-20 px-2"
                      value={p.position}
                      onChange={(e) =>
                        patchPlayer(p.id, (x) => ({ ...x, position: e.target.value as Position }))
                      }
                    >
                      {POSITIONS.map((pos) => (
                        <option key={pos}>{pos}</option>
                      ))}
                    </select>
                  </td>
                  <td className="p-1 text-center">
                    <input
                      aria-label={`#${p.number} 上場局數`}
                      inputMode="numeric"
                      className="field w-14 px-1 text-center tabular-nums"
                      placeholder={String(match.sets)}
                      value={p.sets === undefined ? '' : Math.min(p.sets, match.sets)}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const n = Math.min(Number(digits(e.target.value).slice(0, 2)), match.sets)
                        patchPlayer(p.id, (x) => ({ ...x, sets: n || undefined }))
                      }}
                    />
                  </td>
                  <td className="p-1">
                    <ConditionCell player={p} onChange={(condition) => patchPlayer(p.id, (x) => ({ ...x, condition }))} />
                  </td>
                  {STAT_FIELDS.map((f, i) => (
                    <td
                      key={f.key}
                      className={`p-1 text-center ${firstOfGroup(i) ? 'border-l border-slate-300' : ''} ${tint(f.group)}`}
                    >
                      <input
                        aria-label={`#${p.number} ${f.label}`}
                        inputMode="numeric"
                        className="field w-12 px-1 text-center tabular-nums"
                        value={p.stats[f.key]}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => {
                          const n = Number(digits(e.target.value).slice(0, 4))
                          patchPlayer(p.id, (x) => ({ ...x, stats: { ...x.stats, [f.key]: n } }))
                        }}
                      />
                    </td>
                  ))}
                  <td className="border-l border-slate-300 p-1 text-center">
                    <button
                      className="rounded-md px-2 py-1.5 text-red-700 hover:bg-red-50"
                      aria-label={`刪除 #${p.number} ${p.name}`}
                      onClick={() => {
                        if (window.confirm(`確定刪除 #${p.number} ${p.name}？`))
                          setState((s) => ({ ...s, players: s.players.filter((x) => x.id !== p.id) }))
                      }}
                    >
                      刪除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!players.length && (
            <p className="p-8 text-center text-slate-600">目前沒有球員，請新增球員或匯入 CSV。</p>
          )}
        </div>

        {players.some((p) => p.stats.attackCount > 0) && players.some((p) => attackShort(p.stats)) && (
          <p className="px-5 pt-3 text-sm text-amber-800">
            攻擊次數比「得分＋失分」少，請核對是否漏記：
            {players.filter((p) => attackShort(p.stats)).map((p) => `#${p.number || '－'} ${p.name}`).join('、')}
          </p>
        )}
        {sameName.length > 0 && (
          <p className="px-5 pt-3 text-sm text-red-700">
            有兩位球員的姓名相同：{sameName.join('、')}。如果是不同人，請在姓名後加註，例如「王小美A」，換背號後才認得出來。
          </p>
        )}
        {unnamed.length > 0 && (
          <p className="px-5 pt-3 text-sm text-amber-800">
            還沒填姓名：{unnamed.map((p) => `#${p.number || '－'}`).join('、')}。沒有姓名只能用背號認人，換背號或學妹接用時會混在一起。
          </p>
        )}
        {duplicated.size > 0 && (
          <p className="px-5 pt-3 text-sm text-red-700">背號重複：{[...duplicated].map((n) => `#${n}`).join('、')}</p>
        )}
        <div className="flex flex-wrap gap-2 p-4 sm:p-5">
          <button
            className="btn"
            onClick={() =>
              setState((s) => ({
                ...s,
                players: [...s.players, newPlayer({}, s.players.filter((p) => p.starter).length < MAX_STARTERS)],
              }))
            }
          >
            新增球員
          </button>
          <button
            className="btn sm:ml-auto"
            onClick={() => {
              if (window.confirm('載入範例會取代目前這場比賽的賽事資訊與球員數據，確定嗎？'))
                setState((s) => ({ ...sampleState(), settings: s.settings }))
            }}
          >
            載入範例
          </button>
          <button
            className="btn btn-danger"
            disabled={!players.length}
            onClick={() => {
              if (window.confirm('確定清空目前這場比賽的所有球員數據？')) setState((s) => ({ ...s, players: [] }))
            }}
          >
            清空球員
          </button>
        </div>
      </section>
    </div>
  )
}

function ConditionCell({ player: p, onChange }: { player: Player; onChange: (c: Player['condition']) => void }) {
  const c = p.condition
  return (
    <>
      <select
        aria-label={`#${p.number} 當天狀態`}
        className={`field w-32 px-2 ${c ? 'border-amber-500 bg-amber-50' : ''}`}
        value={c?.level ?? ''}
        onChange={(e) => {
          const level = e.target.value as Level | ''
          onChange(level ? { level, parts: c?.parts ?? [] } : undefined)
        }}
      >
        <option value="">正常</option>
        {LEVELS.map((l) => (
          <option key={l.key} value={l.key}>
            {l.label}
          </option>
        ))}
      </select>
      {c && (
        <div role="group" aria-label={`#${p.number} 不適部位（可複選，可不填）`} className="mt-1 flex w-32 flex-wrap gap-1">
          {PARTS.map(({ key, label }) => {
            const on = c.parts.includes(key)
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                className={`rounded-md border px-2 py-1 text-xs ${
                  on ? 'border-amber-600 bg-amber-100 font-bold text-amber-900' : 'border-slate-300 bg-white text-slate-600'
                }`}
                onClick={() => onChange({ ...c, parts: on ? c.parts.filter((x) => x !== key) : [...c.parts, key] })}
              >
                {label}
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}

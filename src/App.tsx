import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AppState, Notes, Player, PlayerData, Store } from './lib/types'
import { KEY, MAX_STARTERS, loadStore, newGame, newPlayer, nextGame, saveStore, today } from './lib/storage'
import { hasRecord } from './lib/scoring'
import { identify, rosterList } from './lib/roster'
import { SEASON_ID, buildView, currentGame, gameLabel, nameConflicts, newestFirst } from './lib/season'
import type { Scope } from './lib/season'
import InputTab from './components/InputTab'
import TeamTab from './components/TeamTab'
import CardTab from './components/CardTab'
import BackupNotice from './components/BackupNotice'
import StatsTab from './components/StatsTab'
import StarterTab from './components/StarterTab'
import HistoryTab from './components/HistoryTab'
import SettingsTab from './components/SettingsTab'

const TABS = [
  { id: 'input', label: '數據輸入' },
  { id: 'team', label: '全隊總覽' },
  { id: 'stats', label: '團隊數據' },
  { id: 'card', label: '個人分析卡' },
  { id: 'starter', label: '先發參考' },
  { id: 'history', label: '比賽紀錄' },
  { id: 'settings', label: '評分設定' },
] as const
type TabId = (typeof TABS)[number]['id']

const tabFromHash = (): TabId => TABS.find((t) => `#${t.id}` === location.hash)?.id ?? 'input'

export default function App() {
  const [store, setStore] = useState(loadStore)
  const game = currentGame(store)
  const state: AppState = { match: game.match, players: game.players, settings: store.settings }
  // 各頁籤的修改只寫回目前這一場
  const setState = useCallback(
    (f: (s: AppState) => AppState) =>
      setStore((s) => {
        const current = s.games.find((g) => g.id === s.currentId) ?? s.games[0]
        const { match, players, settings } = f({ ...current, settings: s.settings })
        return {
          ...s,
          settings,
          games: s.games.map((g) => (g.id === current.id ? { ...g, match, players } : g)),
        }
      }),
    [],
  )
  const startGame = () => {
    setStore((s) => {
      const next = nextGame(
        s.games.find((g) => g.id === s.currentId) ?? s.games[0],
        rosterList(newestFirst(s.games), s.roster, hasRecord),
        identify(s.games, s.roster),
      )
      return { ...s, games: [...s.games, next], currentId: next.id }
    })
    location.hash = 'input'
  }
  const importAsNewGame = (players: PlayerData[], sets: number) =>
    setStore((s) => {
      const next = newGame({
        match: { ...game.match, opponent: '', date: today(), sets },
        players: players.map((p, i) => newPlayer(p, i < MAX_STARTERS)),
      })
      return { ...s, games: [...s.games, next], currentId: next.id }
    })
  const [tab, setTab] = useState(tabFromHash)
  const [saved, setSaved] = useState(true)
  const [scope, setScope] = useState<Scope>('game')
  const [withGraduates, setWithGraduates] = useState(false)
  // 先發參考固定使用所有比賽
  const viewScope = tab === 'starter' ? 'all' : scope
  const view = useMemo(() => buildView(store, viewScope, withGraduates && tab !== 'starter'), [store, viewScope, withGraduates, tab])
  const conflicts = viewScope === 'all' ? nameConflicts(view.rating.rated) : []

  const patchPlayer = (id: string, f: (p: Player) => Player) =>
    setState((s) => ({ ...s, players: s.players.map((p) => (p.id === id ? f(p) : p)) }))
  // 單場的評語與先發存在該場；所有比賽的另外存放，兩者互不影響
  const updateNotes = (p: Player, f: (n: Partial<Notes>) => Partial<Notes>) => {
    if (scope === 'game') return patchPlayer(p.id, (x) => ({ ...x, notes: f(x.notes) }))
    const key = p.id.slice(SEASON_ID.length)
    setStore((s) => ({
      ...s,
      season: { ...s.season, notes: { ...s.season.notes, [key]: f(s.season.notes[key] ?? {}) } },
    }))
  }
  const toggleStarter = (p: Player) => {
    if (scope === 'game') return patchPlayer(p.id, (x) => ({ ...x, starter: !x.starter }))
    const key = p.id.slice(SEASON_ID.length)
    const keys = view.rating.rated.filter((r) => r.player.starter).map((r) => r.player.id.slice(SEASON_ID.length))
    const starters = p.starter ? keys.filter((k) => k !== key) : [...keys, key]
    setStore((s) => ({ ...s, season: { ...s.season, starters } }))
  }

  useEffect(() => setSaved(saveStore(store)), [store])
  // 同時開兩個分頁時跟上另一頁的修改，避免用舊資料蓋掉新紀錄
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY && e.newValue) setStore(loadStore())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  useEffect(() => {
    const onHash = () => {
      setTab(tabFromHash())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const { match } = state
  const scoped = tab === 'team' || tab === 'stats' || tab === 'card' || tab === 'settings'
  const rating = scoped || tab === 'starter'
  return (
    <>
      <header className="sticky top-0 z-30 border-b-4 border-blue-600 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-x-8 px-4 pt-3 md:flex-row md:items-center md:pt-0">
          <div className="min-w-0 md:py-3">
            <h1 className="truncate font-bold sm:text-lg">{match.team || '球隊'}｜球員個人能力分析系統</h1>
            <p className="truncate text-xs text-slate-300">
              {rating ? `${view.label} ｜ ${view.basis}` : `${gameLabel(game)} ｜ ${match.sets} 局`}
            </p>
          </div>
          <nav aria-label="主要功能" className="-mx-2 flex md:mx-0 md:ml-auto md:self-stretch">
            {TABS.map((t) => (
              <a
                key={t.id}
                href={`#${t.id}`}
                aria-current={tab === t.id ? 'page' : undefined}
                className={`flex flex-1 items-center justify-center py-3 text-[11px] whitespace-nowrap sm:text-sm md:px-2 lg:px-4 ${
                  tab === t.id ? 'bg-blue-600 font-bold text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {t.label}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5 sm:py-6">
        {!saved && (
          <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            瀏覽器無法儲存資料（可能是無痕模式或空間已滿），請先到「比賽紀錄」下載完整備份。
          </p>
        )}
        <BackupNotice store={store} page={tab} />
        {scoped && (
          <ScopeBar
            store={store}
            scope={scope}
            setScope={setScope}
            setStore={setStore}
            withGraduates={withGraduates}
            setWithGraduates={setWithGraduates}
          />
        )}
        {rating && conflicts.length > 0 && (
          <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            同一背號有不同姓名，目前視為不同球員（{conflicts.join('；')}）。如果是同一人，請到「比賽紀錄」下方的球員名單合併。
          </p>
        )}
        {tab === 'input' ? (
          <InputTab
            key={game.id}
            gameId={game.id}
            state={state}
            setState={setState}
            onNewGame={startGame}
            onImportNew={importAsNewGame}
          />
        ) : tab === 'history' ? (
          <HistoryTab store={store} setStore={setStore} onNewGame={startGame} />
        ) : tab === 'settings' ? (
          <SettingsTab settings={state.settings} view={view} setState={setState} />
        ) : !view.rating.rated.length ? (
          <div className="panel p-10 text-center">
            <p className="mb-4 text-slate-600">{viewScope === 'all' ? '還沒有在校球員的比賽數據。' : '這場比賽還沒有數據。'}</p>
            <a className="btn btn-primary" href="#input">
              前往數據輸入
            </a>
          </div>
        ) : tab === 'starter' ? (
          <StarterTab view={view} />
        ) : tab === 'stats' ? (
          <StatsTab view={view} />
        ) : tab === 'team' ? (
          <TeamTab view={view} onToggleStarter={toggleStarter} />
        ) : (
          <CardTab view={view} onNotes={updateNotes} />
        )}
      </main>
    </>
  )
}

interface ScopeBarProps {
  store: Store
  scope: Scope
  setScope: (s: Scope) => void
  setStore: (f: (s: Store) => Store) => void
  withGraduates: boolean
  setWithGraduates: (v: boolean) => void
}

function ScopeBar({ store, scope, setScope, setStore, withGraduates, setWithGraduates }: ScopeBarProps) {
  return (
    <div className="panel mb-5 flex flex-wrap items-center gap-3 p-3">
      <div className="flex rounded-lg border border-slate-300 p-0.5" role="group" aria-label="評分範圍">
        {(['game', 'all'] as const).map((v) => (
          <button
            key={v}
            aria-pressed={scope === v}
            className={`rounded-md px-4 py-1.5 text-sm font-medium whitespace-nowrap ${
              scope === v ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
            onClick={() => setScope(v)}
          >
            {v === 'game' ? '單場比賽' : '所有比賽'}
          </button>
        ))}
      </div>
      {scope === 'game' ? (
        <select
          aria-label="選擇比賽"
          className="field w-auto max-w-full min-w-56 flex-1 sm:flex-none"
          value={currentGame(store).id}
          onChange={(e) => {
            const currentId = e.target.value
            setStore((s) => ({ ...s, currentId }))
          }}
        >
          {newestFirst(store.games).map((g) => (
            <option key={g.id} value={g.id}>
              {gameLabel(g)}
            </option>
          ))}
        </select>
      ) : (
        <>
          <p className="text-sm text-slate-600">每位球員的分數以全部上場局數的每局平均計算。</p>
          {store.roster.graduated.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-blue-600"
                checked={withGraduates}
                onChange={(e) => setWithGraduates(e.target.checked)}
              />
              包含畢業生
            </label>
          )}
        </>
      )}
    </div>
  )
}

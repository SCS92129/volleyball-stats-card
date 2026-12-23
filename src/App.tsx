import { useEffect, useMemo, useState } from 'react'
import { loadState, saveState } from './lib/storage'
import { rateTeam } from './lib/scoring'
import InputTab from './components/InputTab'
import TeamTab from './components/TeamTab'
import CardTab from './components/CardTab'
import SettingsTab from './components/SettingsTab'

const TABS = [
  { id: 'input', label: '數據輸入' },
  { id: 'team', label: '全隊總覽' },
  { id: 'card', label: '個人分析卡' },
  { id: 'settings', label: '評分設定' },
] as const
type TabId = (typeof TABS)[number]['id']

const tabFromHash = (): TabId => TABS.find((t) => `#${t.id}` === location.hash)?.id ?? 'input'

export default function App() {
  const [state, setState] = useState(loadState)
  const [tab, setTab] = useState(tabFromHash)
  const [saved, setSaved] = useState(true)
  const team = useMemo(() => rateTeam(state.players, state.settings), [state.players, state.settings])

  useEffect(() => setSaved(saveState(state)), [state])
  useEffect(() => {
    const onHash = () => {
      setTab(tabFromHash())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const { match, players } = state
  return (
    <>
      <header className="sticky top-0 z-30 border-b-4 border-blue-600 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-x-8 px-4 pt-3 md:flex-row md:items-center md:pt-0">
          <div className="min-w-0 md:py-3">
            <h1 className="truncate font-bold sm:text-lg">{match.team || '球隊'}｜球員個人能力分析系統</h1>
            <p className="truncate text-xs text-slate-300">
              {[match.opponent && `VS. ${match.opponent}`, match.date, `${match.sets} 局`].filter(Boolean).join(' ｜ ')}
            </p>
          </div>
          <nav aria-label="主要功能" className="-mx-2 flex md:mx-0 md:ml-auto md:self-stretch">
            {TABS.map((t) => (
              <a
                key={t.id}
                href={`#${t.id}`}
                aria-current={tab === t.id ? 'page' : undefined}
                className={`flex flex-1 items-center justify-center px-2 py-3 text-sm whitespace-nowrap md:px-4 ${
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
            瀏覽器無法儲存資料（可能是無痕模式或空間已滿），請先用「匯出目前數據」備份。
          </p>
        )}
        {tab === 'input' ? (
          <InputTab state={state} setState={setState} />
        ) : tab === 'settings' ? (
          <SettingsTab settings={state.settings} team={team} setState={setState} />
        ) : !players.length ? (
          <div className="panel p-10 text-center">
            <p className="mb-4 text-slate-600">還沒有球員數據。</p>
            <a className="btn btn-primary" href="#input">
              前往數據輸入
            </a>
          </div>
        ) : tab === 'team' ? (
          <TeamTab state={state} team={team} setState={setState} />
        ) : (
          <CardTab state={state} team={team} setState={setState} />
        )}
      </main>
    </>
  )
}

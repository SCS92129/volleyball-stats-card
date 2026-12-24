import { useEffect, useMemo, useRef, useState } from 'react'
import type { Store } from '../lib/types'
import { BACKUP_EVENT, pendingBackup } from '../lib/backup'
import { PARTIAL_BACKUP, downloadBackup } from '../lib/backupFile'

/** page 改變時才重新判斷，避免正在輸入時突然出現、把畫面往下推 */
export default function BackupNotice({ store, page }: { store: Store; page: string }) {
  const [version, setVersion] = useState(0)
  const [hidden, setHidden] = useState(false)
  const [message, setMessage] = useState('')
  const latest = useRef(store)
  latest.current = store
  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1)
    window.addEventListener(BACKUP_EVENT, refresh)
    return () => window.removeEventListener(BACKUP_EVENT, refresh)
  }, [])
  const pending = useMemo(() => pendingBackup(latest.current), [page, version])
  if (hidden || (!pending.games && !pending.season)) return null
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <p className="min-w-0 flex-1 basis-64">
        <span className="font-bold">
          {pending.games ? `有 ${pending.games} 場比賽的資料還沒備份。` : '球員名單的標記，或「所有比賽」的評語、先發還沒備份。'}
        </span>
        資料只存在這個瀏覽器，清除瀏覽資料就會不見。{message}
      </p>
      <div className="flex gap-2">
        <button
          className="btn btn-primary"
          onClick={async () => setMessage((await downloadBackup(latest.current)) ? '' : PARTIAL_BACKUP)}
        >
          下載完整備份
        </button>
        <button className="btn" onClick={() => setHidden(true)}>
          稍後再說
        </button>
      </div>
    </div>
  )
}

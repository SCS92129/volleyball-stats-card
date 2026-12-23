/** 原始記分表檔案。LocalStorage 只有約 5 MB，檔案改存 IndexedDB，以比賽 id 為鍵 */
export interface SheetFile {
  name: string
  type: string
  data: ArrayBuffer
}

export const SHEET_TYPES = ['application/pdf', 'image/png', 'image/jpeg']
const STORE = 'sheets'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('volleyball-stats-card', 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = f(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = tx.onabort = () => reject(tx.error ?? req.error)
    })
  } finally {
    db.close()
  }
}

export const saveSheet = (gameId: string, file: SheetFile) => run('readwrite', (s) => s.put(file, gameId))
export const loadSheet = (gameId: string) =>
  run<SheetFile | undefined>('readonly', (s) => s.get(gameId) as IDBRequest<SheetFile | undefined>)
export const deleteSheet = (gameId: string) => run('readwrite', (s) => s.delete(gameId))
export const sheetIds = async () => (await run('readonly', (s) => s.getAllKeys())).map(String)

export function openSheet(file: SheetFile) {
  const url = URL.createObjectURL(new Blob([file.data], { type: file.type }))
  window.open(url, '_blank', 'noopener')
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// 備份用：JSON 只能放文字，檔案轉成 base64
export type SheetBackup = Record<string, { name: string; type: string; base64: string }>

export function toBase64(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
export const fromBase64 = (s: string): ArrayBuffer => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer

export async function exportSheets(gameIds: string[]): Promise<SheetBackup> {
  const out: SheetBackup = {}
  for (const id of gameIds) {
    const f = await loadSheet(id)
    if (f) out[id] = { name: f.name, type: f.type, base64: toBase64(f.data) }
  }
  return out
}

/** 讀出備份檔中的記分表；較早的備份沒有這一項 */
export function parseSheets(text: string): [string, SheetFile][] {
  const raw = JSON.parse(text.replace(/^\uFEFF/, ''))?.sheets ?? {}
  const out: [string, SheetFile][] = []
  for (const [id, f] of Object.entries<any>(raw)) {
    if (typeof f?.base64 !== 'string' || !SHEET_TYPES.includes(f.type)) continue
    try {
      out.push([id, { name: String(f.name ?? '記分表'), type: f.type, data: fromBase64(f.base64) }])
    } catch {
      // 單一檔案損毀時略過，其他照常還原
    }
  }
  return out
}

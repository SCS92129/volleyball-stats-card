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

type Stored = SheetFile | SheetFile[] | undefined
/** 早期一場只存一份，直接放檔案本身；現在一律視為清單 */
const asList = (v: Stored): SheetFile[] => (!v ? [] : Array.isArray(v) ? v : [v])

const sameData = (a: ArrayBuffer, b: ArrayBuffer) => {
  if (a.byteLength !== b.byteLength) return false
  const [x, y] = [new Uint8Array(a), new Uint8Array(b)]
  return x.every((v, i) => v === y[i])
}
/** 加入新檔案；內容完全相同的不重複保存，其餘一律保留 */
export const mergeSheets = (saved: SheetFile[], added: SheetFile[]): SheetFile[] =>
  added.reduce((list, f) => (list.some((x) => sameData(x.data, f.data)) ? list : [...list, f]), saved)

/** 讀取與寫回在同一個交易內完成，避免同時加入時互相蓋掉 */
async function update(gameId: string, f: (files: SheetFile[]) => SheetFile[]): Promise<SheetFile[]> {
  const db = await open()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      let next: SheetFile[] = []
      const req = store.get(gameId)
      req.onsuccess = () => {
        next = f(asList(req.result as Stored))
        if (next.length) store.put(next, gameId)
        else store.delete(gameId)
      }
      tx.oncomplete = () => resolve(next)
      tx.onerror = tx.onabort = () => reject(tx.error ?? req.error)
    })
  } finally {
    db.close()
  }
}

export const addSheets = (gameId: string, files: SheetFile[]) => update(gameId, (saved) => mergeSheets(saved, files))
export const removeSheet = (gameId: string, file: SheetFile) =>
  update(gameId, (saved) => saved.filter((x) => !sameData(x.data, file.data)))
export const loadSheets = async (gameId: string) =>
  asList(await run<Stored>('readonly', (s) => s.get(gameId) as IDBRequest<Stored>))
export const deleteSheets = (gameId: string) => run('readwrite', (s) => s.delete(gameId))
const sheetIds = async () => (await run('readonly', (s) => s.getAllKeys())).map(String)
/** 各場保存的檔名 */
export const sheetNames = async (): Promise<Record<string, string[]>> => {
  const out: Record<string, string[]> = {}
  for (const id of await sheetIds()) out[id] = (await loadSheets(id)).map((f) => f.name)
  return out
}

export function openSheet(file: SheetFile) {
  const url = URL.createObjectURL(new Blob([file.data], { type: file.type }))
  window.open(url, '_blank', 'noopener')
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// 備份用：JSON 只能放文字，檔案轉成 base64
interface Encoded {
  name: string
  type: string
  base64: string
}
/** 較早的備份每場只有一份，直接放檔案本身 */
export type SheetBackup = Record<string, Encoded | Encoded[]>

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
    const files = await loadSheets(id)
    if (files.length) out[id] = files.map((f) => ({ name: f.name, type: f.type, base64: toBase64(f.data) }))
  }
  return out
}

/** 讀出備份檔中的記分表；較早的備份沒有這一項 */
export function parseSheets(text: string): [string, SheetFile[]][] {
  const raw = JSON.parse(text.replace(/^\uFEFF/, ''))?.sheets ?? {}
  const out: [string, SheetFile[]][] = []
  for (const [id, value] of Object.entries<any>(raw)) {
    const files: SheetFile[] = []
    for (const f of Array.isArray(value) ? value : [value]) {
      if (typeof f?.base64 !== 'string' || !SHEET_TYPES.includes(f.type)) continue
      try {
        files.push({ name: String(f.name ?? '記分表'), type: f.type, data: fromBase64(f.base64) })
      } catch {
        // 單一檔案損毀時略過，其他照常還原
      }
    }
    if (files.length) out.push([id, files])
  }
  return out
}

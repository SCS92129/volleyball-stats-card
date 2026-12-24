import type { Store } from './types'
import { markBackedUp } from './backup'
import { download } from './export'
import { exportSheets } from './sheetStore'
import { toBackup, today } from './storage'

/** 下載完整備份；記分表原檔讀不出來時仍備份數據，但不算備份完成，回傳 false */
export async function downloadBackup(store: Store): Promise<boolean> {
  let sheets = {}
  let complete = true
  try {
    sheets = await exportSheets(store.games.map((g) => g.id))
  } catch {
    complete = false
  }
  download(toBackup(store, sheets), `比賽紀錄備份_${today()}.json`, 'application/json')
  if (complete) markBackedUp(store)
  return complete
}
export const PARTIAL_BACKUP = '手寫記分表原檔讀取失敗，這次的備份只包含數據與評語。'

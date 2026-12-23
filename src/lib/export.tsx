import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { toBlob } from 'html-to-image'
import type { ReactElement } from 'react'

/**
 * 在畫面外以固定尺寸重新繪製再截圖，不受螢幕寬度、縮放比例與編輯框影響。
 */
export async function renderPng(element: ReactElement, width: number, height: number): Promise<Blob> {
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${width}px;height:${height}px`
  document.body.appendChild(host)
  const root = createRoot(host)
  try {
    flushSync(() => root.render(element))
    await new Promise((r) => setTimeout(r, 30))
    const blob = await toBlob(host.firstElementChild as HTMLElement, {
      width,
      height,
      pixelRatio: 2,
      skipFonts: true,
    })
    if (!blob) throw new Error('瀏覽器無法產生圖片')
    return blob
  } finally {
    root.unmount()
    host.remove()
  }
}

export function download(data: Blob | string, filename: string, type = 'text/csv;charset=utf-8') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export const safeName = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, '_')

export const cardFilename = (p: { number: string; name: string }, season = false) =>
  safeName(`${p.number || '無背號'}_${p.name || '未命名'}_${season ? '所有比賽' : ''}能力分析卡`) + '.png'

/** 檔名重複時加上序號，避免 ZIP 內互相覆蓋 */
export function uniqueName(name: string, used: Set<string>): string {
  let out = name
  for (let i = 2; used.has(out); i++) out = name.replace(/\.png$/, `_${i}.png`)
  used.add(out)
  return out
}

import { useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CARD_H, CARD_W } from './PlayerCard'

/** 將固定 1200×675 的卡片等比縮放到容器寬度 */
export default function ScaledCard({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const el = ref.current!
    const update = () => setScale(el.clientWidth / CARD_W)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return (
    <div
      ref={ref}
      className="w-full overflow-hidden rounded-xl border border-slate-300"
      style={{ aspectRatio: `${CARD_W} / ${CARD_H}` }}
    >
      <div style={{ width: CARD_W, height: CARD_H, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
        {children}
      </div>
    </div>
  )
}

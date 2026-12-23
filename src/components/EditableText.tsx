import { useLayoutEffect, useRef } from 'react'

interface Props {
  value: string
  label: string
  /** 沒有 onCommit 時為純文字（匯出用） */
  onCommit?: (text: string) => void
  onInput?: () => void
}

/** 非受控的 contentEditable，避免輸入中文（注音組字）時游標跳動 */
export default function EditableText({ value, label, onCommit, onInput }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && el !== document.activeElement && el.innerText !== value) el.textContent = value
  })

  if (!onCommit) return <div className="break-words whitespace-pre-wrap">{value}</div>
  return (
    <div
      ref={ref}
      className="editable break-words whitespace-pre-wrap"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      title="點擊編輯"
      spellCheck={false}
      onInput={onInput}
      onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
      onBlur={(e) => {
        const text = e.currentTarget.innerText.trim()
        if (text !== value) onCommit(text)
      }}
    />
  )
}

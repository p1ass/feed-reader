import { type MouseEvent, useEffect, useId, useState } from 'react'

function targets(title: string, url: string) {
  const e = encodeURIComponent
  return [
    {
      label: 'X',
      href: `https://x.com/intent/post?text=${e(title)}&url=${e(url)}`,
    },
    {
      label: 'Bluesky',
      href: `https://bsky.app/intent/compose?text=${e(`${title} ${url}`)}`,
    },
    {
      label: 'はてなブックマーク',
      href: `https://b.hatena.ne.jp/entry/panel/?url=${e(url)}`,
    },
  ]
}

function closePopover(e: MouseEvent<HTMLElement>) {
  e.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover()
}

export function ShareButton({ title, url }: { title: string; url: string }) {
  const id = useId()
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  const onShare = (e: MouseEvent) => {
    if (typeof navigator.share !== 'function') return
    e.preventDefault()
    navigator.share({ title, url }).catch(() => {})
  }

  const copy = () => {
    navigator.clipboard.writeText(url).then(
      () => setCopied(true),
      () => {},
    )
  }

  return (
    <>
      <button
        type="button"
        className="tool"
        popoverTarget={id}
        onClick={onShare}
        title="共有する"
      >
        共有
      </button>
      <div id={id} popover="auto" className="share-menu">
        {targets(title, url).map(t => (
          <a
            key={t.label}
            className="share-item"
            href={t.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={closePopover}
          >
            {t.label}
          </a>
        ))}
        <button type="button" className="share-item" onClick={copy}>
          {copied ? 'コピーしました' : 'リンクをコピー'}
        </button>
      </div>
    </>
  )
}

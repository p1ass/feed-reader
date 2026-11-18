const lastLocationKey = 'feed-reader:last-location'

function isIosHomeScreenApp() {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true
}

function rememberLocation() {
  try {
    localStorage.setItem(
      lastLocationKey,
      `${location.pathname}${location.search}`,
    )
  } catch {}
}

function storedLocation() {
  try {
    const stored = localStorage.getItem(lastLocationKey)
    return stored?.startsWith('/') && !stored.startsWith('//') ? stored : null
  } catch {
    return null
  }
}

// iOS はホーム画面のアプリを再起動すると start_url から開き直すので、読んでいた画面に戻す
export function restoreLastLocation() {
  if (!isIosHomeScreenApp() || location.pathname !== '/' || location.search)
    return
  const stored = storedLocation()
  if (stored) history.replaceState(null, '', stored)
}

export function keepLocationAcrossRelaunch() {
  if (!isIosHomeScreenApp()) return
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') rememberLocation()
  })
}

// ホーム画面のアプリから target="_blank" で外部サイトを開くとアプリが再起動するので、Safari に渡す
export function openExternalLinksInSafari(
  open: (url: string) => void = url => {
    location.href = url
  },
  root: EventTarget = document,
) {
  if (!isIosHomeScreenApp()) return
  root.addEventListener('click', e => {
    if (e.defaultPrevented || !(e.target instanceof Element)) return
    const link = e.target.closest<HTMLAnchorElement>('a[target="_blank"][href]')
    if (!link || !/^https?:/.test(link.href)) return
    e.preventDefault()
    rememberLocation()
    open(`x-safari-${link.href}`)
  })
}

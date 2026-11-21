import { useSyncExternalStore } from 'react'

const wideQuery = '(width >= 760px)'

export function isWide() {
  return matchMedia(wideQuery).matches
}

function subscribeWide(onChange: () => void) {
  const media = matchMedia(wideQuery)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

export function useIsWide() {
  return useSyncExternalStore(subscribeWide, isWide)
}

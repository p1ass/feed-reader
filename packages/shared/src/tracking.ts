const trackerHosts =
  /(^|\.)(feedburner\.com|doubleclick\.net|google-analytics\.com|googletagmanager\.com|stats\.wp\.com|pixel\.wp\.com|feedsportal\.com|scorecardresearch\.com|quantserve\.com|analytics\.twitter\.com|facebook\.com|mf\.feeds\.reuters\.com)$/

export type ImageSize = { width: string | null; height: string | null }

export function isTrackingPixel(size: ImageSize, src: { hostname: string }) {
  const tiny = (value: string | null) =>
    value !== null && Number.parseInt(value, 10) <= 1
  return (
    tiny(size.width) || tiny(size.height) || trackerHosts.test(src.hostname)
  )
}

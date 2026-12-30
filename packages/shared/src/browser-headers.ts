// ブラウザのUAだけでは弾かれる配信元があるため、Chromeがページ遷移時に
// 送るヘッダー一式を合わせて送る。Acceptは呼び出し側が用途ごとに決める。
export function browserHeaders(
  userAgent: string,
  accept: string,
): Record<string, string> {
  return {
    'User-Agent': userAgent,
    Accept: accept,
    'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
    'Cache-Control': 'max-age=0',
    'Upgrade-Insecure-Requests': '1',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-User': '?1',
    'sec-ch-ua':
      '"Google Chrome";v="143", "Chromium";v="143", "Not A(Brand";v="24"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"macOS"',
    Priority: 'u=0, i',
  }
}

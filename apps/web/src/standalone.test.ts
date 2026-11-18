import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  keepLocationAcrossRelaunch,
  openExternalLinksInSafari,
  restoreLastLocation,
} from './standalone.ts'

function launchFromHomeScreen() {
  Object.defineProperty(navigator, 'standalone', {
    value: true,
    configurable: true,
  })
}

function clickLinkIn(root: HTMLElement, attributes: string) {
  root.innerHTML = `<a ${attributes}><span>記事</span></a>`
  const event = new MouseEvent('click', { bubbles: true, cancelable: true })
  root.querySelector('span')?.dispatchEvent(event)
  return event
}

function pageRoot() {
  return document.body.appendChild(document.createElement('div'))
}

describe('iPhone のホーム画面から起動したアプリ', () => {
  beforeEach(() => {
    localStorage.clear()
    history.replaceState(null, '', '/')
  })

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'standalone')
    vi.restoreAllMocks()
  })

  it('再起動で先頭の画面から開き直されたら、読んでいた記事の画面に戻す', () => {
    launchFromHomeScreen()
    localStorage.setItem(
      'feed-reader:last-location',
      '/all/entries/42?unread=1',
    )

    restoreLastLocation()

    expect(`${location.pathname}${location.search}`).toBe(
      '/all/entries/42?unread=1',
    )
  })

  it('先頭以外の URL で開かれたら、その URL を優先する', () => {
    launchFromHomeScreen()
    localStorage.setItem('feed-reader:last-location', '/all/entries/42')
    history.replaceState(null, '', '/feed/7')

    restoreLastLocation()

    expect(location.pathname).toBe('/feed/7')
  })

  it('ブラウザで開いたときは先頭の画面のまま表示する', () => {
    localStorage.setItem('feed-reader:last-location', '/all/entries/42')

    restoreLastLocation()

    expect(location.pathname).toBe('/')
  })

  it('保存された場所が別のサイトを指していたら復元しない', () => {
    launchFromHomeScreen()
    localStorage.setItem('feed-reader:last-location', '//evil.example/path')

    restoreLastLocation()

    expect(location.pathname).toBe('/')
  })

  it('アプリが背面に回ると表示中の画面を記録する', () => {
    launchFromHomeScreen()
    history.replaceState(null, '', '/all/entries/42')
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    keepLocationAcrossRelaunch()

    document.dispatchEvent(new Event('visibilitychange'))

    expect(localStorage.getItem('feed-reader:last-location')).toBe(
      '/all/entries/42',
    )
  })

  it('外部サイトへのリンクは Safari で開き、アプリ内の遷移を止める', () => {
    launchFromHomeScreen()
    const open = vi.fn()
    const root = pageRoot()
    openExternalLinksInSafari(open, root)

    const event = clickLinkIn(
      root,
      'href="https://blog.example.com/post?id=1" target="_blank"',
    )

    expect(open).toHaveBeenLastCalledWith(
      'x-safari-https://blog.example.com/post?id=1',
    )
    expect(event.defaultPrevented).toBe(true)
  })

  it('外部サイトを開く前に読んでいた画面を記録する', () => {
    launchFromHomeScreen()
    history.replaceState(null, '', '/all/entries/42')
    const root = pageRoot()
    openExternalLinksInSafari(vi.fn(), root)

    clickLinkIn(root, 'href="https://blog.example.com/post" target="_blank"')

    expect(localStorage.getItem('feed-reader:last-location')).toBe(
      '/all/entries/42',
    )
  })

  it('アプリ内のリンクは Safari に渡さない', () => {
    launchFromHomeScreen()
    const open = vi.fn()
    const root = pageRoot()
    openExternalLinksInSafari(open, root)

    const event = clickLinkIn(root, 'href="/all/entries/42"')

    expect(open).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('ブラウザで開いたときは外部リンクの動作を変えない', () => {
    const open = vi.fn()
    const root = pageRoot()
    openExternalLinksInSafari(open, root)

    const event = clickLinkIn(
      root,
      'href="https://blog.example.com/post" target="_blank"',
    )

    expect(open).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })
})

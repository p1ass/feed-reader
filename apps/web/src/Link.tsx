import type { MouseEvent, ReactNode, Ref } from 'react'
import { navigate, type Route, routeHref } from './route.ts'

export function Link({
  to,
  replace,
  children,
  ...rest
}: {
  to: Route
  replace?: boolean
  ref?: Ref<HTMLAnchorElement>
  children: ReactNode
  className?: string
  'aria-current'?: 'page' | 'true' | undefined
  'aria-label'?: string
  title?: string
}) {
  const onClick = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
      return
    e.preventDefault()
    navigate(to, { replace })
  }
  return (
    <a href={routeHref(to)} onClick={onClick} {...rest}>
      {children}
    </a>
  )
}

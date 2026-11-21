import type { ComponentProps, MouseEvent } from 'react'
import { navigate, type Route, routeHref } from '../route/navigation.ts'

export function Link({
  to,
  replace,
  children,
  ...rest
}: Omit<ComponentProps<'a'>, 'href' | 'onClick'> & {
  to: Route
  replace?: boolean
  'data-read'?: boolean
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

import type { ComponentProps, MouseEvent } from 'react'
import type { Route } from '../route/model.ts'
import { routeHref } from '../route/model.ts'
import { type HistoryChange, navigate } from '../route/navigation.ts'

export function Link({
  to,
  history,
  children,
  ...rest
}: Omit<ComponentProps<'a'>, 'href' | 'onClick'> & {
  to: Route
  history?: HistoryChange
  'data-read'?: boolean
}) {
  const onClick = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
      return
    e.preventDefault()
    navigate(to, { history })
  }
  return (
    <a href={routeHref(to)} onClick={onClick} {...rest}>
      {children}
    </a>
  )
}

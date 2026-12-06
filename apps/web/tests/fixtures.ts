import { test as base } from '@e2e-dev/web'
import type config from '../e2e.config.ts'

export const test = base.extend<
  Record<never, never>,
  Record<never, never>,
  typeof config
>({})

import type * as z from 'zod/mini'

export type Delivery = 'standard' | 'keepalive'

export type ApiCall = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  delivery?: Delivery
  accepts?: 'success' | 'any-status'
}

export async function request<T extends z.ZodMiniType>(
  schema: T,
  path: string,
  {
    method = 'GET',
    body,
    delivery = 'standard',
    accepts = 'success',
  }: ApiCall = {},
): Promise<z.infer<T>> {
  const res = await fetch(`/api${path}`, {
    method,
    ...(body !== undefined && {
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    }),
    keepalive: delivery === 'keepalive',
  })
  const failure = new Error(`${method} ${path}: ${res.status}`)
  if (!res.ok && accepts === 'success') throw failure
  const parsed = schema.safeParse(await res.json().catch(() => null))
  if (!parsed.success) throw failure
  return parsed.data
}

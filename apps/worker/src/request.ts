import type { Context } from 'hono'
import { z } from 'zod'

export function parseOr400<T extends z.core.$ZodType>(
  c: Context,
  schema: T,
  input: unknown,
): z.infer<T> | Response {
  const result = z.safeParse(schema, input)
  return result.success
    ? result.data
    : c.json({ error: z.prettifyError(result.error) }, 400)
}

export async function jsonBody(c: Context): Promise<unknown> {
  try {
    return JSON.parse(await c.req.text())
  } catch {
    return undefined
  }
}

export function idParam<T extends z.core.$ZodType<unknown, number>>(schema: T) {
  return z.coerce.number().pipe(schema)
}

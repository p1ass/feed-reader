import * as z from 'zod/mini'

// D1 の 1 行の上限は 2MB なので、余裕を残した値にする
export const MAX_FIGURE_BYTES = 1_500_000

export const FigureId = z
  .string()
  .check(z.regex(/^[0-9a-f]{32}$/))
  .brand<'FigureId'>()
export type FigureId = z.infer<typeof FigureId>

export const Figure = z.object({
  id: FigureId,
  webp_base64: z
    .string()
    .check(z.maxLength(Math.ceil(MAX_FIGURE_BYTES / 3) * 4)),
})
export type Figure = z.infer<typeof Figure>

export const figurePath = (id: FigureId) => `/api/figures/${id}`

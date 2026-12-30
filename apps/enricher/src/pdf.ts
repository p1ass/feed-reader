import { createCanvas, loadImage } from '@napi-rs/canvas'
import {
  type Bounds,
  extractImages,
  getDocumentProxy,
  getResolvedPDFJS,
  renderPageAsImage,
} from 'unpdf'

const MAX_PAGES = 60
const RENDER_SCALE = 2.5
const MAX_RENDER_WIDTH_PX = 3000
const WEBP_QUALITY = 80

const MIN_FIGURE_WIDTH_PT = 100
const MIN_FIGURE_HEIGHT_PT = 60
const MAX_FIGURE_PAGE_COVERAGE = 0.9
const MIN_DRAWING_PATHS = 5
const MAX_PROSE_LINES_IN_DRAWING = 3
const PROSE_LINE_WORDS = 6
const RULE_THICKNESS_PT = 5
const SAME_FIGURE_GAP_PT = 6
const AXIS_LABEL_GAP_PT = 15

const MARGIN_RATIO = 0.15
const PARAGRAPH_GAP_RATIO = 1.3
const HEADING_SIZE_RATIO = 1.15

export type PdfFigure = { webp: Uint8Array; width: number; height: number }

export type PdfBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'figure'; figure: PdfFigure }

export type PdfOutcome =
  | { kind: 'read'; blocks: PdfBlock[] }
  | { kind: 'too-long'; pages: number }

type Pdf = Awaited<ReturnType<typeof getDocumentProxy>>
type PdfPage = Awaited<ReturnType<Pdf['getPage']>>
type Text = { text: string; x: number; y: number; width: number; size: number }

type Line = { text: string; x: number; end: number; y: number; size: number }
type Mark = { kind: 'image' | 'path'; bounds: Bounds }
type Region = { marks: Mark[]; bounds: Bounds }
type Layout = { number: number; view: Bounds; lines: Line[]; marks: Mark[] }
type Placed = { figure: PdfFigure; bounds: Bounds }
type Page = { lines: Line[]; figures: Placed[] }

export async function readPdf(bytes: Uint8Array): Promise<PdfOutcome> {
  const pdf = await getDocumentProxy(bytes, { verbosity: 0 })
  try {
    if (pdf.numPages > MAX_PAGES) {
      return { kind: 'too-long', pages: pdf.numPages }
    }
    const layouts: Layout[] = []
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number)
      layouts.push({
        number,
        view: viewOf(page),
        lines: linesOf(await horizontalTexts(page)),
        marks:
          page.rotate === 0
            ? [...(await imagesOn(pdf, number)), ...(await pathsOn(page))]
            : [],
      })
    }
    const pages: Page[] = []
    for (const layout of withoutRepeats(layouts)) {
      const regions = figureRegions(layout)
      pages.push({
        lines: layout.lines.filter(
          line => !regions.some(region => isInside(line, region)),
        ),
        figures: await cropFigures(pdf, layout, regions),
      })
    }
    return { kind: 'read', blocks: blocksOf(pages) }
  } finally {
    await pdf.loadingTask.destroy()
  }
}

function viewOf(page: PdfPage): Bounds {
  const [left = 0, bottom = 0, right = 0, top = 0] = page.view
  return { x: left, y: bottom, width: right - left, height: top - bottom }
}

// 縦書きの文字はグラフの軸のラベルなので、本文の行として扱わない
async function horizontalTexts(page: PdfPage): Promise<Text[]> {
  const { items } = await page.getTextContent()
  return items.flatMap(item => {
    if (!('str' in item)) return []
    const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = item.transform
    if (Math.abs(b) > Math.abs(a)) return []
    return [{ text: item.str, x, y, width: item.width, size: Math.hypot(c, d) }]
  })
}

function linesOf(texts: Text[]): Line[] {
  const lines: Line[] = []
  for (const { text, x, y, width, size } of texts) {
    const line = lines.at(-1)
    const sameLine =
      line !== undefined &&
      Math.abs(line.y - y) < Math.max(line.size, size) / 2 &&
      x - line.end < line.size * 3
    if (sameLine) {
      line.text += text
      line.end = Math.max(line.end, x + width)
    } else if (text.trim() !== '') {
      lines.push({ text, x, end: x + width, y, size })
    }
  }
  return lines.map(line => ({
    ...line,
    text: line.text
      .replace(/\u00ad/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  }))
}

async function imagesOn(pdf: Pdf, pageNumber: number): Promise<Mark[]> {
  const images = await extractImages(pdf, pageNumber)
  return images.map(({ bounds }) => ({ kind: 'image', bounds }))
}

type Matrix = [number, number, number, number, number, number]
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
type DrawingState = { matrix: Matrix; clip: Bounds }

async function pathsOn(page: PdfPage): Promise<Mark[]> {
  const { OPS } = await getResolvedPDFJS()
  const { fnArray, argsArray } = await page.getOperatorList()
  const paths: Mark[] = []
  const saved: DrawingState[] = []
  let state: DrawingState = { matrix: IDENTITY, clip: viewOf(page) }
  let clipsNextPath = false
  const move = (matrix: Matrix) => {
    state = { ...state, matrix: multiply(state.matrix, matrix) }
  }
  for (const [i, operator] of fnArray.entries()) {
    const args = argsArray[i]
    switch (operator) {
      case OPS.save:
        saved.push(state)
        break
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        state = saved.pop() ?? state
        break
      case OPS.transform:
        move(args)
        break
      case OPS.paintFormXObjectBegin:
        saved.push(state)
        if (args[0]) move(args[0])
        break
      case OPS.clip:
      case OPS.eoClip:
        clipsNextPath = true
        break
      case OPS.constructPath: {
        const [painting, , extent] = args
        if (extent) {
          const bounds = intersection(project(extent, state.matrix), state.clip)
          if (painting !== OPS.endPath && isVisible(bounds)) {
            paths.push({ kind: 'path', bounds })
          }
          if (clipsNextPath) state = { ...state, clip: bounds }
        }
        clipsNextPath = false
      }
    }
  }
  return paths
}

function isVisible({ width, height }: Bounds): boolean {
  return width >= 0 && height >= 0
}

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ]
}

function project(extent: ArrayLike<number>, m: Matrix): Bounds {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = Array.from(extent)
  const corners = [
    [x0, y0],
    [x0, y1],
    [x1, y0],
    [x1, y1],
  ] as const
  const xs = corners.map(([x, y]) => m[0] * x + m[2] * y + m[4])
  const ys = corners.map(([x, y]) => m[1] * x + m[3] * y + m[5])
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

function withoutRepeats(layouts: Layout[]): Layout[] {
  const lineKey = (line: Line) => line.text.replace(/\d+/g, '#')
  const markKey = ({ bounds }: Mark) =>
    [bounds.x, bounds.y, bounds.width, bounds.height].map(Math.round).join()
  const inMargin = ({ view }: Layout, line: Line) =>
    line.y < view.y + view.height * MARGIN_RATIO ||
    line.y > view.y + view.height * (1 - MARGIN_RATIO)

  const repeatedLines = repeated(
    layouts.map(l => l.lines.filter(line => inMargin(l, line)).map(lineKey)),
  )
  const repeatedMarks = repeated(layouts.map(l => l.marks.map(markKey)))
  return layouts.map(layout => ({
    ...layout,
    lines: layout.lines.filter(
      line => !inMargin(layout, line) || !repeatedLines.has(lineKey(line)),
    ),
    marks: layout.marks.filter(mark => !repeatedMarks.has(markKey(mark))),
  }))
}

function repeated(keysByPage: string[][]): Set<string> {
  const pageCount = new Map<string, number>()
  for (const key of keysByPage.flatMap(keys => [...new Set(keys)])) {
    pageCount.set(key, (pageCount.get(key) ?? 0) + 1)
  }
  return new Set(
    [...pageCount]
      .filter(([, count]) => count >= 2 && count > keysByPage.length / 2)
      .map(([key]) => key),
  )
}

function figureRegions({ view, lines, marks }: Layout): Bounds[] {
  const coversPage = ({ width, height }: Bounds) =>
    width * height >= view.width * view.height * MAX_FIGURE_PAGE_COVERAGE
  const drawn = marks.filter(
    ({ kind, bounds }) =>
      !coversPage(bounds) && (kind === 'image' || !framesProse(bounds, lines)),
  )
  const regions = drawn
    .filter(mark => !isRule(mark))
    .reduce<Region[]>(
      (merged, mark) =>
        mergeInto(merged, { marks: [mark], bounds: mark.bounds }),
      [],
    )
  // 段組みの罫線は隣接する図の両方に接するので、図同士を結合せず、大半が重なる図にだけ加える
  for (const rule of drawn.filter(isRule)) {
    const region = regions.find(r => mostlyOverlaps(rule.bounds, r.bounds))
    if (!region) continue
    region.marks.push(rule)
    region.bounds = union(region.bounds, rule.bounds)
  }
  const figures = regions
    .filter(region => isFigure(region, lines) && !coversPage(region.bounds))
    .map(region => region.bounds)
  return withAxisLabels(figures, lines).map(b => intersection(b, view))
}

function isRule({ kind, bounds }: Mark): boolean {
  return (
    kind === 'path' && Math.min(bounds.width, bounds.height) < RULE_THICKNESS_PT
  )
}

function mostlyOverlaps(rule: Bounds, region: Bounds): boolean {
  const shared = intersection(rule, padded(region, SAME_FIGURE_GAP_PT))
  return (
    isVisible(shared) &&
    Math.max(shared.width, shared.height) >=
      Math.max(rule.width, rule.height) / 2
  )
}

function framesProse(bounds: Bounds, lines: Line[]): boolean {
  const prose = lines.filter(
    line =>
      (line.text.match(/\p{L}{2,}/gu)?.length ?? 0) >= PROSE_LINE_WORDS &&
      isInside(line, bounds),
  )
  return prose.length > MAX_PROSE_LINES_IN_DRAWING
}

function mergeInto(regions: Region[], added: Region): Region[] {
  const near = regions.filter(r =>
    touches(padded(r.bounds, SAME_FIGURE_GAP_PT), added.bounds),
  )
  if (near.length === 0) return [...regions, added]
  const merged = {
    marks: [...near, added].flatMap(r => r.marks),
    bounds: near.map(r => r.bounds).reduce(union, added.bounds),
  }
  return mergeInto(
    regions.filter(r => !near.includes(r)),
    merged,
  )
}

function isFigure({ marks, bounds }: Region, lines: Line[]): boolean {
  if (
    bounds.width < MIN_FIGURE_WIDTH_PT ||
    bounds.height < MIN_FIGURE_HEIGHT_PT
  ) {
    return false
  }
  if (marks.some(mark => mark.kind === 'image')) return true
  return (
    marks.length >= MIN_DRAWING_PATHS &&
    marks.some(mark => mark.bounds.height >= bounds.height / 2) &&
    !framesProse(bounds, lines)
  )
}

function withAxisLabels(figures: Bounds[], lines: Line[]): Bounds[] {
  const labels = lines
    .filter(line => /^[\d\s.,:/%$€£¥()+−–-]+$/.test(line.text))
    .map(line => ({
      x: line.x,
      y: line.y - line.size * 0.3,
      width: line.end - line.x,
      height: line.size * 1.3,
    }))
  const nearestTo = (label: Bounds) =>
    figures.toSorted((a, b) => distance(a, label) - distance(b, label))[0]
  return figures.map(figure =>
    labels
      .filter(
        label =>
          distance(figure, label) <= AXIS_LABEL_GAP_PT &&
          nearestTo(label) === figure,
      )
      .reduce(union, figure),
  )
}

function distance(a: Bounds, b: Bounds): number {
  const dx = Math.max(a.x - b.x - b.width, b.x - a.x - a.width, 0)
  const dy = Math.max(a.y - b.y - b.height, b.y - a.y - a.height, 0)
  return Math.hypot(dx, dy)
}

async function cropFigures(
  pdf: Pdf,
  { number, view }: Layout,
  regions: Bounds[],
): Promise<Placed[]> {
  if (regions.length === 0) return []
  const scale = Math.min(RENDER_SCALE, MAX_RENDER_WIDTH_PX / view.width)
  const page = await loadImage(
    await renderPageAsImage(pdf, number, {
      scale,
      canvasImport: () => import('@napi-rs/canvas'),
    }),
  )
  return Promise.all(
    regions.map(async bounds => {
      const width = Math.round(bounds.width * scale)
      const height = Math.round(bounds.height * scale)
      const canvas = createCanvas(width, height)
      canvas
        .getContext('2d')
        .drawImage(
          page,
          -(bounds.x - view.x) * scale,
          -(view.y + view.height - bounds.y - bounds.height) * scale,
        )
      const webp = await canvas.encode('webp', WEBP_QUALITY)
      return { bounds, figure: { webp, width, height } }
    }),
  )
}

function blocksOf(pages: Page[]): PdfBlock[] {
  const lines = pages.flatMap(page => page.lines)
  const bodySize = mostCommon(
    lines.flatMap(line => Array<number>(line.text.length).fill(line.size)),
  )
  const leading = mostCommon(
    pages.flatMap(page =>
      page.lines.flatMap((line, i) => {
        const ratio = leadingBetween(page.lines[i - 1], line)
        return ratio !== null && ratio > 0 && ratio < 3 ? [ratio] : []
      }),
    ),
  )

  const blocks: PdfBlock[] = []
  let open: { block: { text: string }; last: Line } | null = null
  for (const page of pages) {
    const waiting = page.figures.toSorted((a, b) => b.bounds.y - a.bounds.y)
    let previous: Line | undefined
    for (const line of page.lines) {
      while (waiting[0] && isAbove(waiting[0].bounds, line)) {
        blocks.push({ kind: 'figure', figure: waiting[0].figure })
        waiting.shift()
      }
      const ratio = leadingBetween(previous, line)
      const adjacent =
        ratio !== null && ratio > 0 && ratio < leading * PARAGRAPH_GAP_RATIO
      if (
        open &&
        Math.abs(open.last.size - line.size) < 0.5 &&
        (adjacent || continuesSentence(open.last, line))
      ) {
        open.block.text = joinLines(open.block.text, line.text)
        open.last = line
      } else {
        const block = {
          kind:
            line.size > bodySize * HEADING_SIZE_RATIO
              ? ('heading' as const)
              : ('paragraph' as const),
          text: line.text,
        }
        blocks.push(block)
        open = { block, last: line }
      }
      previous = line
    }
    blocks.push(
      ...waiting.map(({ figure }) => ({ kind: 'figure' as const, figure })),
    )
  }
  return blocks
}

function leadingBetween(previous: Line | undefined, line: Line): number | null {
  return previous ? (previous.y - line.y) / line.size : null
}

function continuesSentence(last: Line, line: Line): boolean {
  return (
    !/[.!?:。！？：]["”’」)]?$/.test(last.text) &&
    /^[\p{Ll}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(
      line.text,
    )
  )
}

function joinLines(text: string, next: string): string {
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}、。]/u
  const glued =
    text.endsWith('-') ||
    (cjk.test(text.at(-1) ?? '') && cjk.test(next[0] ?? ''))
  return glued ? text + next : `${text} ${next}`
}

function isInside(line: Line, { x, y, width, height }: Bounds): boolean {
  const center = (line.x + line.end) / 2
  return (
    center >= x && center <= x + width && line.y >= y && line.y <= y + height
  )
}

function isAbove(figure: Bounds, line: Line): boolean {
  const overlaps = line.x < figure.x + figure.width && line.end > figure.x
  return overlaps && line.y < figure.y + figure.height / 2
}

function padded({ x, y, width, height }: Bounds, by: number): Bounds {
  return {
    x: x - by,
    y: y - by,
    width: width + by * 2,
    height: height + by * 2,
  }
}

function touches(a: Bounds, b: Bounds): boolean {
  return (
    a.x <= b.x + b.width &&
    b.x <= a.x + a.width &&
    a.y <= b.y + b.height &&
    b.y <= a.y + a.height
  )
}

function union(a: Bounds, b: Bounds): Bounds {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}

function intersection(a: Bounds, b: Bounds): Bounds {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.min(a.x + a.width, b.x + b.width) - x,
    height: Math.min(a.y + a.height, b.y + b.height) - y,
  }
}

function mostCommon(values: number[]): number {
  const counts = new Map<number, number>()
  for (const value of values) {
    const rounded = Math.round(value * 20) / 20
    counts.set(rounded, (counts.get(rounded) ?? 0) + 1)
  }
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? 0
}

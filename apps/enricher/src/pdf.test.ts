import { describe, expect, it } from 'vitest'
import { readPdf } from './pdf.ts'
import { pdfOf } from './testing/pdf.ts'

describe('PDF の読み取り readPdf', () => {
  it('行間の広い箇所で段落を分割し、同じ段落の行は 1 つの文章に結合する', async () => {
    const pdf = pdfOf([
      `BT /F1 10 Tf 50 600 Td (Gold failed as a) Tj 0 -14 Td (diversifier.) Tj
       0 -30 Td (Bonds failed too,) Tj 0 -14 Td (as inflation rose.) Tj ET`,
    ])

    expect(await readPdf(pdf)).toEqual({
      kind: 'read',
      blocks: [
        { kind: 'paragraph', text: 'Gold failed as a diversifier.' },
        { kind: 'paragraph', text: 'Bonds failed too, as inflation rose.' },
      ],
    })
  })

  it('ページをまたぐ文を結合し、各ページで繰り返すフッターとページ番号は除外する', async () => {
    const pdf = pdfOf([
      `BT /F1 10 Tf 50 200 Td (Higher inflation has) Tj ET
       BT /F1 10 Tf 50 40 Td (Example Capital, page 1) Tj ET`,
      `BT /F1 10 Tf 50 600 Td (kept investors away.) Tj ET
       BT /F1 10 Tf 50 40 Td (Example Capital, page 2) Tj ET`,
    ])

    expect(await readPdf(pdf)).toEqual({
      kind: 'read',
      blocks: [
        {
          kind: 'paragraph',
          text: 'Higher inflation has kept investors away.',
        },
      ],
    })
  })

  it('本文より大きい文字の行は見出しにする', async () => {
    const pdf = pdfOf([
      `BT /F1 18 Tf 50 600 Td (Crowding) Tj ET
       BT /F1 10 Tf 50 560 Td (Gold failed as a diversifier.) Tj ET`,
    ])

    expect(await readPdf(pdf)).toEqual({
      kind: 'read',
      blocks: [
        { kind: 'heading', text: 'Crowding' },
        { kind: 'paragraph', text: 'Gold failed as a diversifier.' },
      ],
    })
  })

  it('画像を、前後の段落の間の図として抽出する', async () => {
    const pdf = pdfOf([
      `BT /F1 10 Tf 50 600 Td (Before the chart.) Tj ET
       BT /F1 10 Tf 50 300 Td (After the chart.) Tj ET
       q 200 0 0 200 50 350 cm /Im1 Do Q`,
    ])

    expect(await readPdf(pdf)).toEqual({
      kind: 'read',
      blocks: [
        { kind: 'paragraph', text: 'Before the chart.' },
        {
          kind: 'figure',
          figure: { webp: expect.any(Uint8Array), width: 500, height: 500 },
        },
        { kind: 'paragraph', text: 'After the chart.' },
      ],
    })
  })

  it('線で描いたグラフを 1 つの図として抽出し、軸の数値は図に含めて本文から除外する', async () => {
    const pdf = pdfOf([
      `BT /F1 10 Tf 50 600 Td (Before the chart.) Tj ET
       100 400 m 300 400 l S  100 400 m 100 500 l S
       100 420 m 300 420 l S  100 440 m 300 440 l S
       100 400 m 200 480 l 300 450 l S
       BT /F1 8 Tf 80 418 Td (50) Tj ET
       BT /F1 8 Tf 195 388 Td (2026) Tj ET
       BT /F1 10 Tf 50 300 Td (After the chart.) Tj ET`,
    ])

    expect(await readPdf(pdf)).toMatchObject({
      kind: 'read',
      blocks: [
        { kind: 'paragraph', text: 'Before the chart.' },
        { kind: 'figure' },
        { kind: 'paragraph', text: 'After the chart.' },
      ],
    })
  })

  it('縦書きの軸のラベルは本文に含めず、図の範囲も広げない', async () => {
    const pdf = pdfOf([
      `BT /F1 10 Tf 50 600 Td (Before the chart.) Tj ET
       100 400 m 300 400 l S  100 400 m 100 500 l S
       100 420 m 300 420 l S  100 440 m 300 440 l S
       100 400 m 200 480 l 300 450 l S
       BT /F1 8 Tf 0 1 -1 0 290 410 Tm (2025) Tj ET`,
    ])

    expect(await readPdf(pdf)).toEqual({
      kind: 'read',
      blocks: [
        { kind: 'paragraph', text: 'Before the chart.' },
        {
          kind: 'figure',
          figure: { webp: expect.any(Uint8Array), width: 500, height: 250 },
        },
      ],
    })
  })

  it('各ページの同じ位置にあるロゴは図にしない', async () => {
    const pdf = pdfOf([
      `q 200 0 0 80 50 700 cm /Im1 Do Q
       BT /F1 10 Tf 50 600 Td (First page.) Tj ET`,
      `q 200 0 0 80 50 700 cm /Im1 Do Q
       BT /F1 10 Tf 50 600 Td (Second page.) Tj ET`,
    ])

    expect(await readPdf(pdf)).toEqual({
      kind: 'read',
      blocks: [
        { kind: 'paragraph', text: 'First page.' },
        { kind: 'paragraph', text: 'Second page.' },
      ],
    })
  })
})

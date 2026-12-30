// 各ページの描画命令から PDF を作成する。フォントは /F1 (Helvetica)、画像は /Im1 (灰色の正方形) を参照できる
export function pdfOf(pageContents: string[]): Uint8Array<ArrayBuffer> {
  const pageId = (i: number) => 5 + i * 2
  const objects = [
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [
      2,
      `<< /Type /Pages /Count ${pageContents.length} /Kids [${pageContents.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] >>`,
    ],
    [3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'],
    [
      4,
      stream(
        '/Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /ASCIIHexDecode',
        `${'80'.repeat(64)}>`,
      ),
    ],
    ...pageContents.flatMap((content, i) => [
      [
        pageId(i),
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents ${pageId(i) + 1} 0 R /Resources << /Font << /F1 3 0 R >> /XObject << /Im1 4 0 R >> >> >>`,
      ],
      [pageId(i) + 1, stream('', content)],
    ]),
  ] as const

  let pdf = '%PDF-1.4\n'
  const offsets = new Map<number, number>()
  for (const [id, body] of objects) {
    offsets.set(Number(id), pdf.length)
    pdf += `${id} 0 obj\n${body}\nendobj\n`
  }
  const xref = pdf.length
  const entries = Array.from(
    offsets.values(),
    offset => `${String(offset).padStart(10, '0')} 00000 n \n`,
  )
  pdf += `xref\n0 ${offsets.size + 1}\n0000000000 65535 f \n${entries.join('')}`
  pdf += `trailer << /Size ${offsets.size + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return new TextEncoder().encode(pdf)
}

const stream = (dictionary: string, content: string) =>
  `<< ${dictionary} /Length ${content.length} >>\nstream\n${content}\nendstream`

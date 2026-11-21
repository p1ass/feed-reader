import { EMBEDDING_DIMS } from '@feed-reader/shared/embeddings'

const nibbles = new Uint8Array(128)
for (let i = 0; i < 16; i++) nibbles['0123456789ABCDEF'.charCodeAt(i)] = i

export function vectorFromHex(hex: string): Float32Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] =
      ((nibbles[hex.charCodeAt(2 * i)] ?? 0) << 4) |
      (nibbles[hex.charCodeAt(2 * i + 1)] ?? 0)
  }
  return new Float32Array(bytes.buffer)
}

export function vectorBytes(embedding: number[]): Uint8Array {
  return new Uint8Array(new Float32Array(embedding).buffer)
}

export function dot(a: Float32Array, b: Float32Array | readonly number[]) {
  let sum = 0
  for (let i = 0; i < EMBEDDING_DIMS; i++) sum += (a[i] ?? 0) * (b[i] ?? 0)
  return sum
}

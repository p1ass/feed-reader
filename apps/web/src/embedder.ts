import { useSyncExternalStore } from 'react'

export type EmbedRequest =
  | { type: 'load' }
  | { type: 'embed'; id: number; text: string }

export type EmbedResponse =
  | { type: 'progress'; progress: number }
  | { type: 'ready'; ms: number }
  | { type: 'error'; message: string }
  | { type: 'vector'; id: number; vec: number[]; ms: number }
  | { type: 'failed'; id: number; message: string }

export type EmbedderState =
  | { kind: 'idle' }
  | { kind: 'loading'; progress: number }
  | { kind: 'ready'; loadMs: number }
  | { kind: 'error'; message: string }

let state: EmbedderState = { kind: 'idle' }
let worker: Worker | undefined
let nextId = 0
const listeners = new Set<() => void>()
const pending = new Map<
  number,
  { resolve: (vec: number[]) => void; reject: (error: Error) => void }
>()

function setState(next: EmbedderState) {
  state = next
  for (const listener of listeners) listener()
}

function onMessage(message: EmbedResponse) {
  switch (message.type) {
    case 'progress':
      if (state.kind !== 'ready')
        setState({ kind: 'loading', progress: message.progress })
      return
    case 'ready':
      performance.measure('embed-model-load', {
        start: performance.now() - message.ms,
        duration: message.ms,
      })
      setState({ kind: 'ready', loadMs: message.ms })
      return
    case 'error':
      setState({ kind: 'error', message: message.message })
      return
    case 'vector':
      performance.measure('embed-query', {
        start: performance.now() - message.ms,
        duration: message.ms,
      })
      pending.get(message.id)?.resolve(message.vec)
      pending.delete(message.id)
      return
    case 'failed':
      pending.get(message.id)?.reject(new Error(message.message))
      pending.delete(message.id)
      return
  }
}

export function startEmbedder() {
  if (worker && state.kind !== 'error') return
  worker ??= new Worker(new URL('./embed.worker.ts', import.meta.url), {
    type: 'module',
  })
  worker.onmessage = e => onMessage(e.data)
  setState({ kind: 'loading', progress: 0 })
  worker.postMessage({ type: 'load' } satisfies EmbedRequest)
}

export function embedQuery(text: string): Promise<number[]> {
  startEmbedder()
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    worker?.postMessage({ type: 'embed', id, text } satisfies EmbedRequest)
  })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useEmbedder() {
  return useSyncExternalStore(subscribe, () => state)
}

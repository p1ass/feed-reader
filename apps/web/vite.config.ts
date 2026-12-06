import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// transformers.js は ONNX Runtime の wasm を jsDelivr から読み込むので、Workers の静的アセット上限 (25MiB) を超える同梱コピーは出力しない
const dropOrtWasm: Plugin = {
  name: 'drop-ort-wasm',
  generateBundle(_, bundle) {
    for (const name of Object.keys(bundle)) {
      if (name.endsWith('.wasm')) delete bundle[name]
    }
  },
}

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es', plugins: () => [dropOrtWasm] },
  server: {
    proxy: { '/api': process.env.API_ORIGIN ?? 'http://localhost:8787' },
  },
})

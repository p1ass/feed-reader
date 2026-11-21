import './ui/boot.ts'
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { listQuery } from './entries/queries.ts'
import { parseRoute } from './route/navigation.ts'
import { treeQuery } from './subscriptions/queries.ts'
import { ErrorBoundary } from './ui/ErrorBoundary.tsx'
import { queryClient } from './ui/query-client.ts'
import './styles.css'

void queryClient.prefetchQuery(treeQuery)
const startupList = listQuery(parseRoute(new URL(location.href)))
if (startupList.enabled) void queryClient.prefetchInfiniteQuery(startupList)

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing')
createRoot(root).render(
  <StrictMode>
    <ErrorBoundary
      fallback={
        <div className="placeholder" role="alert">
          <p>画面を表示できませんでした</p>
          <button
            type="button"
            className="tool"
            onClick={() => location.reload()}
          >
            再読み込み
          </button>
        </div>
      }
    >
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
)

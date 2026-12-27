import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/motion.css'
import './components/landing.css'
// Beta-only new-design stylesheet: dynamic import behind the build-time
// __KAIO_BETA__ literal, so live bundles exclude design.css entirely.
if (__KAIO_BETA__) void import('./components/design.css')
import Root from './Root'
import { ErrorBoundary } from './components/ErrorBoundary'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
)

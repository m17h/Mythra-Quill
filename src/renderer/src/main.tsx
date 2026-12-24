import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Press } from './mailings/Press'
import './styles/app.css'
import './styles/visual.css'
import './styles/motion.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* The hidden window that lays out merged documents for PDF and print shows only the editor. */}
    {new URLSearchParams(location.search).has('press') ? <Press /> : <App />}
  </StrictMode>
)

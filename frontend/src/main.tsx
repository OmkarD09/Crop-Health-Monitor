import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './atlas/styles/tokens.css'
import './atlas/styles/base.css'
import './atlas/styles/atlas.css'
import './atlas/styles/pages.css'
import './atlas/styles/atlas-bridge.css'
import { ToastProvider } from './components/ui/ToastProvider'
import { AtlasProvider } from './atlas/AtlasContext'
import AtlasApp from './atlas/AtlasApp'

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <ToastProvider>
      <AtlasProvider>
        <AtlasApp />
      </AtlasProvider>
    </ToastProvider>
  </BrowserRouter>
)

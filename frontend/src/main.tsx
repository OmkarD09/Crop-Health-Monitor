import { createRoot } from 'react-dom/client'
import App from './App'
import './style.css'
import FarmApp from './FarmApp'
import './farms.css'

createRoot(document.getElementById('root')!).render(location.pathname === '/status' ? <App /> : <FarmApp />)

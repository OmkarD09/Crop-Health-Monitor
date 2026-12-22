import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import ErrorBoundary from '../components/ui/ErrorBoundary'
import AtlasLayout from './components/AtlasLayout'
import HomePage from './pages/HomePage'

const FarmsPage = lazy(() => import('./pages/FarmsPage'))
const FarmDetailPage = lazy(() => import('./pages/FarmDetailPage'))
const ExplorePage = lazy(() => import('./pages/ExplorePage'))
const ComparePage = lazy(() => import('./pages/ComparePage'))
const AlertsPage = lazy(() => import('./pages/AlertsPage'))
const AskPage = lazy(() => import('./pages/AskPage'))
const DrawPage = lazy(() => import('./pages/DrawPage'))
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const LoginPage = lazy(() => import('./pages/LoginPage'))
const StatusPage = lazy(() => import('./pages/StatusPage'))

function PageFallback() {
  return (
    <section className="atlas-band">
      <div className="atlas-container">
        <p style={{ color: 'var(--ink-muted)', fontSize: 15 }}>Loading page…</p>
      </div>
    </section>
  )
}

export default function AtlasApp() {
  return (
    <AtlasLayout>
      <ErrorBoundary fallbackTitle="This page could not load">
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/farms" element={<FarmsPage />} />
            <Route path="/farms/:id" element={<FarmDetailPage />} />
            <Route path="/farms/:id/edit" element={<DrawPage />} />
            <Route path="/explore" element={<ExplorePage />} />
            <Route path="/compare" element={<ComparePage />} />
            <Route path="/alerts" element={<AlertsPage />} />
            <Route path="/ask" element={<AskPage />} />
            <Route path="/ask-ai" element={<Navigate to="/ask" replace />} />
            <Route path="/draw" element={<DrawPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signin" element={<Navigate to="/login" replace />} />
            <Route path="/status" element={<StatusPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </AtlasLayout>
  )
}

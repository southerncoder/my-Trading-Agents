import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate, useParams } from 'react-router-dom'
import { ThemeProvider } from './contexts/ThemeContext'
import { Layout } from './components/Layout'
import { ViewModeProvider } from './components/learn/ViewModeProvider'
import { Today } from './pages/Today'
import { Stock } from './pages/Stock'
import { Stocks } from './pages/Stocks'
import { Platform } from './pages/Platform'
import { Scorecard } from './pages/Scorecard'
import { Odds } from './pages/Odds'
import { Picks } from './pages/Picks'
import { Portfolios } from './pages/Portfolios'
import { Portfolio } from './pages/Portfolio'
import { Glossary } from './pages/Glossary'
import { PickDetail } from './pages/PickDetail'

// Development only: every slide template drawn from the golden sample.
const DevInfographics = import.meta.env.DEV ? lazy(() => import('./pages/DevInfographics')) : null

/** An old /reviews/<week> link opens that week inside the Scorecard's Weekly review tab. */
function ReviewRedirect() {
  const { week } = useParams()
  return <Navigate to={`/scorecard?tab=reviews&week=${encodeURIComponent(week ?? '')}`} replace />
}

function App() {
  return (
    <ThemeProvider>
      <ViewModeProvider>
      <Layout>
        <Routes>
          <Route path="/" element={<Today />} />
          <Route path="/dashboard" element={<Navigate to="/" replace />} />
          <Route path="/stocks" element={<Stocks />} />
          <Route path="/stock/:ticker" element={<Stock />} />
          <Route path="/scorecard" element={<Scorecard />} />
          <Route path="/odds" element={<Odds />} />
          <Route path="/platform" element={<Platform />} />
          <Route path="/analysis" element={<Navigate to="/picks" replace />} />
          <Route path="/analysis/:symbol" element={<Navigate to="/picks" replace />} />
          <Route path="/backtesting" element={<Navigate to="/scorecard?tab=backtest" replace />} />
          <Route path="/history" element={<Navigate to="/scorecard?tab=calls" replace />} />
          <Route path="/picks" element={<Picks />} />
          <Route path="/picks/:id" element={<PickDetail />} />
          <Route path="/portfolios" element={<Portfolios />} />
          <Route path="/portfolios/:id" element={<Portfolio />} />
          <Route path="/results" element={<Navigate to="/scorecard?tab=sources" replace />} />
          <Route path="/reviews" element={<Navigate to="/scorecard?tab=reviews" replace />} />
          <Route path="/reviews/:week" element={<ReviewRedirect />} />
          <Route path="/glossary" element={<Glossary />} />
          {DevInfographics && <Route path="/dev/infographics" element={<Suspense fallback={null}><DevInfographics /></Suspense>} />}
        </Routes>
      </Layout>
      </ViewModeProvider>
    </ThemeProvider>
  )
}

export default App
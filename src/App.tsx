import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Header from './components/Header';
import AgentWidget from './components/AgentWidget';
import { AuthProvider, useAuth } from './lib/auth';
import { FollowingProvider } from './lib/following';
import { PredictionsProvider } from './lib/predictions';

const MatchesPage = lazy(() => import('./pages/MatchesPage'));
const MatchDetailPage = lazy(() => import('./pages/MatchDetailPage'));
const TablePage = lazy(() => import('./pages/TablePage'));
const LeadersPage = lazy(() => import('./pages/LeadersPage'));
const ComparePage = lazy(() => import('./pages/ComparePage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));
const AuthPage = lazy(() => import('./pages/AuthPage'));

function PageFallback() {
  return (
    <section className="page">
      <div className="empty">
        <h2>Loading…</h2>
      </div>
    </section>
  );
}

function AppRoutes() {
  const { user, loading, recoveryMode } = useAuth();

  if (loading) {
    return (
      <section className="page auth-wrap">
        <div className="auth-card">
          <p className="eyebrow">Premier League Hub</p>
          <h1>Loading session…</h1>
        </div>
      </section>
    );
  }

  if (!user || recoveryMode) {
    return <AuthPage />;
  }

  return (
    <>
      <Routes>
        <Route path="/" element={<MatchesPage />} />
        <Route path="/table" element={<TablePage />} />
        <Route path="/leaders" element={<LeadersPage />} />
        <Route path="/compare" element={<ComparePage />} />
        <Route path="/match/:id" element={<MatchDetailPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <AgentWidget />
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <FollowingProvider>
        <PredictionsProvider>
          <div className="app">
            <Header />
            <main className="main">
              <Suspense fallback={<PageFallback />}>
                <AppRoutes />
              </Suspense>
            </main>
            <footer className="footer">
              <span>FullTime — Premier League Hub</span>
              <span className="footer__meta">Past, upcoming and live Premier League matches, probabilities & statistics.</span>
            </footer>
          </div>
        </PredictionsProvider>
      </FollowingProvider>
    </AuthProvider>
  );
}

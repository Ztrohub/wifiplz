import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import PullToRefresh from './PullToRefresh.jsx';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, ToastProvider, useAuth } from './state.jsx';
import { BottomNav, ConfettiLayer, EmptyCard, Navbar } from './components.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import Home from './pages/Home.jsx';
// Less-visited screens load on demand, so the first screen downloads less code.
const Location = lazy(() => import('./pages/Location.jsx'));
const NewPost = lazy(() => import('./pages/NewPost.jsx'));
const Profile = lazy(() => import('./pages/Profile.jsx'));
const Bookmarks = lazy(() => import('./pages/Bookmarks.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const Feedback = lazy(() => import('./pages/Feedback.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));
const DeleteAccount = lazy(() => import('./pages/Legal.jsx').then((m) => ({ default: m.DeleteAccount })));
const Contact = lazy(() => import('./pages/Legal.jsx').then((m) => ({ default: m.Contact })));
const Privacy = lazy(() => import('./pages/Legal.jsx').then((m) => ({ default: m.Privacy })));
const Terms = lazy(() => import('./pages/Legal.jsx').then((m) => ({ default: m.Terms })));
import CookieBanner from './CookieBanner.jsx';
import AppUpdate from './AppUpdate.jsx';
import TermsGate from './TermsGate.jsx';
import { TourProvider } from './tour.jsx';
import QrLayer from './QrLayer.jsx';
import { hideSplash } from './splash.js';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [pathname]);
  return null;
}

function Shell() {
  const { ready } = useAuth();
  const location = useLocation();
  // Pull-to-refresh bumps this key: the page remounts and loads its data again.
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);
  // On a slow connection the app appears after 3.5 seconds anyway, with its own loading message.
  useEffect(() => {
    if (ready) hideSplash();
    else {
      const timer = setTimeout(hideSplash, 3500);
      return () => clearTimeout(timer);
    }
  }, [ready]);

  return (
    <TourProvider>
    <div className="app">
      <div className="bg-grid" aria-hidden />
      <ScrollToTop />
      <Navbar />
      <PullToRefresh onRefresh={refresh} />
      <main key={`${location.pathname}|${refreshKey}`} className="page-enter">
        {!ready ? (
          <div className="page loading">
            <div className="loader" />
            <p>Loading your player profile…</p>
          </div>
        ) : (
          <ErrorBoundary>
          <Suspense fallback={<div className="page loading"><div className="loader" /></div>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/location/:id" element={<Location />} />
            <Route path="/share" element={<NewPost />} />
            <Route path="/bookmarks" element={<Bookmarks />} />
            <Route path="/feedback" element={<Feedback />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/delete-account" element={<DeleteAccount />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/me" element={<Profile />} />
            <Route path="/user/:id" element={<Profile />} />
            <Route
              path="*"
              element={
                <div className="page">
                  <EmptyCard icon="compass" title="Page not found" action={<Link className="btn primary" to="/">Back to home</Link>} />
                </div>
              }
            />
          </Routes>
          </Suspense>
          </ErrorBoundary>
        )}
      </main>
      <footer className="site-footer">
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
        <Link to="/contact">Contact</Link>
      </footer>
      <CookieBanner />
      <AppUpdate ready={ready} />
      <TermsGate />
      <BottomNav />
      <ConfettiLayer />
      <QrLayer />
    </div>
    </TourProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Shell />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}

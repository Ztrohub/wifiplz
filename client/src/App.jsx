import { useEffect } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, ToastProvider, useAuth } from './state.jsx';
import { BottomNav, ConfettiLayer, Navbar } from './components.jsx';
import Home from './pages/Home.jsx';
import Location from './pages/Location.jsx';
import NewPost from './pages/NewPost.jsx';
import Profile from './pages/Profile.jsx';
import Bookmarks from './pages/Bookmarks.jsx';
import Feedback from './pages/Feedback.jsx';
import Admin from './pages/Admin.jsx';
import { Contact, Privacy, Terms } from './pages/Legal.jsx';
import CookieBanner from './CookieBanner.jsx';
import { TourProvider } from './tour.jsx';
import QrLayer from './QrLayer.jsx';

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

  return (
    <TourProvider>
    <div className="app">
      <div className="bg-grid" aria-hidden />
      <ScrollToTop />
      <Navbar />
      <main key={location.pathname} className="page-enter">
        {!ready ? (
          <div className="page loading">
            <div className="loader" />
            <p>Loading your player profile…</p>
          </div>
        ) : (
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
            <Route path="/me" element={<Profile />} />
            <Route path="/user/:id" element={<Profile />} />
            <Route
              path="*"
              element={
                <div className="page">
                  <div className="card empty">
                    <div className="big-emoji float">🧭</div>
                    <h3>Page not found</h3>
                    <Link className="btn primary" to="/">Back to home</Link>
                  </div>
                </div>
              }
            />
          </Routes>
        )}
      </main>
      <footer className="site-footer">
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
        <Link to="/contact">Contact</Link>
      </footer>
      <CookieBanner />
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

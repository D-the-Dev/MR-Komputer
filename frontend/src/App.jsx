import React, { Suspense, lazy, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import Home from './pages/Home';
import { fetchSystemSettings } from './api/api';
import './App.css';

const Catalog = lazy(() => import('./pages/Catalog'));
const ComponentDetail = lazy(() => import('./pages/ComponentDetail'));
const Builder = lazy(() => import('./pages/Builder'));
const Result = lazy(() => import('./pages/Result'));
const Templates = lazy(() => import('./pages/Templates'));
const AdminLogin = lazy(() => import('./pages/AdminLogin'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));

const RouteFallback = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '55vh', color: 'var(--text-secondary, #94a3b8)', fontSize: '0.95rem' }}>
    Memuat halaman...
  </div>
);

function App() {
  const location = useLocation();
  const isAdminDashboard = location.pathname.startsWith('/admin') && location.pathname !== '/admin/login';

  useEffect(() => {
    fetchSystemSettings().catch(() => {});
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="app-layout">
      {/* Hide standard navbar on Admin Dashboard for full-screen workspace */}
      {!isAdminDashboard && <Navbar />}

      <main className="main-content">
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/catalog" element={<Catalog />} />
            <Route path="/catalog/:type/:id" element={<ComponentDetail />} />
            <Route path="/builder" element={<Builder />} />
            <Route path="/result" element={<Result />} />
            <Route path="/templates" element={<Templates />} />
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin" element={<AdminDashboard />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </main>

      {!isAdminDashboard && <Footer />}
    </div>
  );
}

export default App;

import React, { useState } from 'react';
import { NavLink, Link, useNavigate } from 'react-router-dom';
import { 
  Layers, 
  Wrench, 
  LayoutTemplate, 
  ShieldCheck, 
  Menu, 
  X, 
  Sparkles,
  LogOut 
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import MrKomputerLogo from './MrKomputerLogo';
import './Navbar.css';

const Navbar = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  const closeMenu = () => setMobileMenuOpen(false);

  const handleLogout = () => {
    logout();
    closeMenu();
    navigate('/');
  };

  return (
    <header className="navbar-header">
      <div className="navbar-container">
        {/* Brand Logo */}
        <Link to="/" className="navbar-brand" onClick={closeMenu}>
          <div className="brand-icon-wrapper">
            <MrKomputerLogo className="brand-icon" size={30} />
          </div>
          <div className="brand-text-group">
            <span className="brand-title">MR-Komputer</span>
            <span className="brand-tag">Mending Rakit Komputer</span>
          </div>
        </Link>

        {/* Desktop Navigation */}
        <nav className="navbar-nav desktop-nav">
          <NavLink 
            to="/" 
            className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
            end
          >
            Beranda
          </NavLink>

          <NavLink 
            to="/catalog" 
            className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
          >
            <Layers size={18} />
            Katalog
          </NavLink>

          <NavLink 
            to="/builder" 
            className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
          >
            <Wrench size={18} />
            Rakit PC
          </NavLink>

          <NavLink 
            to="/templates" 
            className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
          >
            <LayoutTemplate size={18} />
            Template
          </NavLink>

          {isAuthenticated ? (
            <div className="admin-nav-group">
              <NavLink 
                to="/admin" 
                className={({ isActive }) => `nav-link admin-link ${isActive ? 'active' : ''}`}
              >
                <ShieldCheck size={18} />
                Dashboard Admin
              </NavLink>
              <button onClick={handleLogout} className="btn-icon-logout" title="Keluar Admin">
                <LogOut size={16} />
              </button>
            </div>
          ) : (
            <NavLink 
              to="/admin/login" 
              className={({ isActive }) => `nav-link admin-link ${isActive ? 'active' : ''}`}
            >
              <ShieldCheck size={18} />
              Admin
            </NavLink>
          )}
        </nav>

        {/* Action Button Desktop */}
        <div className="navbar-actions desktop-nav">
          <Link to="/builder" className="btn btn-primary nav-cta">
            <Sparkles size={16} />
            <span>Mulai Rakit PC</span>
          </Link>
        </div>

        {/* Mobile Toggle Button */}
        <button 
          className="mobile-toggle-btn"
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          aria-label="Toggle navigation menu"
        >
          {mobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
        </button>
      </div>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div className="mobile-menu-backdrop" onClick={closeMenu}>
          <div className="mobile-menu-panel" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-menu-links">
              <NavLink 
                to="/" 
                className={({ isActive }) => `mobile-nav-link ${isActive ? 'active' : ''}`}
                onClick={closeMenu}
                end
              >
                Beranda
              </NavLink>

              <NavLink 
                to="/catalog" 
                className={({ isActive }) => `mobile-nav-link ${isActive ? 'active' : ''}`}
                onClick={closeMenu}
              >
                <Layers size={20} />
                Katalog Komponen
              </NavLink>

              <NavLink 
                to="/builder" 
                className={({ isActive }) => `mobile-nav-link ${isActive ? 'active' : ''}`}
                onClick={closeMenu}
              >
                <Wrench size={20} />
                Panduan Rakit PC
              </NavLink>

              <NavLink 
                to="/templates" 
                className={({ isActive }) => `mobile-nav-link ${isActive ? 'active' : ''}`}
                onClick={closeMenu}
              >
                <LayoutTemplate size={20} />
                Template Rekomendasi
              </NavLink>

              {isAuthenticated ? (
                <>
                  <NavLink 
                    to="/admin" 
                    className={({ isActive }) => `mobile-nav-link admin-link ${isActive ? 'active' : ''}`}
                    onClick={closeMenu}
                  >
                    <ShieldCheck size={20} />
                    Dashboard Admin
                  </NavLink>
                  <button 
                    onClick={handleLogout} 
                    className="mobile-nav-link logout-btn"
                  >
                    <LogOut size={20} />
                    Logout Admin
                  </button>
                </>
              ) : (
                <NavLink 
                  to="/admin/login" 
                  className={({ isActive }) => `mobile-nav-link admin-link ${isActive ? 'active' : ''}`}
                  onClick={closeMenu}
                >
                  <ShieldCheck size={20} />
                  Login Admin
                </NavLink>
              )}
            </div>

            <div className="mobile-menu-footer">
              <Link to="/builder" className="btn btn-primary w-full" onClick={closeMenu}>
                <Sparkles size={18} />
                Mulai Rakit PC Sekarang
              </Link>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};

export default Navbar;

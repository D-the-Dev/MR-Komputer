import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Lock, 
  User, 
  Eye, 
  EyeOff, 
  ArrowRight, 
  AlertCircle
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import MrKomputerLogo from '../components/MrKomputerLogo';
import './AdminLogin.css';

const AdminLogin = () => {
  const navigate = useNavigate();
  const { login, isAuthenticated } = useAuth();

  // Poin 14: Kosongkan nilai awal username & password (jangan di-hardcode)
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/admin');
    }
  }, [isAuthenticated, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username || !password) {
      setErrorMessage('Harap isi email/username dan password');
      return;
    }

    setLoading(true);
    setErrorMessage('');

    const res = await login(username, password);
    setLoading(false);

    if (res.success) {
      navigate('/admin');
    } else {
      setErrorMessage(res.message || 'Login gagal. Periksa kredensial Anda.');
    }
  };

  return (
    <div className="admin-login-page fade-in">
      <div className="admin-login-container">
        <div className="login-card card">
          <div className="login-header text-center">
            <div className="login-logo-wrapper">
              <MrKomputerLogo size={42} />
            </div>
            <h1 className="login-title">Portal Administrator</h1>
            <p className="login-subtitle">
              Masuk untuk mengelola database komponen PC, spesifikasi TDP, dan template rekomendasi.
            </p>
          </div>

          {errorMessage && (
            <div className="login-alert-error fade-in">
              <AlertCircle size={18} />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="login-form">
            <div className="login-input-group">
              <label htmlFor="admin-username">Email atau Username Administrator</label>
              <div className="input-field-wrapper">
                <User size={18} className="field-icon" />
                <input
                  id="admin-username"
                  type="text"
                  className="login-input"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan email atau username admin..."
                  autoComplete="username"
                  required
                />
              </div>
            </div>

            <div className="login-input-group">
              <label htmlFor="admin-password">Kata Sandi (Password)</label>
              <div className="input-field-wrapper">
                <Lock size={18} className="field-icon" />
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  className="login-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi..."
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="toggle-password-btn"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label="Tampilkan / sembunyikan kata sandi"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button 
              type="submit" 
              className="btn btn-primary w-full btn-login-submit"
              disabled={loading}
            >
              {loading ? (
                <>
                  <div className="spinner-sm" />
                  <span>Memverifikasi...</span>
                </>
              ) : (
                <>
                  <span>Masuk ke Dashboard</span>
                  <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default AdminLogin;

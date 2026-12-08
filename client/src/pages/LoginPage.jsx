import { useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

export default function LoginPage({ onSwitch }) {
  const { login, network } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [showOtp, setShowOtp] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      await login(email, password, otpCode || undefined)
    } catch (err) {
      if (err.message?.toLowerCase().includes('otp')) {
        setShowOtp(true)
      }
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card glass-panel">
        <div className="auth-card__header">
          <div className="auth-card__brand-icon">₿</div>
          <h1 className="auth-card__title">HaskellWallet</h1>
          <p className="auth-card__subtitle">
            Acesse sua carteira Bitcoin com segurança
          </p>
          {(network === 'testnet' || network === 'testnet4') && (
            <span className="badge-pill badge-pill--warning">Modo {network === 'testnet4' ? 'Testnet4' : 'Testnet'}</span>
          )}
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="form-field">
            <label className="auth-label" htmlFor="login-email">Email</label>
            <input
              id="login-email"
              className="input-text"
              type="email"
              placeholder="seu@email.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              autoComplete="email"
              autoFocus
              required
            />
          </div>

          <div className="form-field">
            <label className="auth-label" htmlFor="login-password">Senha</label>
            <input
              id="login-password"
              className="input-text"
              type="password"
              placeholder="Sua senha"
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          {showOtp ? (
            <div className="form-field">
              <label className="auth-label" htmlFor="login-otp">Código 2FA (6 dígitos)</label>
              <input
                id="login-otp"
                className="input-text text-mono"
                type="text"
                inputMode="numeric"
                placeholder="000000"
                value={otpCode}
                onChange={e => setOtpCode(e.target.value.replace(/\D/g, ''))}
                maxLength={6}
                autoFocus
              />
            </div>
          ) : (
            <button
              type="button"
              style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '0.82rem', cursor: 'pointer', padding: 0 }}
              onClick={() => setShowOtp(true)}
            >
              Tem 2FA ativado? Inserir código
            </button>
          )}

          {error && <p className="auth-error">{error}</p>}

          <button type="submit" className="btn-primary btn-accent" style={{ width: '100%' }} disabled={loading}>
            {loading ? 'Entrando...' : 'Entrar'}
          </button>
        </form>

        <p className="auth-switch">
          Ainda não tem conta?{' '}
          <button type="button" className="auth-link" onClick={onSwitch}>
            Criar conta
          </button>
        </p>
      </div>
    </div>
  )
}

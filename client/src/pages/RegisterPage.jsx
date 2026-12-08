import { useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

export default function RegisterPage({ onSwitch }) {
  const { register } = useAuth()
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const canSubmit = email && username.trim().length >= 3 && password.length >= 6 && password === confirm && !loading

  async function handleSubmit(e) {
    e.preventDefault()
    if (password !== confirm) {
      setError('As senhas não conferem')
      return
    }
    setLoading(true)
    setError(null)
    try {
      await register(email, username.trim(), password)
    } catch (err) {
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
          <h1 className="auth-card__title">Criar Conta</h1>
          <p className="auth-card__subtitle">
            Comece a gerenciar suas carteiras Bitcoin
          </p>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="form-field">
            <label className="auth-label" htmlFor="reg-email">Email</label>
            <input
              id="reg-email"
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
            <label className="auth-label" htmlFor="reg-username">Username</label>
            <input
              id="reg-username"
              className="input-text"
              type="text"
              placeholder="Mínimo 3 caracteres"
              value={username}
              onChange={e => setUsername(e.target.value)}
              minLength={3}
              maxLength={30}
              required
            />
          </div>

          <div className="form-field">
            <label className="auth-label" htmlFor="reg-password">Senha</label>
            <input
              id="reg-password"
              className="input-text"
              type="password"
              placeholder="Mínimo 6 caracteres"
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete="new-password"
              minLength={6}
              required
            />
          </div>

          <div className="form-field">
            <label className="auth-label" htmlFor="reg-confirm">Confirmar senha</label>
            <input
              id="reg-confirm"
              className="input-text"
              type="password"
              placeholder="Repita sua senha"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              autoComplete="new-password"
              required
            />
          </div>

          {confirm && password !== confirm && (
            <p className="auth-error">As senhas não conferem</p>
          )}
          {error && <p className="auth-error">{error}</p>}

          <button type="submit" className="btn-primary btn-accent" style={{ width: '100%' }} disabled={!canSubmit}>
            {loading ? 'Criando conta...' : 'Criar Conta'}
          </button>
        </form>

        <p className="auth-switch">
          Já possui uma conta?{' '}
          <button type="button" className="auth-link" onClick={onSwitch}>
            Entrar
          </button>
        </p>
      </div>
    </div>
  )
}

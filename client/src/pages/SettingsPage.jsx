import { useState, useEffect } from 'react'
import QRCode from 'qrcode'
import { useAuth } from '../contexts/AuthContext'
import { changePassword, changeUsername, setupTotp, enableTotp } from '../services/walletApi'
import {
  UserIcon,
  KeyIcon,
  ShieldIcon,
  ChevronRightIcon,
  LogoutIcon,
  CloseIcon,
} from '../components/Icons'

export default function SettingsPage() {
  const { user, network, logout, updateUser } = useAuth()
  const [section, setSection] = useState(null)

  const displayName = user?.username || user?.email?.split('@')[0] || 'Usuário'
  const initial = displayName.charAt(0).toUpperCase()

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-header__title">Conta</h1>
          <p className="page-header__subtitle">Gerencie seu perfil, senha e autenticação em dois fatores.</p>
        </div>
      </div>

      {/* Profile Summary Card */}
      <div className="settings-profile glass-panel">
        <div className="avatar-circle avatar-circle--lg">{initial}</div>
        <div className="settings-profile__info">
          <div className="settings-profile__name">{displayName}</div>
          <div className="settings-profile__email">{user?.email}</div>
        </div>
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          <span className={`badge-pill ${user?.totpEnabled ? 'badge-pill--success' : 'badge-pill--warning'}`}>
            {user?.totpEnabled ? '2FA Ativo' : '2FA Desativado'}
          </span>
          <span className={`badge-pill ${network === 'mainnet' ? 'badge-pill--accent' : 'badge-pill--warning'}`}>
            {network === 'testnet4' ? 'Testnet4' : network === 'testnet' ? 'Testnet' : 'Mainnet'}
          </span>
        </div>
      </div>

      {/* Perfil */}
      <div className="settings-group">
        <span className="settings-group__title">Perfil</span>
        <div className="settings-list">
          <div className="settings-row settings-row--static">
            <div className="settings-row__left">
              <div className="settings-row__icon"><UserIcon size={17} /></div>
              <div>
                <div className="settings-row__label">Email</div>
                <div className="settings-row__sub">{user?.email}</div>
              </div>
            </div>
          </div>

          <button type="button" className="settings-row" onClick={() => setSection('username')}>
            <div className="settings-row__left">
              <div className="settings-row__icon settings-row__icon--accent"><UserIcon size={17} /></div>
              <div>
                <div className="settings-row__label">Username</div>
                <div className="settings-row__sub">Como seu nome aparece no app</div>
              </div>
            </div>
            <div className="settings-row__right">
              <span>{user?.username || 'Definir'}</span>
              <ChevronRightIcon size={16} />
            </div>
          </button>
        </div>
      </div>

      {/* Segurança */}
      <div className="settings-group">
        <span className="settings-group__title">Segurança</span>
        <div className="settings-list">
          <button type="button" className="settings-row" onClick={() => setSection('password')}>
            <div className="settings-row__left">
              <div className="settings-row__icon"><KeyIcon size={17} /></div>
              <div>
                <div className="settings-row__label">Alterar senha</div>
                <div className="settings-row__sub">Re-criptografa suas carteiras automaticamente</div>
              </div>
            </div>
            <div className="settings-row__right">
              <span>••••••••</span>
              <ChevronRightIcon size={16} />
            </div>
          </button>

          <button type="button" className="settings-row" onClick={() => setSection('2fa')}>
            <div className="settings-row__left">
              <div className={`settings-row__icon ${user?.totpEnabled ? 'settings-row__icon--success' : 'settings-row__icon--accent'}`}>
                <ShieldIcon size={17} />
              </div>
              <div>
                <div className="settings-row__label">Autenticação 2FA (TOTP)</div>
                <div className="settings-row__sub">Google Authenticator, Authy ou 1Password</div>
              </div>
            </div>
            <div className="settings-row__right">
              <span className={user?.totpEnabled ? 'color-success' : ''}>
                {user?.totpEnabled ? 'Ativo' : 'Ativar'}
              </span>
              <ChevronRightIcon size={16} />
            </div>
          </button>
        </div>
      </div>

      {/* Sessão */}
      <div className="settings-group">
        <span className="settings-group__title">Sessão</span>
        <div className="settings-list">
          <button type="button" className="settings-row" onClick={logout}>
            <div className="settings-row__left">
              <div className="settings-row__icon settings-row__icon--error"><LogoutIcon size={17} /></div>
              <div>
                <div className="settings-row__label color-error">Sair da conta</div>
                <div className="settings-row__sub">Encerra a sessão neste dispositivo</div>
              </div>
            </div>
          </button>
        </div>
      </div>

      {section === 'username' && <UsernameModal onClose={() => setSection(null)} onUpdate={updateUser} />}
      {section === 'password' && <PasswordModal onClose={() => setSection(null)} />}
      {section === '2fa'      && <TotpModal onClose={() => setSection(null)} onUpdate={updateUser} />}
    </div>
  )
}

function UsernameModal({ onClose, onUpdate }) {
  const { user } = useAuth()
  const [username, setUsername] = useState(user?.username || '')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  async function handleSubmit(e) {
    e.preventDefault()
    if (username.trim().length < 3) return
    setLoading(true)
    setError(null)
    try {
      const updated = await changeUsername(username.trim())
      onUpdate(updated)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-content glass-panel" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Username</h2>
            <p className="modal-subtitle">Escolha um nome entre 3 e 30 caracteres</p>
          </div>
          <button type="button" className="btn-close" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={16} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="auth-form">
          <input
            className="input-text"
            type="text"
            placeholder="Seu username"
            value={username}
            onChange={e => setUsername(e.target.value)}
            minLength={3}
            maxLength={30}
            autoFocus
            required
          />
          {error && <p className="auth-error">{error}</p>}
          <button type="submit" className="btn-primary btn-accent" disabled={loading || username.trim().length < 3}>
            {loading ? 'Salvando...' : 'Salvar'}
          </button>
        </form>
      </div>
    </div>
  )
}

function PasswordModal({ onClose }) {
  const [current, setCurrent] = useState('')
  const [newPass, setNewPass] = useState('')
  const [confirmPass, setConfirmPass] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    if (newPass !== confirmPass) { setError('As senhas não conferem'); return }
    if (newPass.length < 6) { setError('A nova senha deve ter no mínimo 6 caracteres'); return }
    setLoading(true)
    setError(null)
    try {
      await changePassword(current, newPass)
      setSuccess(true)
      setTimeout(onClose, 1400)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-content glass-panel" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Alterar Senha</h2>
            <p className="modal-subtitle">Suas carteiras serão re-criptografadas com a nova senha</p>
          </div>
          <button type="button" className="btn-close" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={16} />
          </button>
        </div>
        {success ? (
          <p className="auth-success" style={{ textAlign: 'center' }}>Senha alterada com sucesso!</p>
        ) : (
          <form onSubmit={handleSubmit} className="auth-form">
            <input className="input-text" type="password" placeholder="Senha atual" value={current} onChange={e => setCurrent(e.target.value)} autoFocus required />
            <input className="input-text" type="password" placeholder="Nova senha (mín. 6 caracteres)" value={newPass} onChange={e => setNewPass(e.target.value)} minLength={6} required />
            <input className="input-text" type="password" placeholder="Confirmar nova senha" value={confirmPass} onChange={e => setConfirmPass(e.target.value)} required />
            {confirmPass && newPass !== confirmPass && <p className="auth-error">As senhas não conferem</p>}
            {error && <p className="auth-error">{error}</p>}
            <button type="submit" className="btn-primary btn-accent" disabled={loading || !current || newPass.length < 6 || newPass !== confirmPass}>
              {loading ? 'Alterando...' : 'Alterar Senha'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}

function TotpModal({ onClose, onUpdate }) {
  const { user } = useAuth()
  const [totpSecret, setTotpSecret] = useState(null)
  const [totpUri, setTotpUri] = useState(null)
  const [qrSrc, setQrSrc] = useState('')
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)

  useEffect(() => {
    if (!totpUri) return
    QRCode.toDataURL(totpUri, { width: 196, margin: 1, color: { dark: '#0B0B0E', light: '#FFFFFF' } })
      .then(setQrSrc)
      .catch(() => {})
  }, [totpUri])

  async function handleSetup() {
    setLoading(true)
    setError(null)
    try {
      const data = await setupTotp()
      setTotpSecret(data.secret)
      setTotpUri(data.uri)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }

  async function handleEnable(e) {
    e.preventDefault()
    if (code.length !== 6) return
    setLoading(true)
    setError(null)
    try {
      const updated = await enableTotp(code)
      onUpdate(updated)
      setSuccess('2FA ativado com sucesso!')
      setTimeout(onClose, 1400)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }

  return (
    <div className="modal-overlay" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-content glass-panel" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Autenticação 2FA</h2>
            <p className="modal-subtitle">Proteção extra para login, envios e transferências</p>
          </div>
          <button type="button" className="btn-close" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={16} />
          </button>
        </div>

        {user?.totpEnabled ? (
          <p className="auth-success" style={{ textAlign: 'center' }}>2FA está ativo e protegendo sua conta.</p>
        ) : !totpSecret ? (
          <button type="button" className="btn-primary btn-accent" style={{ width: '100%' }} onClick={handleSetup} disabled={loading}>
            {loading ? 'Gerando chave...' : 'Gerar QR Code 2FA'}
          </button>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', lineHeight: 1.45 }}>
              Escaneie o QR code no seu aplicativo autenticador ou copie a chave Base32 abaixo:
            </p>
            {qrSrc && (
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <div className="overview__qr-frame">
                  <img src={qrSrc} alt="QR Code 2FA" width={196} height={196} />
                </div>
              </div>
            )}
            <div className="text-mono" style={{ background: 'rgba(0,0,0,0.45)', padding: '0.75rem', borderRadius: 'var(--radius-sm)', wordBreak: 'break-all', userSelect: 'all', fontSize: '0.8rem', textAlign: 'center', border: '1px solid var(--border-light)' }}>
              {totpSecret}
            </div>
            <form onSubmit={handleEnable} style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                className="input-text text-mono"
                type="text"
                inputMode="numeric"
                placeholder="Código de 6 dígitos"
                value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                maxLength={6}
                autoFocus
                required
                style={{ flex: 1 }}
              />
              <button type="submit" className="btn-primary btn-accent" disabled={loading || code.length !== 6}>
                {loading ? '...' : 'Ativar'}
              </button>
            </form>
          </div>
        )}
        {error && <p className="auth-error">{error}</p>}
        {success && <p className="auth-success">{success}</p>}
      </div>
    </div>
  )
}

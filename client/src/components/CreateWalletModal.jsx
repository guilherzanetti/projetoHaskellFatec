import { useState } from 'react'
import { createWallet } from '../services/walletApi'
import { CloseIcon } from './Icons'

export default function CreateWalletModal({ onCreated, onClose }) {
  const [label, setLabel] = useState('')
  const [password, setPassword] = useState('')
  const [tags, setTags] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const canSubmit = label.trim().length > 0 && password.length >= 6 && !loading

  async function handleSubmit(e) {
    e.preventDefault()
    if (!canSubmit) return
    setLoading(true)
    setError(null)
    try {
      const tagList = tags.split(',').map(t => t.trim()).filter(Boolean)
      const data = await createWallet(label.trim(), password, tagList)
      onCreated(data)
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
            <h2>Nova Carteira</h2>
            <p className="modal-subtitle">Gere uma carteira Bitcoin BIP39 com chave criptografada</p>
          </div>
          <button type="button" className="btn-close" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="form-field">
            <label className="auth-label" htmlFor="create-wallet-label">Nome da carteira</label>
            <input
              id="create-wallet-label"
              className="input-text"
              type="text"
              placeholder="Ex: Conta Principal, Reserva..."
              value={label}
              onChange={e => setLabel(e.target.value)}
              maxLength={60}
              autoFocus
              required
            />
          </div>

          <div className="form-field">
            <label className="auth-label" htmlFor="create-wallet-pass">Senha da sua conta</label>
            <input
              id="create-wallet-pass"
              className="input-text"
              type="password"
              placeholder="Mínimo 6 caracteres"
              value={password}
              onChange={e => setPassword(e.target.value)}
              minLength={6}
              required
            />
            <span className="form-hint">Usada para criptografar sua chave privada com AES-256-GCM.</span>
          </div>

          <div className="form-field">
            <label className="auth-label" htmlFor="create-wallet-tags">Tags (opcional)</label>
            <input
              id="create-wallet-tags"
              className="input-text"
              type="text"
              placeholder="Ex: reserva, longo prazo"
              value={tags}
              onChange={e => setTags(e.target.value)}
            />
          </div>

          <div className="modal-warning">
            A seed phrase de 12 palavras será exibida apenas uma vez após a criação.
          </div>

          {error && <p className="auth-error">{error}</p>}

          <button type="submit" className="btn-primary btn-accent" disabled={!canSubmit}>
            {loading ? 'Gerando carteira...' : 'Criar Carteira'}
          </button>
        </form>
      </div>
    </div>
  )
}

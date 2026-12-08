import { useState } from 'react'
import { importWatchOnly } from '../services/walletApi'
import { CloseIcon } from './Icons'

export default function ImportWatchOnlyModal({ onImported, onClose }) {
  const [label, setLabel] = useState('')
  const [address, setAddress] = useState('')
  const [tags, setTags] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const canSubmit = label.trim() && address.trim().length >= 14 && !loading

  async function handleSubmit(e) {
    e.preventDefault()
    if (!canSubmit) return
    setLoading(true)
    setError(null)
    try {
      const tagList = tags.split(',').map(t => t.trim()).filter(Boolean)
      const data = await importWatchOnly(label.trim(), address.trim(), tagList)
      onImported(data)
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
            <h2>Importar Watch-Only</h2>
            <p className="modal-subtitle">Acompanhe saldo e extrato sem armazenar a chave privada</p>
          </div>
          <button type="button" className="btn-close" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="form-field">
            <label className="auth-label" htmlFor="wo-label">Nome da carteira</label>
            <input
              id="wo-label"
              className="input-text"
              type="text"
              placeholder="Ex: Cold Wallet, Reserva"
              value={label}
              onChange={e => setLabel(e.target.value)}
              maxLength={60}
              autoFocus
              required
            />
          </div>

          <div className="form-field">
            <label className="auth-label" htmlFor="wo-address">Endereço Bitcoin</label>
            <input
              id="wo-address"
              className="input-text text-mono"
              type="text"
              placeholder="bc1q..., 1..., 3... ou tb1q..."
              value={address}
              onChange={e => setAddress(e.target.value)}
              spellCheck={false}
              required
            />
          </div>

          <div className="form-field">
            <label className="auth-label" htmlFor="wo-tags">Tags (opcional)</label>
            <input
              id="wo-tags"
              className="input-text"
              type="text"
              placeholder="Ex: cold-storage"
              value={tags}
              onChange={e => setTags(e.target.value)}
            />
          </div>

          {error && <p className="auth-error">{error}</p>}

          <button type="submit" className="btn-primary btn-accent" disabled={!canSubmit}>
            {loading ? 'Importando...' : 'Adicionar Watch-Only'}
          </button>
        </form>
      </div>
    </div>
  )
}

import { useState } from 'react'
import { importWallet } from '../services/walletApi'
import { CloseIcon } from './Icons'

export default function ImportWalletModal({ onImported, onClose }) {
  const [label, setLabel] = useState('')
  const [mnemonic, setMnemonic] = useState('')
  const [password, setPassword] = useState('')
  const [tags, setTags] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const words = mnemonic.trim().split(/\s+/).filter(Boolean)
  const wordCount = words.length
  const isValidWordCount = wordCount === 12 || wordCount === 24
  const canSubmit = label.trim() && isValidWordCount && password.length >= 6 && !loading

  async function handleSubmit(e) {
    e.preventDefault()
    if (!canSubmit) return
    setLoading(true)
    setError(null)
    try {
      const tagList = tags.split(',').map(t => t.trim()).filter(Boolean)
      const data = await importWallet(label.trim(), mnemonic.trim(), password, tagList)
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
            <h2>Importar Carteira</h2>
            <p className="modal-subtitle">Recupere uma carteira usando sua seed phrase BIP39</p>
          </div>
          <button type="button" className="btn-close" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="modal-warning">
          Digite sua seed phrase apenas em dispositivos confiáveis.
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="form-field">
            <label className="auth-label" htmlFor="imp-label">Nome da carteira</label>
            <input
              id="imp-label"
              className="input-text"
              type="text"
              placeholder="Ex: Carteira Principal"
              value={label}
              onChange={e => setLabel(e.target.value)}
              maxLength={60}
              autoFocus
              required
            />
          </div>

          <div className="form-field">
            <div className="send__label">
              <label className="auth-label" htmlFor="imp-mnemonic">Seed Phrase</label>
              <span
                style={{
                  fontSize: '0.74rem',
                  color: isValidWordCount
                    ? 'var(--success)'
                    : wordCount > 0
                      ? 'var(--error)'
                      : 'var(--text-tertiary)',
                }}
              >
                {wordCount > 0 ? `${wordCount} palavras${isValidWordCount ? ' ✓' : ''}` : '12 ou 24 palavras'}
              </span>
            </div>
            <textarea
              id="imp-mnemonic"
              className="input-text text-mono"
              placeholder="Cole suas 12 ou 24 palavras separadas por espaço..."
              value={mnemonic}
              onChange={e => setMnemonic(e.target.value)}
              rows={3}
              spellCheck={false}
              autoComplete="off"
              required
              style={{ resize: 'none', lineHeight: '1.5', fontSize: '0.88rem' }}
            />
          </div>

          <div className="form-field">
            <label className="auth-label" htmlFor="imp-password">Senha de criptografia</label>
            <input
              id="imp-password"
              className="input-text"
              type="password"
              placeholder="Mínimo 6 caracteres"
              value={password}
              onChange={e => setPassword(e.target.value)}
              minLength={6}
              required
            />
            <span className="form-hint">Necessária para autorizar envios de Bitcoin desta carteira.</span>
          </div>

          <div className="form-field">
            <label className="auth-label" htmlFor="imp-tags">Tags (opcional)</label>
            <input
              id="imp-tags"
              className="input-text"
              type="text"
              placeholder="Ex: backup, poupança"
              value={tags}
              onChange={e => setTags(e.target.value)}
            />
          </div>

          {error && <p className="auth-error">{error}</p>}

          <button type="submit" className="btn-primary btn-accent" disabled={!canSubmit}>
            {loading ? 'Importando...' : 'Importar Carteira'}
          </button>
        </form>
      </div>
    </div>
  )
}

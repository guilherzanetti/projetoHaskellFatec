import { useState, useEffect, useCallback } from 'react'
import { CopyIcon, CheckIcon, CloseIcon } from './Icons'

export default function MnemonicModal({ mnemonic, walletLabel, onClose }) {
  const [confirmed, setConfirmed] = useState(false)
  const [copied, setCopied] = useState(false)
  const [canClose, setCanClose] = useState(false)

  const words = mnemonic ? mnemonic.trim().split(/\s+/) : []

  useEffect(() => {
    const t = setTimeout(() => setCanClose(true), 4000)
    return () => clearTimeout(t)
  }, [])

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(mnemonic)
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }, [mnemonic])

  const handleClose = useCallback(() => {
    if (!confirmed) return
    onClose()
  }, [confirmed, onClose])

  useEffect(() => {
    const handler = e => { if (e.key === 'Escape' && confirmed && canClose) handleClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [confirmed, canClose, handleClose])

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal-content glass-panel" style={{ maxWidth: '520px' }}>
        <div className="modal-header">
          <div>
            <h2>Frase de Recuperação</h2>
            <p className="modal-subtitle">{walletLabel}</p>
          </div>
          {confirmed && canClose && (
            <button type="button" className="btn-close" onClick={handleClose} aria-label="Fechar">
              <CloseIcon size={16} />
            </button>
          )}
        </div>

        <div className="modal-warning modal-warning--error">
          <strong>Atenção:</strong> Esta é sua única chance de visualizar estas palavras. Quem tiver acesso a elas controla seus fundos.
        </div>

        <div className="mnemonic-grid">
          {words.map((word, i) => (
            <div key={i} className="mnemonic-word">
              <span>{i + 1}</span>
              <strong>{word}</strong>
            </div>
          ))}
        </div>

        <button
          type="button"
          className="btn-outline"
          onClick={handleCopy}
          style={{ width: '100%', borderColor: copied ? 'var(--success)' : undefined, color: copied ? 'var(--success)' : undefined }}
        >
          {copied ? <><CheckIcon size={15} /><span>Palavras copiadas</span></> : <><CopyIcon size={15} /><span>Copiar palavras</span></>}
        </button>

        <label style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', cursor: 'pointer', fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
          <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} style={{ marginTop: '0.2rem', accentColor: 'var(--accent)' }} />
          <span>Anotei as palavras em local seguro e entendo que não há como recuperá-las depois.</span>
        </label>

        <button type="button" className="btn-primary btn-accent" onClick={handleClose} disabled={!confirmed || !canClose} style={{ width: '100%' }}>
          {!canClose ? 'Aguarde um instante...' : !confirmed ? 'Confirme a anotação acima' : 'Concluir e Fechar'}
        </button>
      </div>
    </div>
  )
}

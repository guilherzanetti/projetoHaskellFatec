import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import {
  getBalance,
  getTransactions,
  getFeeEstimate,
  sendBitcoin,
  updateWalletTags,
  listNotes,
  createNote,
  deleteNote,
  listContacts,
} from '../services/walletApi'
import { useAuth } from '../contexts/AuthContext'
import {
  CopyIcon,
  CheckIcon,
  CloseIcon,
  TrashIcon,
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  ExternalLinkIcon,
  EyeIcon,
} from './Icons'
import { leatherFor, leatherStyle } from './leather'

function fmt8(n) { return n.toFixed(8) }

function fmtDate(ts) {
  if (!ts) return '—'
  return new Date(ts * 1000).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function truncAddr(a, n = 9) {
  if (!a || a.length < 20) return a
  return `${a.slice(0, n)}...${a.slice(-7)}`
}

function explorerTxUrl(network, txid) {
  return network === 'testnet'
    ? `https://blockstream.info/testnet/tx/${txid}`
    : `https://blockstream.info/tx/${txid}`
}

function txNetAmount(tx, address) {
  const inSum = tx.vin.reduce((s, v) => s + (v.prevout?.scriptpubkey_address === address ? v.prevout.value : 0), 0)
  const outSum = tx.vout.reduce((s, v) => s + (v.scriptpubkey_address === address ? v.value : 0), 0)
  return outSum - inSum
}

function OverviewTab({ wallet, btcPrice }) {
  const [qrSrc, setQrSrc] = useState('')
  const [balance, setBalance] = useState(null)
  const [error, setError] = useState(null)
  const [copied, setCopied] = useState(false)
  const [receiveAmount, setReceiveAmount] = useState('')

  const bip21Uri = receiveAmount ? `bitcoin:${wallet.address}?amount=${receiveAmount}` : wallet.address

  useEffect(() => {
    QRCode.toDataURL(bip21Uri, { width: 190, margin: 1, color: { dark: '#0B0B0E', light: '#FFFFFF' } })
      .then(setQrSrc)
      .catch(() => {})
  }, [bip21Uri])

  useEffect(() => {
    let cancelled = false
    const load = () => {
      getBalance(wallet.id)
        .then((data) => {
          if (!cancelled) {
            setBalance(data)
            setError(null)
          }
        })
        .catch((e) => {
          if (!cancelled) setError(e.message)
        })
    }
    load()
    const interval = setInterval(load, 60000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [wallet.id])

  const copy = useCallback(() => {
    navigator.clipboard.writeText(wallet.address)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }, [wallet.address])

  const onChainAvailable = balance ? balance.onChainAvailable !== false : true
  const brlValue = balance && onChainAvailable && btcPrice ? balance.onChainBtc * btcPrice : null

  return (
    <div className="tab-content">
      <div className="info-card">
        <span className="info-card__label">Saldo Bitcoin (On-chain)</span>
        {balance ? (
          <>
            {onChainAvailable ? (
              <>
                <div className="overview__btc">
                  {fmt8(balance.onChainBtc)} <span className="overview__unit">BTC</span>
                </div>
                {brlValue !== null && (
                  <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }} className="tabular">
                    ≈ R$ {brlValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                )}
              </>
            ) : (
              <div className="color-warning" style={{ fontSize: '0.88rem' }}>
                Consulta on-chain indisponível no momento
              </div>
            )}

            <div className="balance-split">
              <div className="balance-split__item">
                <span className="balance-split__label">On-chain (BTC)</span>
                <span className="balance-split__value text-mono">
                  {onChainAvailable ? `${fmt8(balance.onChainBtc)} BTC` : 'Indisponível'}
                </span>
              </div>
              <div className="balance-split__item">
                <span className="balance-split__label">Créditos P2P (Simulado)</span>
                <span className="balance-split__value text-mono" style={{ color: balance.offChainBtc > 0 ? 'var(--accent)' : undefined }}>
                  {fmt8(balance.offChainBtc)} BTC
                </span>
              </div>
            </div>
          </>
        ) : (
          <span style={{ color: 'var(--text-tertiary)', fontSize: '0.88rem' }}>Consultando blockchain...</span>
        )}
        {error && <p className="auth-error">{error}</p>}
      </div>

      <div className="overview__qr-wrap">
        {qrSrc ? (
          <div className="overview__qr-frame">
            <img src={qrSrc} alt="QR Code para receber Bitcoin" width={190} height={190} />
          </div>
        ) : (
          <div style={{ width: 190, height: 190, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-tertiary)' }}>
            Gerando QR...
          </div>
        )}
        <p className="overview__qr-hint">Escaneie para receber Bitcoin nesta carteira</p>
      </div>

      <div className="form-field">
        <label className="auth-label" htmlFor="receive-amount-input">Valor solicitado no QR Code (opcional)</label>
        <input
          id="receive-amount-input"
          className="input-text"
          type="number"
          step="0.0001"
          min="0"
          placeholder="0.001 BTC"
          value={receiveAmount}
          onChange={e => setReceiveAmount(e.target.value)}
        />
      </div>

      <div className="info-card">
        <span className="info-card__label">Endereço de recebimento</span>
        <div className="overview__address-row">
          <span className="mono overview__address">{wallet.address}</span>
          <button type="button" className={`btn-icon ${copied ? 'btn-icon--ok' : ''}`} onClick={copy}>
            {copied ? <><CheckIcon size={14} /><span>Copiado</span></> : <><CopyIcon size={14} /><span>Copiar</span></>}
          </button>
        </div>
      </div>
    </div>
  )
}

function SendTab({ wallet, user, network }) {
  const [recipient, setRecipient] = useState('')
  const [amountBtc, setAmountBtc] = useState('')
  const [feeSpeed, setFeeSpeed] = useState('normal')
  const [fees, setFees] = useState(null)
  const [contacts, setContacts] = useState([])
  const [sending, setSending] = useState(false)
  const [sendErr, setSendErr] = useState(null)
  const [txHash, setTxHash] = useState(null)
  const [confirm, setConfirm] = useState(false)
  const [password, setPassword] = useState('')
  const [otpCode, setOtpCode] = useState('')

  useEffect(() => {
    getFeeEstimate().then(setFees).catch(() => {})
    listContacts().then(setContacts).catch(() => {})
  }, [])

  if (wallet.watchOnly) {
    return (
      <div className="tab-content">
        <div className="modal-warning">
          Esta carteira está em modo <strong>Watch-Only</strong> e não possui chave privada para enviar transações.
        </div>
      </div>
    )
  }

  const feeRateSatVbyte = fees ? Math.ceil(fees[feeSpeed]) : 10
  const feeBtc = (feeRateSatVbyte * 226) / 1e8
  const amount = parseFloat(amountBtc) || 0
  const totalBtc = amount + feeBtc

  const isRecipientValid = recipient.trim().length >= 14
  const isAmountValid = amount > 0 && amount <= 21000000
  const canReview = isRecipientValid && isAmountValid && !sending
  const canConfirm = canReview && password.length >= 6

  function handleAmountChange(value) {
    if (value === '' || value === '0' || value === '0.') {
      setAmountBtc(value)
      return
    }
    if (/^\d*\.?\d{0,8}$/.test(value) && parseFloat(value) <= 21000000) {
      setAmountBtc(value)
    }
  }

  async function handleSend() {
    setSending(true)
    setSendErr(null)
    try {
      const res = await sendBitcoin(wallet.id, {
        recipient: recipient.trim(),
        amountBtc: amount,
        feeRateSatVbyte,
        password,
        otpCode: otpCode || undefined,
      })
      setTxHash(res.txHash)
      setConfirm(false)
    } catch (e) {
      setSendErr(e.message)
    } finally {
      setSending(false)
    }
  }

  if (txHash) {
    return (
      <div className="tab-content send--success">
        <div className="send__success-checkmark">
          <CheckIcon size={26} />
        </div>
        <h3>Transação Enviada!</h3>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
          Sua transação foi transmitida para a rede Bitcoin ({network}).
        </p>
        <div className="send__txhash-box">
          <span className="send__txhash-label">HASH DA TRANSAÇÃO</span>
          <span className="mono send__txhash">{txHash}</span>
          <a className="send__explorer-link" href={explorerTxUrl(network, txHash)} target="_blank" rel="noopener noreferrer">
            <span>Explorar na Blockchain</span>
            <ExternalLinkIcon size={14} />
          </a>
        </div>
        <button
          type="button"
          className="btn-primary"
          style={{ width: '100%' }}
          onClick={() => { setTxHash(null); setAmountBtc(''); setRecipient(''); setPassword(''); setOtpCode('') }}
        >
          Nova Transação
        </button>
      </div>
    )
  }

  return (
    <div className="tab-content">
      {confirm && (
        <div className="send__confirm-overlay">
          <div className="send__confirm-box">
            <div className="send__confirm-header">
              <div className="send__confirm-icon">₿</div>
              <h3>Confirmar Envio</h3>
              <p className="send__confirm-warn">
                Ação irreversível. Confira todos os dados antes de autorizar.
              </p>
            </div>

            <div className="send__confirm-details">
              <div className="send__confirm-detail-row">
                <span className="send__confirm-detail-label">Destino</span>
                <span className="mono send__confirm-detail-value" style={{ fontSize: '0.74rem', wordBreak: 'break-all' }}>{recipient}</span>
              </div>
              <div className="send__confirm-detail-row">
                <span className="send__confirm-detail-label">Valor</span>
                <span className="send__confirm-detail-value text-mono">{fmt8(amount)} BTC</span>
              </div>
              <div className="send__confirm-detail-row">
                <span className="send__confirm-detail-label">Taxa de rede</span>
                <span className="send__confirm-detail-value text-mono">
                  ~{fmt8(feeBtc)} BTC ({feeRateSatVbyte} sat/vB)
                </span>
              </div>
              <div className="send__confirm-detail-row send__confirm-detail-row--total">
                <span className="send__confirm-detail-label">Total estimado</span>
                <span className="send__confirm-detail-value text-mono" style={{ color: 'var(--accent)', fontWeight: 700 }}>
                  {fmt8(totalBtc)} BTC
                </span>
              </div>
            </div>

            <div className="send__confirm-auth">
              <label className="auth-label" htmlFor="send-confirm-pass">Autenticação</label>
              <input
                id="send-confirm-pass"
                className="input-text"
                type="password"
                placeholder="Senha da carteira / conta"
                value={password}
                onChange={e => setPassword(e.target.value)}
                autoFocus
              />
              {user?.totpEnabled && (
                <input
                  className="input-text"
                  type="text"
                  inputMode="numeric"
                  placeholder="Código 2FA (6 dígitos)"
                  value={otpCode}
                  onChange={e => setOtpCode(e.target.value.replace(/\D/g, ''))}
                  maxLength={6}
                />
              )}
            </div>

            {sendErr && <div className="auth-error">{sendErr}</div>}

            <div className="send__confirm-btns">
              <button type="button" className="btn-ghost" onClick={() => { setConfirm(false); setSendErr(null) }} disabled={sending}>
                Cancelar
              </button>
              <button type="button" className="btn-danger" onClick={handleSend} disabled={!canConfirm || sending}>
                {sending ? <><span className="send__spinner" /><span>Enviando...</span></> : 'Confirmar Envio'}
              </button>
            </div>
          </div>
        </div>
      )}

      {contacts.length > 0 && (
        <div className="send__field">
          <span className="send__label">Enviar para contato salvo</span>
          <div className="send__contacts-strip">
            {contacts.map(c => (
              <button
                key={c.id}
                type="button"
                className="contact-chip"
                onClick={() => setRecipient(c.address)}
                title={c.address}
              >
                <span className="contact-chip__dot">{c.name.charAt(0).toUpperCase()}</span>
                <span>{c.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="send__field">
        <label className="send__label" htmlFor="send-recipient">Endereço de destino</label>
        <div className="send__input-wrap">
          <input
            id="send-recipient"
            className={`wallet-form__input ${recipient && !isRecipientValid ? 'wallet-form__input--invalid' : ''} ${isRecipientValid ? 'wallet-form__input--valid' : ''}`}
            type="text"
            placeholder={network === 'testnet' ? 'tb1q... ou m.../n.../2...' : 'bc1q..., 1... ou 3...'}
            value={recipient}
            onChange={e => setRecipient(e.target.value)}
            spellCheck={false}
            autoComplete="off"
          />
          {isRecipientValid && (
            <span className="send__input-check">
              <CheckIcon size={16} />
            </span>
          )}
        </div>
      </div>

      <div className="send__field">
        <label className="send__label" htmlFor="send-amount">Quantidade</label>
        <div className="send__amount-input-row">
          <input
            id="send-amount"
            className="wallet-form__input send__amount-input"
            type="text"
            inputMode="decimal"
            placeholder="0.00000000"
            value={amountBtc}
            onChange={e => handleAmountChange(e.target.value)}
            autoComplete="off"
          />
          <span className="send__currency-badge">BTC</span>
        </div>
        <div className="send__presets">
          {['0.0005', '0.001', '0.01', '0.1'].map(val => (
            <button
              key={val}
              type="button"
              className={`send__preset-btn ${amountBtc === val ? 'send__preset-btn--active' : ''}`}
              onClick={() => setAmountBtc(val)}
            >
              {val}
            </button>
          ))}
        </div>
      </div>

      <div className="send__field">
        <span className="send__label">Velocidade da confirmação</span>
        <div className="send__fee-options">
          {[
            { label: 'Rápida', sub: '~10 min', key: 'fast' },
            { label: 'Normal', sub: '~1 hora', key: 'normal' },
            { label: 'Econômica', sub: '~24h', key: 'slow' },
          ].map(({ label, sub, key }) => (
            <label key={key} className={`fee-option ${feeSpeed === key ? 'fee-option--active' : ''}`}>
              <input type="radio" name="fee-speed" value={key} checked={feeSpeed === key} onChange={() => setFeeSpeed(key)} className="fee-option__radio" />
              <span className="fee-option__label">{label}</span>
              <span className="fee-option__sub">{sub}</span>
              {fees && <span className="fee-option__rate">{Math.ceil(fees[key])} sat/vB</span>}
            </label>
          ))}
        </div>
      </div>

      {amount > 0 && (
        <div className="send__summary">
          <div className="send__summary-row">
            <span>Valor do envio</span>
            <span className="mono">{fmt8(amount)} BTC</span>
          </div>
          <div className="send__summary-row">
            <span>Taxa estimada ({feeRateSatVbyte} sat/vB)</span>
            <span className="mono">~{fmt8(feeBtc)} BTC</span>
          </div>
          <div className="send__summary-row send__summary-row--total">
            <span>Total</span>
            <span className="mono">{fmt8(totalBtc)} BTC</span>
          </div>
        </div>
      )}

      <button
        type="button"
        className="btn-primary btn-accent"
        style={{ width: '100%' }}
        disabled={!canReview}
        onClick={() => { setSendErr(null); setPassword(''); setOtpCode(''); setConfirm(true) }}
      >
        {!isRecipientValid && !isAmountValid ? 'Preencha endereço e valor'
          : !isRecipientValid ? 'Informe um endereço válido'
            : !isAmountValid ? 'Informe a quantidade'
              : 'Revisar Envio'}
      </button>
    </div>
  )
}

function HistoryTab({ wallet, network }) {
  const [txs, setTxs] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [noteTxId, setNoteTxId] = useState(null)
  const [noteContent, setNoteContent] = useState('')
  const [notes, setNotes] = useState({})

  useEffect(() => {
    let cancelled = false
    Promise.all([
      getTransactions(wallet.id),
      listNotes().catch(() => []),
    ])
      .then(([txData, noteList]) => {
        if (cancelled) return
        setTxs(txData)
        const mapped = {}
        for (const n of noteList) {
          mapped[n.txId] = n
        }
        setNotes(mapped)
      })
      .catch(e => {
        if (!cancelled) setError(e.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [wallet.id])

  async function handleAddNote(e) {
    e.preventDefault()
    if (!noteContent.trim() || !noteTxId) return
    try {
      const saved = await createNote(noteTxId, noteContent.trim())
      setNotes(prev => ({ ...prev, [noteTxId]: saved }))
      setNoteTxId(null)
      setNoteContent('')
    } catch {
      // ignore
    }
  }

  async function handleDeleteNote(txid, noteId) {
    try {
      await deleteNote(noteId)
      setNotes(prev => {
        const next = { ...prev }
        delete next[txid]
        return next
      })
    } catch {
      // ignore
    }
  }

  if (loading) return <div className="history__loading">Carregando extrato...</div>
  if (error) return <div className="auth-error">{error}</div>
  if (!txs || txs.length === 0) return <div className="history__empty">Nenhuma movimentação encontrada nesta carteira.</div>

  return (
    <div className="tab-content">
      <div className="section-header">
        <span className="info-card__label">{txs.length} {txs.length === 1 ? 'movimentação' : 'movimentações'}</span>
      </div>

      <div className="statement-list">
        {txs.map(tx => {
          const net = txNetAmount(tx, wallet.address)
          const recv = net >= 0
          const btc = Math.abs(net) / 1e8
          const note = notes[tx.txid]
          return (
            <div key={tx.txid} className="statement-row">
              <div className={`statement-row__icon ${recv ? 'statement-row__icon--in' : 'statement-row__icon--out'}`}>
                {recv ? <ArrowDownLeftIcon size={18} /> : <ArrowUpRightIcon size={18} />}
              </div>

              <div className="statement-row__body">
                <div className="statement-row__title">
                  {recv ? 'Recebido' : 'Enviado'}
                </div>
                <div className="statement-row__meta">
                  <span>{fmtDate(tx.status?.block_time)}</span>
                  {!tx.status?.confirmed && <span className="badge-pill badge-pill--warning">Pendente</span>}
                </div>

                {note && (
                  <div>
                    <span className="tx-note-pill">
                      <span>{note.content}</span>
                      <button type="button" onClick={() => handleDeleteNote(tx.txid, note.id)} aria-label="Excluir nota">
                        <CloseIcon size={11} />
                      </button>
                    </span>
                  </div>
                )}

                {!note && noteTxId !== tx.txid && (
                  <div>
                    <button
                      type="button"
                      style={{ fontSize: '0.72rem', color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', padding: 0, marginTop: '0.15rem' }}
                      onClick={() => setNoteTxId(tx.txid)}
                    >
                      + Adicionar nota
                    </button>
                  </div>
                )}

                {noteTxId === tx.txid && (
                  <form onSubmit={handleAddNote} style={{ display: 'flex', gap: '0.3rem', marginTop: '0.35rem' }}>
                    <input
                      className="input-text"
                      style={{ minHeight: '34px', padding: '0.35rem 0.65rem', fontSize: '0.78rem' }}
                      placeholder="Escreva uma nota..."
                      value={noteContent}
                      onChange={e => setNoteContent(e.target.value)}
                      autoFocus
                    />
                    <button type="submit" className="btn-primary" style={{ minHeight: '34px', padding: '0 0.7rem', fontSize: '0.75rem' }}>Salvar</button>
                    <button type="button" className="btn-icon" onClick={() => setNoteTxId(null)}><CloseIcon size={13} /></button>
                  </form>
                )}
              </div>

              <div className="statement-row__right">
                <span className={`statement-row__amount ${recv ? 'color-success' : ''}`}>
                  {recv ? '+' : '-'}{fmt8(btc)}
                </span>
                <a
                  href={explorerTxUrl(network, tx.txid)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-icon"
                  style={{ padding: '0.2rem 0.45rem', fontSize: '0.7rem' }}
                  title="Abrir no Blockstream"
                >
                  <span>TX</span>
                  <ExternalLinkIcon size={11} />
                </a>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function TagsTab({ wallet, onUpdate }) {
  const [tags, setTags] = useState(wallet.tags || [])
  const [newTag, setNewTag] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedOk, setSavedOk] = useState(false)

  function addTag() {
    const clean = newTag.trim()
    if (!clean || tags.includes(clean)) return
    setTags(prev => [...prev, clean])
    setNewTag('')
    setSavedOk(false)
  }

  async function handleSave() {
    setSaving(true)
    setSavedOk(false)
    try {
      const updated = await updateWalletTags(wallet.id, tags)
      onUpdate(updated)
      setSavedOk(true)
    } catch {
      // ignore
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="tab-content">
      <div className="info-card">
        <span className="info-card__label">Tags da carteira</span>
        {tags.length === 0 ? (
          <p style={{ fontSize: '0.84rem', color: 'var(--text-tertiary)' }}>Nenhuma tag adicionada ainda.</p>
        ) : (
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {tags.map(tag => (
              <span key={tag} className="tx-note-pill" style={{ background: 'var(--accent-dim)', color: 'var(--accent)', fontSize: '0.8rem', padding: '0.3rem 0.65rem' }}>
                <span>{tag}</span>
                <button type="button" onClick={() => { setTags(prev => prev.filter(t => t !== tag)); setSavedOk(false) }} aria-label={`Remover tag ${tag}`}>
                  <CloseIcon size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <input
          className="input-text"
          placeholder="Ex: poupança, reserva..."
          value={newTag}
          onChange={e => setNewTag(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addTag())}
        />
        <button type="button" className="btn-outline" onClick={addTag}>Adicionar</button>
      </div>

      {savedOk && <p className="auth-success">Tags atualizadas com sucesso!</p>}

      <button type="button" className="btn-primary" onClick={handleSave} disabled={saving}>
        {saving ? 'Salvando...' : 'Salvar Tags'}
      </button>
    </div>
  )
}

const TABS = [
  { id: 'overview', label: 'Receber' },
  { id: 'send',     label: 'Enviar' },
  { id: 'history',  label: 'Extrato' },
  { id: 'tags',     label: 'Tags' },
]

export default function WalletDrawer({ wallet, initialTab = 'overview', onClose, onDelete, onUpdate, btcPrice }) {
  const { user, network } = useAuth()
  const [tab, setTab] = useState(initialTab)
  const [deleting, setDel] = useState(false)
  const backdropRef = useRef(null)

  useEffect(() => {
    const h = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  return createPortal(
    <div className="drawer-overlay" ref={backdropRef} onClick={e => { if (e.target === backdropRef.current) onClose() }}>
      <aside className="drawer-panel glass-panel" role="dialog" aria-modal="true" aria-label={`Detalhes da carteira ${wallet.label}`}>
        <div className="drawer__handle" />
        <div className="drawer__header">
          <div className="drawer__header-left">
            <div
              className="leather-swatch leather-swatch--lg"
              style={leatherStyle(leatherFor(wallet.id))}
              aria-hidden="true"
            >
              {wallet.watchOnly ? <EyeIcon size={14} /> : '₿'}
            </div>
            <div style={{ minWidth: 0 }}>
              <h2 className="drawer__title serif">{wallet.label}</h2>
              <span className="drawer__address mono">{truncAddr(wallet.address)}</span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
            <button
              type="button"
              className="btn-icon btn-icon--circle"
              style={{ color: 'var(--error)' }}
              onClick={async () => {
                if (!window.confirm(`Tem certeza que deseja excluir "${wallet.label}"?`)) return
                setDel(true)
                try { await onDelete(wallet.id) } catch { setDel(false) }
              }}
              disabled={deleting}
              title="Excluir carteira"
              aria-label="Excluir carteira"
            >
              <TrashIcon size={15} />
            </button>
            <button type="button" className="btn-close" onClick={onClose} aria-label="Fechar">
              <CloseIcon size={16} />
            </button>
          </div>
        </div>

        <div className="drawer__segmented" role="tablist">
          {TABS.map(t => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`nav__tab ${tab === t.id ? 'nav__tab--active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="drawer__body">
          {tab === 'overview' && <OverviewTab wallet={wallet} btcPrice={btcPrice} />}
          {tab === 'send'     && <SendTab wallet={wallet} user={user} network={network} />}
          {tab === 'history'  && <HistoryTab wallet={wallet} network={network} />}
          {tab === 'tags'     && <TagsTab wallet={wallet} onUpdate={onUpdate} />}
        </div>
      </aside>
    </div>,
    document.body
  )
}

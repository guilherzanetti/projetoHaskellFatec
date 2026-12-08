import { useState, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { sendTransfer, listTransfers } from '../services/walletApi'
import { ArrowDownLeftIcon, ArrowUpRightIcon } from '../components/Icons'

const SAT_PRESETS = [
  { label: '10k', value: '10000' },
  { label: '50k', value: '50000' },
  { label: '100k', value: '100000' },
  { label: '500k', value: '500000' },
]

export default function TransferPage() {
  const { user } = useAuth()
  const [email, setEmail] = useState('')
  const [amountSats, setAmountSats] = useState('')
  const [password, setPassword] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)
  const [transfers, setTransfers] = useState([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    listTransfers()
      .then(data => { setTransfers(data); setLoaded(true) })
      .catch(() => setLoaded(true))
  }, [])

  const satsToBtc = (sats) => (sats / 1e8).toFixed(8)

  async function handleSubmit(e) {
    e.preventDefault()
    if (!email.trim() || !amountSats || !password) return
    setLoading(true)
    setError(null)
    setSuccess(null)
    try {
      const res = await sendTransfer(email.trim(), parseInt(amountSats, 10), password, otpCode || undefined)
      setSuccess(`Transferência de ${satsToBtc(res.amountSats)} BTC para ${res.toUser} concluída!`)
      setEmail('')
      setAmountSats('')
      setPassword('')
      setOtpCode('')
      const updated = await listTransfers()
      setTransfers(updated)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <h1 className="page-header__title">Transferência P2P</h1>
            <span className="badge-pill badge-pill--accent">Créditos Simulados</span>
          </div>
          <p className="page-header__subtitle">
            Envie créditos P2P off-chain instantaneamente e sem taxas para outros usuários da plataforma. Separado do seu saldo Bitcoin on-chain.
          </p>
        </div>
      </div>

      <div className="p2p-layout">
        <form onSubmit={handleSubmit} className="panel-card glass-panel">
          <h2 style={{ fontSize: '1.05rem' }}>Nova Transferência</h2>

          <div className="form-field">
            <label className="auth-label" htmlFor="p2p-email">Email do destinatário</label>
            <input
              id="p2p-email"
              className="input-text"
              type="email"
              placeholder="destinatario@email.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="form-field">
            <div className="send__label">
              <label className="auth-label" htmlFor="p2p-amount">Valor (satoshis)</label>
              <span className="text-mono" style={{ fontSize: '0.76rem', color: 'var(--accent)' }}>
                {amountSats ? `${satsToBtc(parseInt(amountSats, 10) || 0)} BTC` : '0.00000000 BTC'}
              </span>
            </div>
            <input
              id="p2p-amount"
              className="input-text text-mono"
              type="number"
              min="1"
              step="1"
              placeholder="100000"
              value={amountSats}
              onChange={e => setAmountSats(e.target.value)}
              required
            />
            <div className="send__presets">
              {SAT_PRESETS.map(p => (
                <button
                  key={p.value}
                  type="button"
                  className={`send__preset-btn ${amountSats === p.value ? 'send__preset-btn--active' : ''}`}
                  onClick={() => setAmountSats(p.value)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="form-field">
            <label className="auth-label" htmlFor="p2p-password">Senha da conta</label>
            <input
              id="p2p-password"
              className="input-text"
              type="password"
              placeholder="Confirme sua senha"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />
          </div>

          {user?.totpEnabled && (
            <div className="form-field">
              <label className="auth-label" htmlFor="p2p-otp">Código 2FA</label>
              <input
                id="p2p-otp"
                className="input-text text-mono"
                type="text"
                inputMode="numeric"
                placeholder="000000"
                value={otpCode}
                onChange={e => setOtpCode(e.target.value.replace(/\D/g, ''))}
                maxLength={6}
              />
            </div>
          )}

          {error && <p className="auth-error">{error}</p>}
          {success && <p className="auth-success">{success}</p>}

          <button type="submit" className="btn-primary btn-accent" disabled={loading} style={{ width: '100%' }}>
            {loading ? 'Enviando...' : 'Enviar Transferência'}
          </button>
        </form>

        <section style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div className="section-header">
            <h2 className="section-header__title">Extrato P2P</h2>
            {loaded && <span className="badge-pill">{transfers.length}</span>}
          </div>

          {!loaded ? (
            <div className="panel-card glass-panel history__loading">Carregando extrato...</div>
          ) : transfers.length === 0 ? (
            <div className="panel-card glass-panel history__empty">
              Nenhuma transferência P2P realizada ainda.
            </div>
          ) : (
            <div className="statement-list">
              {transfers.map(t => {
                const isSender = t.fromUser === user?.email
                return (
                  <div key={t.id} className="statement-row">
                    <div className={`statement-row__icon ${isSender ? 'statement-row__icon--out' : 'statement-row__icon--in'}`}>
                      {isSender ? <ArrowUpRightIcon size={18} /> : <ArrowDownLeftIcon size={18} />}
                    </div>

                    <div className="statement-row__body">
                      <div className="statement-row__title">
                        {isSender ? t.toUser : t.fromUser}
                      </div>
                      <div className="statement-row__meta">
                        <span>{isSender ? 'Enviado' : 'Recebido'}</span>
                        {t.createdAt && (
                          <span>· {new Date(t.createdAt).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                        )}
                      </div>
                    </div>

                    <div className="statement-row__right">
                      <span className={`statement-row__amount ${isSender ? '' : 'color-success'}`}>
                        {isSender ? '-' : '+'}{satsToBtc(t.amountSats)}
                      </span>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }} className="tabular">
                        {t.amountSats.toLocaleString('pt-BR')} sats
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

import { useState, useEffect, useCallback } from 'react'
import { getBalance } from '../services/walletApi'
import { CopyIcon, CheckIcon, EyeIcon } from './Icons'

function truncate(addr) {
  if (!addr || addr.length < 20) return addr
  return `${addr.slice(0, 8)}...${addr.slice(-6)}`
}

export default function WalletCard({ wallet, btcPrice, hideBalances, displayCurrency, onOpen }) {
  const [balance, setBalance] = useState(null)
  const [error, setError] = useState(null)
  const [copied, setCopied] = useState(false)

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

  const handleCopy = useCallback((e) => {
    e.stopPropagation()
    navigator.clipboard.writeText(wallet.address)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }, [wallet.address])

  const onChainAvailable = balance ? balance.onChainAvailable !== false : true
  const brlValue = balance && onChainAvailable && btcPrice ? balance.onChainBtc * btcPrice : null
  const showBrlPrimary = displayCurrency === 'BRL' && brlValue !== null

  return (
    <article className="wallet-card glass-panel" onClick={onOpen} role="button" tabIndex={0} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && onOpen()}>
      <div className="wallet-card__header">
        <div className="wallet-card__identity">
          <div className={`wallet-card__icon ${wallet.watchOnly ? 'wallet-card__icon--watch' : ''}`}>
            {wallet.watchOnly ? <EyeIcon size={17} /> : '₿'}
          </div>
          <div style={{ minWidth: 0 }}>
            <h3 className="wallet-card__title">{wallet.label}</h3>
            <span className="wallet-card__subtitle">
              {wallet.watchOnly ? 'Somente visualização' : 'Carteira Bitcoin'}
            </span>
          </div>
        </div>

        <span className={`badge-pill ${wallet.watchOnly ? 'badge-pill--warning' : 'badge-pill--accent'}`}>
          {wallet.watchOnly ? 'Watch' : 'BTC'}
        </span>
      </div>

      <div className="wallet-card__balance-wrap">
        <div className="wallet-card__balance">
          {!balance ? (
            <span style={{ fontSize: '0.95rem', color: 'var(--text-tertiary)', fontWeight: 400 }}>
              Atualizando saldo...
            </span>
          ) : !onChainAvailable ? (
            <span style={{ fontSize: '0.92rem', color: 'var(--warning)', fontWeight: 500 }}>
              Saldo indisponível
            </span>
          ) : hideBalances ? (
            <span>••••••</span>
          ) : showBrlPrimary ? (
            <span>
              R$ {brlValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          ) : (
            <>
              <span>{balance.onChainBtc.toFixed(8)}</span>
              <span className="wallet-card__currency">BTC</span>
            </>
          )}
        </div>

        {balance && onChainAvailable && !hideBalances && (
          <div className="wallet-card__fiat">
            {showBrlPrimary
              ? `${balance.onChainBtc.toFixed(8)} BTC`
              : brlValue !== null
                ? `≈ R$ ${brlValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                : 'On-chain confirmado'}
          </div>
        )}

        {balance && balance.offChainBtc > 0 && (
          <div style={{ marginTop: '0.15rem' }}>
            <span className="badge-pill badge-pill--accent" style={{ textTransform: 'none', fontWeight: 500 }}>
              P2P simulado: {hideBalances ? '••••' : `${balance.offChainBtc.toFixed(8)} BTC`}
            </span>
          </div>
        )}
      </div>

      {wallet.tags && wallet.tags.length > 0 && (
        <div className="wallet-card__tags">
          {wallet.tags.map(tag => (
            <span key={tag} className="wallet-card__tag">{tag}</span>
          ))}
        </div>
      )}

      {error && <p className="color-error" style={{ fontSize: '0.78rem' }}>{error}</p>}

      <div className="wallet-card__footer">
        <button type="button" className="wallet-card__address-btn" onClick={handleCopy} title="Copiar endereço">
          {copied ? (
            <>
              <CheckIcon size={13} />
              <span className="color-success">Copiado</span>
            </>
          ) : (
            <>
              <span>{truncate(wallet.address)}</span>
              <CopyIcon size={13} />
            </>
          )}
        </button>

        <div className="wallet-card__status">
          <span className={`status-dot ${onChainAvailable ? '' : 'status-dot--warn'}`} />
          <span>{onChainAvailable ? 'Ativa' : 'Offline'}</span>
        </div>
      </div>
    </article>
  )
}

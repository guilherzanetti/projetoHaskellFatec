import { useState, useCallback } from 'react'
import { CopyIcon, CheckIcon } from './Icons'
import { leatherFor, leatherStyle } from './leather'

function truncate(addr) {
  if (!addr || addr.length < 20) return addr
  return `${addr.slice(0, 8)}...${addr.slice(-6)}`
}

export default function LeatherWallet({
  wallet,
  balance,
  btcPrice,
  hideBalances,
  displayCurrency,
  onOpen,
  variant = 'full',
  tabIndex = 0,
  ariaHidden = false,
}) {
  const [copied, setCopied] = useState(false)

  const handleCopy = useCallback((e) => {
    e.stopPropagation()
    navigator.clipboard.writeText(wallet.address)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }, [wallet.address])

  const balData = balance?.data || null
  const balError = balance?.error || null
  const onChainAvailable = balData ? balData.onChainAvailable !== false : true
  const brlValue = balData && onChainAvailable && btcPrice ? balData.onChainBtc * btcPrice : null
  const showBrlPrimary = displayCurrency === 'BRL' && brlValue !== null
  const leather = leatherFor(wallet.id)

  const handleKeyDown = (e) => {
    if (!onOpen || ariaHidden) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onOpen()
    }
  }

  return (
    <article
      className={`leather leather--${variant}`}
      style={leatherStyle(leather)}
      role={ariaHidden ? undefined : 'button'}
      tabIndex={ariaHidden ? -1 : tabIndex}
      aria-hidden={ariaHidden || undefined}
      aria-label={ariaHidden ? undefined : `Abrir carteira ${wallet.label}`}
      onClick={onOpen}
      onKeyDown={handleKeyDown}
    >
      <div className="leather__stitch" aria-hidden="true" />
      <span className="leather__mark" aria-hidden="true">₿</span>

      <header className="leather__head">
        <h3 className="leather__label">{wallet.label}</h3>
        {wallet.watchOnly && <span className="leather__stamp">Só visualização</span>}
      </header>

      <div className="leather__balance serif">
        {!balData ? (
          <span className="leather__balance-muted">
            {balError ? 'Erro ao atualizar' : 'Atualizando saldo...'}
          </span>
        ) : !onChainAvailable ? (
          <span className="leather__balance-muted">Saldo indisponível</span>
        ) : hideBalances ? (
          <span>••••••</span>
        ) : showBrlPrimary ? (
          <span>
            R$ {brlValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        ) : (
          <>
            <span>{balData.onChainBtc.toFixed(8)}</span>
            <span className="leather__unit">BTC</span>
          </>
        )}
      </div>

      <div className="leather__sub">
        {balData && onChainAvailable && !hideBalances ? (
          <span>
            {showBrlPrimary
              ? `${balData.onChainBtc.toFixed(8)} BTC`
              : brlValue !== null
                ? `≈ R$ ${brlValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                : 'On-chain confirmado'}
            {balData.offChainBtc > 0 && ` · P2P ${balData.offChainBtc.toFixed(8)} BTC`}
          </span>
        ) : balData && balData.offChainBtc > 0 && hideBalances ? (
          <span>P2P: ••••</span>
        ) : (
          <span>{wallet.watchOnly ? 'Observação na rede' : 'Couro ' + leather.name}</span>
        )}
      </div>

      {variant !== 'compact' && (
        <footer className="leather__foot">
          <button
            type="button"
            className="leather__addr mono"
            onClick={handleCopy}
            tabIndex={ariaHidden ? -1 : 0}
            title="Copiar endereço"
          >
            {copied ? (
              <>
                <CheckIcon size={12} />
                <span>Copiado</span>
              </>
            ) : (
              <>
                <span>{truncate(wallet.address)}</span>
                <CopyIcon size={12} />
              </>
            )}
          </button>

          {wallet.tags && wallet.tags.length > 0 && (
            <span className="leather__tags" title={wallet.tags.join(', ')}>
              {wallet.tags.slice(0, 2).map(t => `· ${t}`).join(' ')}
            </span>
          )}
        </footer>
      )}

      <div className="leather__strap" aria-hidden="true">
        <span className="leather__snap" />
      </div>
    </article>
  )
}

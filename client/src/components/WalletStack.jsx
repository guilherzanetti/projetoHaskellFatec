import { useRef } from 'react'
import LeatherWallet from './LeatherWallet'

export default function WalletStack({
  wallets,
  selectedId,
  onSelect,
  onOpen,
  balances,
  fiatPrice,
  fiatCurrency,
  hideBalances,
  displayCurrency,
}) {
  const swipeStartX = useRef(null)

  if (!wallets || wallets.length === 0) return null

  const activeIdx = Math.max(0, wallets.findIndex(w => w.id === selectedId))
  const total = wallets.length
  const visibleCount = Math.min(3, total)

  // Stack order: back-most first, active last (front-most)
  const layers = []
  for (let offset = visibleCount - 1; offset >= 0; offset--) {
    const idx = (activeIdx + offset) % total
    layers.push({ wallet: wallets[idx], offset })
  }

  const goPrev = () => {
    const prevIdx = (activeIdx - 1 + total) % total
    onSelect(wallets[prevIdx].id)
  }

  const goNext = () => {
    const nextIdx = (activeIdx + 1) % total
    onSelect(wallets[nextIdx].id)
  }

  const handleKeyDown = (e) => {
    if (total <= 1) return
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      goPrev()
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      goNext()
    }
  }

  const handlePointerDown = (e) => {
    if (total <= 1) return
    swipeStartX.current = e.clientX
  }

  const handlePointerUp = (e) => {
    if (swipeStartX.current === null || total <= 1) return
    const delta = e.clientX - swipeStartX.current
    swipeStartX.current = null
    if (Math.abs(delta) > 40) {
      if (delta < 0) goNext()
      else goPrev()
    }
  }

  return (
    <div
      className="wallet-stack"
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => { swipeStartX.current = null }}
    >
      <div className={`wallet-stack__deck wallet-stack__deck--${visibleCount}`}>
        {layers.map(({ wallet, offset }) => {
          const isFront = offset === 0
          return (
            <div
              key={wallet.id}
              className={`wallet-stack__layer wallet-stack__layer--${offset}`}
              style={{ zIndex: visibleCount - offset }}
            >
              <LeatherWallet
                wallet={wallet}
                balance={balances[wallet.id]}
                fiatPrice={fiatPrice}
                fiatCurrency={fiatCurrency}
                hideBalances={hideBalances}
                displayCurrency={displayCurrency}
                onOpen={isFront ? () => onOpen(wallet) : () => onSelect(wallet.id)}
                tabIndex={isFront ? 0 : -1}
                ariaHidden={!isFront}
              />
            </div>
          )
        })}
      </div>

      {total > 1 && (
        <div className="wallet-stack__nav">
          <button
            type="button"
            className="wallet-stack__arrow"
            onClick={goPrev}
            aria-label="Carteira anterior"
          >
            ‹
          </button>

          <div className="wallet-stack__dots" role="tablist" aria-label="Selecionar carteira">
            {wallets.map((w, idx) => (
              <button
                key={w.id}
                type="button"
                role="tab"
                aria-selected={idx === activeIdx}
                aria-label={w.label}
                className={`wallet-stack__dot ${idx === activeIdx ? 'wallet-stack__dot--active' : ''}`}
                onClick={() => onSelect(w.id)}
              />
            ))}
          </div>

          <button
            type="button"
            className="wallet-stack__arrow"
            onClick={goNext}
            aria-label="Próxima carteira"
          >
            ›
          </button>
        </div>
      )}
    </div>
  )
}

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useWalletBalances } from '../hooks/useWalletBalances'
import WalletStack from '../components/WalletStack'
import BtcPriceChart from '../components/BtcPriceChart'
import WalletDrawer from '../components/WalletDrawer'
import CreateWalletModal from '../components/CreateWalletModal'
import MnemonicModal from '../components/MnemonicModal'
import ImportWalletModal from '../components/ImportWalletModal'
import ImportWatchOnlyModal from '../components/ImportWatchOnlyModal'
import { leatherFor, leatherStyle } from '../components/leather'
import { FIAT_CURRENCIES, formatFiat, getUnitPrice } from '../utils/currency'
import {
  listWallets,
  deleteWallet,
  getConsolidated,
  getPrice,
} from '../services/walletApi'
import {
  ArrowUpRightIcon,
  ArrowDownLeftIcon,
  TransferIcon,
  PlusIcon,
  EyeIcon,
  EyeOffIcon,
  DownloadIcon,
} from '../components/Icons'

function truncAddr(addr) {
  if (!addr || addr.length < 18) return addr
  return `${addr.slice(0, 7)}...${addr.slice(-5)}`
}

export default function WalletPage({ onNavigate }) {
  const { user } = useAuth()
  const [wallets, setWallets] = useState([])
  const [loadingList, setLoadingList] = useState(true)
  const [listError, setListError] = useState(null)

  const [modal, setModal] = useState(null) // 'create' | 'import' | 'watch' | null
  const [mnemonicData, setMnemonicData] = useState(null)
  const [drawerState, setDrawerState] = useState(null) // { wallet, initialTab }

  const [consolidated, setConsolidated] = useState(null)
  const [prices, setPrices] = useState(null)
  const [activeTag, setActiveTag] = useState('ALL')
  const [selectedId, setSelectedId] = useState(null)

  const [hideBalances, setHideBalances] = useState(() => localStorage.getItem('hw_hide_balances') === '1')
  const [fiatCurrency, setFiatCurrency] = useState(() => {
    const saved = localStorage.getItem('hw_fiat_currency')
    return FIAT_CURRENCIES.includes(saved) ? saved : 'BRL'
  })
  const [displayCurrency, setDisplayCurrency] = useState(() => {
    const saved = localStorage.getItem('hw_currency')
    return (saved === 'BTC' || FIAT_CURRENCIES.includes(saved)) ? saved : 'BRL'
  })

  const { balances } = useWalletBalances(wallets)

  const toggleHideBalances = () => {
    setHideBalances(prev => {
      const next = !prev
      localStorage.setItem('hw_hide_balances', next ? '1' : '0')
      return next
    })
  }

  const switchCurrency = (curr) => {
    setDisplayCurrency(curr)
    localStorage.setItem('hw_currency', curr)
    if (FIAT_CURRENCIES.includes(curr)) {
      setFiatCurrency(curr)
      localStorage.setItem('hw_fiat_currency', curr)
    }
  }

  const refreshSummary = useCallback(() => {
    getConsolidated().then(setConsolidated).catch(() => {})
    getPrice().then(setPrices).catch(() => {})
  }, [])

  useEffect(() => {
    listWallets()
      .then(setWallets)
      .catch(e => setListError(e.message))
      .finally(() => setLoadingList(false))
    refreshSummary()
    const id = setInterval(refreshSummary, 60000)
    return () => clearInterval(id)
  }, [refreshSummary])

  const handleCreatedOrImported = useCallback((data) => {
    setWallets(prev => [data.wallet, ...prev])
    setSelectedId(data.wallet.id)
    setMnemonicData({ mnemonic: data.mnemonic, walletLabel: data.wallet.label })
    setModal(null)
    refreshSummary()
  }, [refreshSummary])

  const handleWatchImported = useCallback((wallet) => {
    setWallets(prev => [wallet, ...prev])
    setSelectedId(wallet.id)
    setModal(null)
    refreshSummary()
  }, [refreshSummary])

  const handleDelete = useCallback(async (id) => {
    await deleteWallet(id)
    setWallets(prev => prev.filter(w => w.id !== id))
    setDrawerState(null)
    refreshSummary()
  }, [refreshSummary])

  const allTags = useMemo(() => {
    const set = new Set()
    wallets.forEach(w => (w.tags || []).forEach(t => set.add(t)))
    return Array.from(set)
  }, [wallets])

  const filteredWallets = useMemo(() => {
    if (activeTag === 'ALL') return wallets
    return wallets.filter(w => (w.tags || []).includes(activeTag))
  }, [wallets, activeTag])

  const selectedWallet = useMemo(
    () => filteredWallets.find(w => w.id === selectedId) || filteredWallets[0] || null,
    [filteredWallets, selectedId]
  )

  const receiveWallet = selectedWallet || wallets[0] || null
  const spendableWallet = (selectedWallet && !selectedWallet.watchOnly)
    ? selectedWallet
    : (wallets.find(w => !w.watchOnly) || null)

  const displayName = user?.username || user?.email?.split('@')[0] || 'você'
  const allUnavailable = consolidated && consolidated.wallets > 0 && consolidated.unavailableWallets === consolidated.wallets
  const totalBtc = consolidated ? consolidated.totalBtc : 0
  const unitPrice = getUnitPrice(prices, fiatCurrency)
  const brlPrice = getUnitPrice(prices, 'BRL')
  const totalFiat = consolidated && unitPrice && !allUnavailable ? totalBtc * unitPrice : null
  const showFiatPrimary = displayCurrency !== 'BTC' && totalFiat !== null

  function formatRowBalance(walletId) {
    const b = balances[walletId]?.data
    if (!b) return '—'
    if (b.onChainAvailable === false) return 'Indisponível'
    if (hideBalances) return '••••••'
    if (displayCurrency !== 'BTC' && unitPrice) {
      return formatFiat(b.onChainBtc * unitPrice, fiatCurrency)
    }
    return `${b.onChainBtc.toFixed(8)} BTC`
  }

  return (
    <div className="dashboard">
      <div className="dashboard__greeting-row">
        <div>
          <h1 className="dashboard__greeting serif">Olá, {displayName}</h1>
          <p className="dashboard__subgreeting">Suas carteiras Bitcoin</p>
        </div>

        {unitPrice && (
          <div className="price-ticker" title="Cotação atual via CoinGecko (atualiza a cada 1 min)">
            <span className="price-ticker__label">1 BTC</span>
            <span className="price-ticker__value tabular">
              {formatFiat(unitPrice, fiatCurrency)}
            </span>
          </div>
        )}
      </div>

      {/* ── Typographic Balance Summary (no card) ───────────── */}
      <section className="summary" aria-label="Saldo consolidado e ações rápidas">
        <div className="summary__top">
          <div className="summary__label-group">
            <span className="summary__label">
              Saldo total
              {consolidated && ` · ${consolidated.wallets} ${consolidated.wallets === 1 ? 'carteira' : 'carteiras'}`}
            </span>
          </div>

          <div className="summary__controls">
            <div className="currency-toggle" role="group" aria-label="Moeda principal">
              {['BRL', 'USD', 'EUR', 'BTC'].map(curr => (
                <button
                  key={curr}
                  type="button"
                  className={`currency-toggle__btn ${displayCurrency === curr ? 'currency-toggle__btn--active' : ''}`}
                  onClick={() => switchCurrency(curr)}
                >
                  {curr}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="btn-icon btn-icon--circle"
              onClick={toggleHideBalances}
              aria-label={hideBalances ? 'Mostrar saldos' : 'Ocultar saldos'}
              title={hideBalances ? 'Mostrar saldos' : 'Ocultar saldos'}
            >
              {hideBalances ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
            </button>
          </div>
        </div>

        <div className="summary__balance-block">
          <div className="summary__primary serif">
            {!consolidated ? (
              <span className="summary__loading">Carregando saldo...</span>
            ) : allUnavailable ? (
              <span className="summary__warn">Saldo on-chain indisponível</span>
            ) : hideBalances ? (
              <span>••••••••</span>
            ) : showFiatPrimary ? (
              <span>{formatFiat(totalFiat, fiatCurrency)}</span>
            ) : (
              <>
                <span>{totalBtc.toFixed(8)}</span>
                <span className="summary__unit">BTC</span>
              </>
            )}
          </div>

          <div className="summary__secondary">
            {consolidated && !allUnavailable && !hideBalances && (
              <span>
                {showFiatPrimary
                  ? `${totalBtc.toFixed(8)} BTC confirmados`
                  : totalFiat !== null
                    ? `≈ ${formatFiat(totalFiat, fiatCurrency)}`
                    : 'Saldo confirmado na blockchain'}
              </span>
            )}
            {consolidated && consolidated.unavailableWallets > 0 && !allUnavailable && (
              <span className="badge-pill badge-pill--warning" style={{ textTransform: 'none' }}>
                {consolidated.unavailableWallets} indisponível(is)
              </span>
            )}
          </div>
        </div>

        <div className="quick-actions">
          <button
            type="button"
            className="quick-action quick-action--primary"
            disabled={!spendableWallet}
            onClick={() => spendableWallet && setDrawerState({ wallet: spendableWallet, initialTab: 'send' })}
            title={spendableWallet ? `Enviar de ${spendableWallet.label}` : 'Crie ou importe uma carteira primeiro'}
          >
            <span className="quick-action__circle">
              <ArrowUpRightIcon size={20} />
            </span>
            <span className="quick-action__label">Enviar</span>
          </button>

          <button
            type="button"
            className="quick-action"
            disabled={!receiveWallet}
            onClick={() => receiveWallet && setDrawerState({ wallet: receiveWallet, initialTab: 'overview' })}
            title={receiveWallet ? `Receber em ${receiveWallet.label}` : 'Crie ou importe uma carteira primeiro'}
          >
            <span className="quick-action__circle">
              <ArrowDownLeftIcon size={20} />
            </span>
            <span className="quick-action__label">Receber</span>
          </button>

          <button
            type="button"
            className="quick-action"
            onClick={() => onNavigate?.('transfer')}
          >
            <span className="quick-action__circle">
              <TransferIcon size={19} />
            </span>
            <span className="quick-action__label">P2P</span>
          </button>

          <button
            type="button"
            className="quick-action"
            onClick={() => setModal('create')}
          >
            <span className="quick-action__circle">
              <PlusIcon size={20} />
            </span>
            <span className="quick-action__label">Nova</span>
          </button>
        </div>
      </section>

      <BtcPriceChart
        prices={prices}
        fiatCurrency={fiatCurrency}
        totalBtc={totalBtc}
        hideBalances={hideBalances}
      />

      {/* ── Leather Wallet Stack & List ───────────────────────── */}
      <section className="wallets-section">
        <div className="section-header">
          <div className="section-header__title-wrap">
            <h2 className="section-header__title serif">Minhas carteiras</h2>
            {wallets.length > 0 && <span className="badge-pill">{wallets.length}</span>}
          </div>

          <div className="section-header__actions">
            <button type="button" className="pill-action" onClick={() => setModal('import')}>
              <DownloadIcon size={14} />
              <span>Importar seed</span>
            </button>
            <button type="button" className="pill-action" onClick={() => setModal('watch')}>
              <EyeIcon size={14} />
              <span>Watch-Only</span>
            </button>
          </div>
        </div>

        {allTags.length > 0 && (
          <div className="filter-strip" role="tablist" aria-label="Filtrar por tag">
            <button
              type="button"
              className={`pill-action ${activeTag === 'ALL' ? 'pill-action--active' : ''}`}
              onClick={() => setActiveTag('ALL')}
            >
              Todas
            </button>
            {allTags.map(tag => (
              <button
                key={tag}
                type="button"
                className={`pill-action ${activeTag === tag ? 'pill-action--active' : ''}`}
                onClick={() => setActiveTag(tag)}
              >
                {tag}
              </button>
            ))}
          </div>
        )}

        {loadingList ? (
          <div className="wallets-loading">
            <div className="leather-skeleton" />
            <div className="wallet-rows">
              <div className="wallet-row-skeleton" />
              <div className="wallet-row-skeleton" />
              <div className="wallet-row-skeleton" />
            </div>
          </div>
        ) : listError ? (
          <div className="auth-error">Erro ao carregar carteiras: {listError}</div>
        ) : wallets.length === 0 ? (
          <div className="wallet-empty">
            <div className="wallet-empty__outline">
              <span className="wallet-empty__mark serif" aria-hidden="true">₿</span>
            </div>
            <h3 className="serif">Comece sua primeira carteira</h3>
            <p className="wallet-empty__hint">
              Crie uma carteira protegida por senha ou importe sua seed phrase de 12 ou 24 palavras.
            </p>
            <div className="wallet-empty__actions">
              <button type="button" className="btn-primary btn-accent" onClick={() => setModal('create')}>
                <PlusIcon size={16} />
                <span>Criar Carteira</span>
              </button>
              <button type="button" className="btn-outline" onClick={() => setModal('import')}>
                Importar Seed
              </button>
            </div>
          </div>
        ) : filteredWallets.length === 0 ? (
          <div className="panel-card glass-panel history__empty">
            Nenhuma carteira com a tag selecionada.
          </div>
        ) : (
          <>
            <WalletStack
              wallets={filteredWallets}
              selectedId={selectedWallet?.id}
              onSelect={setSelectedId}
              onOpen={wallet => setDrawerState({ wallet, initialTab: 'overview' })}
              balances={balances}
              fiatPrice={unitPrice}
              fiatCurrency={fiatCurrency}
              hideBalances={hideBalances}
              displayCurrency={displayCurrency}
            />

            <div className="wallet-rows" role="list" aria-label="Lista de carteiras">
              {filteredWallets.map(wallet => {
                const isSelected = selectedWallet?.id === wallet.id
                return (
                  <button
                    key={wallet.id}
                    type="button"
                    role="listitem"
                    className={`wallet-row ${isSelected ? 'wallet-row--selected' : ''}`}
                    onClick={() => {
                      setSelectedId(wallet.id)
                      setDrawerState({ wallet, initialTab: 'overview' })
                    }}
                  >
                    <span
                      className="leather-swatch"
                      style={leatherStyle(leatherFor(wallet.id))}
                      aria-hidden="true"
                    />
                    <span className="wallet-row__info">
                      <span className="wallet-row__name">
                        <span className="wallet-row__title">{wallet.label}</span>
                        {wallet.watchOnly && <span className="wallet-row__badge">Watch</span>}
                      </span>
                      <span className="wallet-row__addr mono">{truncAddr(wallet.address)}</span>
                    </span>
                    <span className="wallet-row__balance tabular">
                      {formatRowBalance(wallet.id)}
                    </span>
                  </button>
                )
              })}
            </div>
          </>
        )}
      </section>

      {modal === 'create' && (
        <CreateWalletModal onCreated={handleCreatedOrImported} onClose={() => setModal(null)} />
      )}
      {modal === 'import' && (
        <ImportWalletModal onImported={handleCreatedOrImported} onClose={() => setModal(null)} />
      )}
      {modal === 'watch' && (
        <ImportWatchOnlyModal onImported={handleWatchImported} onClose={() => setModal(null)} />
      )}
      {mnemonicData && (
        <MnemonicModal
          mnemonic={mnemonicData.mnemonic}
          walletLabel={mnemonicData.walletLabel}
          onClose={() => setMnemonicData(null)}
        />
      )}
      {drawerState && (
        <WalletDrawer
          wallet={drawerState.wallet}
          initialTab={drawerState.initialTab}
          btcPrice={brlPrice}
          onClose={() => setDrawerState(null)}
          onDelete={handleDelete}
          onUpdate={w => {
            setWallets(prev => prev.map(x => x.id === w.id ? w : x))
            setDrawerState(prev => prev ? { ...prev, wallet: w } : null)
          }}
        />
      )}
    </div>
  )
}

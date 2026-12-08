import { useState, useEffect, useCallback, useMemo } from 'react'
import { useAuth } from '../contexts/AuthContext'
import WalletCard from '../components/WalletCard'
import WalletDrawer from '../components/WalletDrawer'
import CreateWalletModal from '../components/CreateWalletModal'
import MnemonicModal from '../components/MnemonicModal'
import ImportWalletModal from '../components/ImportWalletModal'
import ImportWatchOnlyModal from '../components/ImportWatchOnlyModal'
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

export default function WalletPage({ onNavigate }) {
  const { user } = useAuth()
  const [wallets, setWallets] = useState([])
  const [loadingList, setLoadingList] = useState(true)
  const [listError, setListError] = useState(null)

  const [modal, setModal] = useState(null) // 'create' | 'import' | 'watch' | null
  const [mnemonicData, setMnemonicData] = useState(null)
  const [drawerState, setDrawerState] = useState(null) // { wallet, initialTab }

  const [consolidated, setConsolidated] = useState(null)
  const [btcPrice, setBtcPrice] = useState(null)
  const [activeTag, setActiveTag] = useState('ALL')

  const [hideBalances, setHideBalances] = useState(() => localStorage.getItem('hw_hide_balances') === '1')
  const [displayCurrency, setDisplayCurrency] = useState(() => localStorage.getItem('hw_currency') || 'BRL')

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
  }

  const refreshSummary = useCallback(() => {
    getConsolidated().then(setConsolidated).catch(() => {})
    getPrice().then(p => setBtcPrice(p.brl)).catch(() => {})
  }, [])

  useEffect(() => {
    listWallets()
      .then(setWallets)
      .catch(e => setListError(e.message))
      .finally(() => setLoadingList(false))
    refreshSummary()
  }, [refreshSummary])

  const handleCreatedOrImported = useCallback((data) => {
    setWallets(prev => [data.wallet, ...prev])
    setMnemonicData({ mnemonic: data.mnemonic, walletLabel: data.wallet.label })
    setModal(null)
    refreshSummary()
  }, [refreshSummary])

  const handleWatchImported = useCallback((wallet) => {
    setWallets(prev => [wallet, ...prev])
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

  const firstWallet = wallets[0] || null
  const firstSpendableWallet = wallets.find(w => !w.watchOnly) || null

  const displayName = user?.username || user?.email?.split('@')[0] || 'você'
  const allUnavailable = consolidated && consolidated.wallets > 0 && consolidated.unavailableWallets === consolidated.wallets
  const totalBtc = consolidated ? consolidated.totalBtc : 0
  const totalBrl = consolidated && btcPrice && !allUnavailable ? totalBtc * btcPrice : null
  const showBrlPrimary = displayCurrency === 'BRL' && totalBrl !== null

  return (
    <div className="dashboard">
      <div className="dashboard__greeting-row">
        <div>
          <h1 className="dashboard__greeting">Olá, {displayName}</h1>
          <p className="dashboard__subgreeting">Resumo das suas carteiras Bitcoin</p>
        </div>

        {btcPrice && (
          <div className="price-ticker" title="Cotação atual via CoinGecko">
            <span className="price-ticker__dot" />
            <span>1 BTC</span>
            <span className="price-ticker__value tabular">
              R$ {btcPrice.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        )}
      </div>

      {/* ── Banking Hero Card ─────────────────────────────── */}
      <section className="bank-hero" aria-label="Saldo consolidado e ações rápidas">
        <div className="bank-hero__top">
          <div className="bank-hero__label-group">
            <span className="bank-hero__label">Saldo total em conta</span>
            {consolidated && (
              <span className="badge-pill">
                {consolidated.wallets} {consolidated.wallets === 1 ? 'carteira' : 'carteiras'}
              </span>
            )}
          </div>

          <div className="bank-hero__controls">
            <div className="currency-toggle" role="group" aria-label="Moeda principal">
              <button
                type="button"
                className={`currency-toggle__btn ${displayCurrency === 'BRL' ? 'currency-toggle__btn--active' : ''}`}
                onClick={() => switchCurrency('BRL')}
              >
                R$
              </button>
              <button
                type="button"
                className={`currency-toggle__btn ${displayCurrency === 'BTC' ? 'currency-toggle__btn--active' : ''}`}
                onClick={() => switchCurrency('BTC')}
              >
                BTC
              </button>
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

        <div className="bank-hero__balance-block">
          <div className="bank-hero__primary">
            {!consolidated ? (
              <span style={{ color: 'var(--text-tertiary)', fontWeight: 400, fontSize: '1.35rem' }}>
                Carregando saldo...
              </span>
            ) : allUnavailable ? (
              <span style={{ color: 'var(--warning)', fontSize: '1.25rem', fontWeight: 500 }}>
                Saldo on-chain indisponível
              </span>
            ) : hideBalances ? (
              <span>••••••••</span>
            ) : showBrlPrimary ? (
              <span>
                R$ {totalBrl.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            ) : (
              <>
                <span>{totalBtc.toFixed(8)}</span>
                <span className="bank-hero__unit">BTC</span>
              </>
            )}
          </div>

          <div className="bank-hero__secondary">
            {consolidated && !allUnavailable && !hideBalances && (
              <span>
                {showBrlPrimary
                  ? `${totalBtc.toFixed(8)} BTC confirmados`
                  : totalBrl !== null
                    ? `≈ R$ ${totalBrl.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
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

        {/* Iconic Banking Quick Actions */}
        <div className="quick-actions">
          <button
            type="button"
            className="quick-action quick-action--primary"
            disabled={!firstSpendableWallet}
            onClick={() => firstSpendableWallet && setDrawerState({ wallet: firstSpendableWallet, initialTab: 'send' })}
            title={firstSpendableWallet ? `Enviar de ${firstSpendableWallet.label}` : 'Crie ou importe uma carteira primeiro'}
          >
            <span className="quick-action__circle">
              <ArrowUpRightIcon size={21} />
            </span>
            <span className="quick-action__label">Enviar</span>
          </button>

          <button
            type="button"
            className="quick-action"
            disabled={!firstWallet}
            onClick={() => firstWallet && setDrawerState({ wallet: firstWallet, initialTab: 'overview' })}
            title={firstWallet ? `Receber em ${firstWallet.label}` : 'Crie ou importe uma carteira primeiro'}
          >
            <span className="quick-action__circle">
              <ArrowDownLeftIcon size={21} />
            </span>
            <span className="quick-action__label">Receber</span>
          </button>

          <button
            type="button"
            className="quick-action"
            onClick={() => onNavigate?.('transfer')}
          >
            <span className="quick-action__circle">
              <TransferIcon size={20} />
            </span>
            <span className="quick-action__label">P2P</span>
          </button>

          <button
            type="button"
            className="quick-action"
            onClick={() => setModal('create')}
          >
            <span className="quick-action__circle">
              <PlusIcon size={21} />
            </span>
            <span className="quick-action__label">Nova</span>
          </button>
        </div>
      </section>

      {/* ── Wallets Section ───────────────────────────────── */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div className="section-header">
          <div className="section-header__title-wrap">
            <h2 className="section-header__title">Minhas Carteiras</h2>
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
          <div className="wallet-grid">
            <div className="glass-panel skeleton-card" />
            <div className="glass-panel skeleton-card" />
          </div>
        ) : listError ? (
          <div className="auth-error">Erro ao carregar carteiras: {listError}</div>
        ) : wallets.length === 0 ? (
          <div className="wallet-list__empty glass-panel">
            <div className="wallet-list__empty-icon">₿</div>
            <h3>Comece sua primeira carteira</h3>
            <p className="wallet-list__empty-hint">
              Crie uma carteira protegida por senha ou importe sua seed phrase de 12 ou 24 palavras.
            </p>
            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', justifyContent: 'center', marginTop: '0.5rem' }}>
              <button type="button" className="btn-primary btn-accent" onClick={() => setModal('create')}>
                <PlusIcon size={16} />
                <span>Criar Carteira</span>
              </button>
              <button type="button" className="btn-outline" onClick={() => setModal('import')}>
                Importar Seed
              </button>
            </div>
          </div>
        ) : (
          <div className="wallet-grid">
            {filteredWallets.map(wallet => (
              <WalletCard
                key={wallet.id}
                wallet={wallet}
                btcPrice={btcPrice}
                hideBalances={hideBalances}
                displayCurrency={displayCurrency}
                onOpen={() => setDrawerState({ wallet, initialTab: 'overview' })}
              />
            ))}
          </div>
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
          btcPrice={btcPrice}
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

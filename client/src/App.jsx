import { useState } from 'react'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import WalletPage from './pages/WalletPage'
import ContactsPage from './pages/ContactsPage'
import SettingsPage from './pages/SettingsPage'
import TransferPage from './pages/TransferPage'
import {
  WalletIcon,
  TransferIcon,
  ContactsIcon,
  SettingsIcon,
  LogoutIcon,
} from './components/Icons'
import './App.css'

const NAV_ITEMS = [
  { id: 'wallets',  label: 'Início',    Icon: WalletIcon },
  { id: 'transfer', label: 'P2P',       Icon: TransferIcon },
  { id: 'contacts', label: 'Contatos',  Icon: ContactsIcon },
  { id: 'settings', label: 'Conta',     Icon: SettingsIcon },
]

function AppContent() {
  const { user, network, logout, loading } = useAuth()
  const [activeTab, setActiveTab] = useState('wallets')
  const [authMode, setAuthMode] = useState('login')

  if (loading) {
    return (
      <div className="splash-screen">
        <div className="splash-screen__logo">₿</div>
        <p className="splash-screen__text">Carregando...</p>
      </div>
    )
  }

  if (!user) {
    return authMode === 'login'
      ? <LoginPage onSwitch={() => setAuthMode('register')} />
      : <RegisterPage onSwitch={() => setAuthMode('login')} />
  }

  const displayName = user.username || user.email.split('@')[0]
  const initial = displayName.charAt(0).toUpperCase()

  return (
    <div className="app">
      <header className="nav" aria-label="Barra superior">
        <div className="nav__inner">
          <button className="nav__brand" type="button" onClick={() => setActiveTab('wallets')}>
            <span className="nav__logo-badge">₿</span>
            <span className="nav__name">HaskellWallet</span>
            {(network === 'testnet' || network === 'testnet4') && (
              <span className="badge-pill badge-pill--warning">{network.toUpperCase()}</span>
            )}
          </button>

          <nav className="nav__tabs" role="tablist" aria-label="Navegação principal">
            {NAV_ITEMS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                className={`nav__tab ${activeTab === id ? 'nav__tab--active' : ''}`}
                onClick={() => setActiveTab(id)}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            ))}
          </nav>

          <div className="nav__user">
            <button
              type="button"
              className="nav__profile-pill"
              onClick={() => setActiveTab('settings')}
              title="Minha conta"
            >
              <span className="avatar-circle avatar-circle--sm">{initial}</span>
              <span className="nav__username">{displayName}</span>
            </button>
            <button
              type="button"
              className="nav__logout"
              onClick={logout}
              title="Sair da conta"
              aria-label="Sair da conta"
            >
              <LogoutIcon size={15} />
              <span className="nav__logout-label">Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="main" role="main">
        {activeTab === 'wallets' && <WalletPage onNavigate={setActiveTab} />}
        {activeTab === 'transfer' && <TransferPage />}
        {activeTab === 'contacts' && <ContactsPage />}
        {activeTab === 'settings' && <SettingsPage />}
      </main>

      <nav className="bottom-nav" role="tablist" aria-label="Navegação mobile">
        {NAV_ITEMS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            className={`bottom-nav__item ${activeTab === id ? 'bottom-nav__item--active' : ''}`}
            onClick={() => setActiveTab(id)}
          >
            <span className="bottom-nav__icon">
              <Icon size={21} />
            </span>
            <span className="bottom-nav__label">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  )
}

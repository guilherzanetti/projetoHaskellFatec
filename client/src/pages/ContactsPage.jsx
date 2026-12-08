import { useState, useEffect, useMemo } from 'react'
import { listContacts, createContact, deleteContact } from '../services/walletApi'
import { PlusIcon, SearchIcon, CopyIcon, CheckIcon, TrashIcon, CloseIcon } from '../components/Icons'

function truncAddr(a) {
  if (!a || a.length < 22) return a
  return `${a.slice(0, 11)}...${a.slice(-8)}`
}

export default function ContactsPage() {
  const [contacts, setContacts] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [showAdd, setShowAdd] = useState(false)
  const [search, setSearch] = useState('')
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [copiedId, setCopiedId] = useState(null)

  useEffect(() => {
    listContacts()
      .then(data => { setContacts(data); setLoaded(true) })
      .catch(e => { setError(e.message); setLoaded(true) })
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return contacts
    return contacts.filter(c => c.name.toLowerCase().includes(q) || c.address.toLowerCase().includes(q))
  }, [contacts, search])

  async function handleAdd(e) {
    e.preventDefault()
    if (!name.trim() || !address.trim()) return
    setLoading(true)
    setError(null)
    try {
      const contact = await createContact(name.trim(), address.trim())
      setContacts(prev => [contact, ...prev])
      setName('')
      setAddress('')
      setShowAdd(false)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  async function handleDelete(id) {
    try {
      await deleteContact(id)
      setContacts(prev => prev.filter(c => c.id !== id))
    } catch (e) {
      setError(e.message)
    }
  }

  function handleCopy(id, addr) {
    navigator.clipboard.writeText(addr)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-header__title">Contatos</h1>
          <p className="page-header__subtitle">
            Salve endereços frequentes para preencher envios com um toque.
          </p>
        </div>

        <button type="button" className="btn-primary btn-accent" onClick={() => { setShowAdd(v => !v); setError(null) }}>
          {showAdd ? <><CloseIcon size={16} /><span>Fechar</span></> : <><PlusIcon size={16} /><span>Novo Contato</span></>}
        </button>
      </div>

      {showAdd && (
        <form onSubmit={handleAdd} className="panel-card glass-panel">
          <h2 style={{ fontSize: '1.05rem' }}>Adicionar contato</h2>
          <div className="form-field">
            <label className="auth-label" htmlFor="contact-name">Nome</label>
            <input
              id="contact-name"
              className="input-text"
              type="text"
              placeholder="Ex: Maria, Exchange..."
              value={name}
              onChange={e => setName(e.target.value)}
              autoFocus
              required
            />
          </div>
          <div className="form-field">
            <label className="auth-label" htmlFor="contact-addr">Endereço Bitcoin</label>
            <input
              id="contact-addr"
              className="input-text text-mono"
              type="text"
              placeholder="bc1q..., 1... ou 3..."
              value={address}
              onChange={e => setAddress(e.target.value)}
              spellCheck={false}
              required
            />
          </div>
          {error && <p className="auth-error">{error}</p>}
          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
            <button type="button" className="btn-outline" onClick={() => setShowAdd(false)}>Cancelar</button>
            <button type="submit" className="btn-primary" disabled={loading || !name.trim() || !address.trim()}>
              {loading ? 'Salvando...' : 'Salvar Contato'}
            </button>
          </div>
        </form>
      )}

      {contacts.length > 0 && (
        <div className="search-input-wrap">
          <span className="search-input-wrap__icon"><SearchIcon size={16} /></span>
          <input
            className="input-text"
            type="search"
            placeholder="Buscar contato por nome ou endereço..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      )}

      {error && !showAdd && <p className="auth-error">{error}</p>}

      {!loaded ? (
        <div className="panel-card glass-panel history__loading">Carregando contatos...</div>
      ) : contacts.length === 0 ? (
        <div className="wallet-list__empty glass-panel">
          <div className="wallet-list__empty-icon" style={{ fontSize: '1.5rem' }}>@</div>
          <h3>Nenhum contato salvo</h3>
          <p className="wallet-list__empty-hint">
            Adicione endereços de amigos ou carteiras externas para facilitar seus envios de Bitcoin.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="panel-card glass-panel history__empty">Nenhum contato corresponde à busca.</div>
      ) : (
        <div className="statement-list">
          {filtered.map(c => (
            <div key={c.id} className="statement-row">
              <div className="avatar-circle">{c.name.charAt(0).toUpperCase()}</div>

              <div className="statement-row__body">
                <div className="statement-row__title">{c.name}</div>
                <div className="statement-row__meta mono">{truncAddr(c.address)}</div>
              </div>

              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <button
                  type="button"
                  className={`btn-icon ${copiedId === c.id ? 'btn-icon--ok' : ''}`}
                  onClick={() => handleCopy(c.id, c.address)}
                >
                  {copiedId === c.id ? <><CheckIcon size={14} /><span>Copiado</span></> : <><CopyIcon size={14} /><span>Copiar</span></>}
                </button>
                <button
                  type="button"
                  className="btn-icon btn-icon--circle"
                  style={{ color: 'var(--error)' }}
                  onClick={() => handleDelete(c.id)}
                  title="Excluir contato"
                  aria-label={`Excluir ${c.name}`}
                >
                  <TrashIcon size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

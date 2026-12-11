const BASE = '/api'

let currentUserId = ''

export function setCurrentUserId(id) {
  currentUserId = id || ''
}

function userId() {
  return currentUserId
}

async function handleResponseError(res, fallbackMsg) {
  const err = await res.json().catch(() => ({ error: fallbackMsg || res.statusText }))
  if (res.status === 401 && err.code === 'invalid_session') {
    window.dispatchEvent(new CustomEvent('auth:expired'))
  }
  throw new Error(err.error || fallbackMsg || `HTTP ${res.status}`)
}

export async function getServerInfo() {
  return apiGet(`${BASE}/info`)
}

export async function getCurrentUser() {
  const res = await fetch(`${BASE}/auth/me`, { credentials: 'include' })
  if (res.status === 401) return null
  if (!res.ok) return null
  return res.json()
}

export async function register(email, username, password) {
  return apiPost(`${BASE}/auth/register`, { email, username, password })
}

export async function login(email, password, otpCode) {
  return apiPost(`${BASE}/auth/login`, { email, password, otpCode })
}

export async function logout() {
  await fetch(`${BASE}/auth/logout`, {
    method: 'POST',
    credentials: 'include',
  }).catch(() => {})
}

export async function createWallet(label, password, tags = []) {
  return apiPost(`${BASE}/wallets`, { label, password, tags })
}

export async function importWallet(label, mnemonic, password, tags = []) {
  return apiPost(`${BASE}/wallets/import`, { label, mnemonic, password, tags })
}

export async function importWatchOnly(label, address, tags = []) {
  return apiPost(`${BASE}/wallets/import-watch`, { label, address, tags })
}

export async function listWallets() {
  return apiGet(`${BASE}/wallets`)
}

export async function deleteWallet(id) {
  const res = await fetch(`${BASE}/wallets/${id}`, {
    method: 'DELETE',
    credentials: 'include',
  })
  if (!res.ok) await handleResponseError(res, 'Erro ao excluir carteira')
}

export async function getBalance(id) {
  return apiGet(`${BASE}/wallets/${id}/balance`)
}

export async function getFeeEstimate() {
  return apiGet(`${BASE}/wallets/fee-estimate`)
}

export async function getTransactions(id) {
  return apiGet(`${BASE}/wallets/${id}/transactions`)
}

export async function sendBitcoin(id, { recipient, amountBtc, feeRateSatVbyte, password, otpCode }) {
  return apiPost(`${BASE}/wallets/${id}/send`, { recipient, amountBtc, feeRateSatVbyte, password, otpCode })
}

export async function updateWalletTags(id, tags) {
  const res = await fetch(`${BASE}/wallets/${id}/tags`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tags }),
  })
  if (!res.ok) await handleResponseError(res, 'Erro ao atualizar tags')
  return res.json()
}

export async function getConsolidated() {
  return apiGet(`${BASE}/wallets/consolidated`)
}

export async function getPrice() {
  return apiGet(`${BASE}/wallets/price`)
}

export async function getPriceHistory(currency = 'brl', days = 1) {
  const params = new URLSearchParams({ currency: currency.toLowerCase(), days: String(days) })
  return apiGet(`${BASE}/wallets/price-history?${params.toString()}`)
}

export async function listContacts() {
  return apiGet(`${BASE}/users/${userId()}/contacts`)
}

export async function createContact(name, address) {
  return apiPost(`${BASE}/users/${userId()}/contacts`, { name, address })
}

export async function deleteContact(id) {
  const res = await fetch(`${BASE}/users/${userId()}/contacts/${id}`, {
    method: 'DELETE',
    credentials: 'include',
  })
  if (!res.ok) await handleResponseError(res, 'Erro ao excluir contato')
}

export async function listNotes(txId) {
  const query = txId ? `?txId=${encodeURIComponent(txId)}` : ''
  return apiGet(`${BASE}/users/${userId()}/notes${query}`)
}

export async function createNote(txId, content) {
  return apiPost(`${BASE}/users/${userId()}/notes`, { txId, content })
}

export async function deleteNote(id) {
  const res = await fetch(`${BASE}/users/${userId()}/notes/${id}`, {
    method: 'DELETE',
    credentials: 'include',
  })
  if (!res.ok) await handleResponseError(res, 'Erro ao excluir nota')
}

export async function setupTotp() {
  const res = await fetch(`${BASE}/users/${userId()}/totp/setup`, {
    method: 'POST',
    credentials: 'include',
  })
  if (!res.ok) await handleResponseError(res, 'Erro ao configurar 2FA')
  return res.json()
}

export async function enableTotp(code) {
  return apiPost(`${BASE}/users/${userId()}/totp/enable`, { code })
}

export async function changePassword(currentPassword, newPassword) {
  return apiPost(`${BASE}/users/${userId()}/password`, { currentPassword, newPassword })
}

export async function changeUsername(username) {
  return apiPost(`${BASE}/users/${userId()}/username`, { username })
}

export async function sendTransfer(recipientEmail, amountSats, password, otpCode) {
  return apiPost(`${BASE}/transfers`, { recipientEmail, amountSats, password, otpCode })
}

export async function listTransfers() {
  return apiGet(`${BASE}/transfers`)
}

async function apiGet(url) {
  const res = await fetch(url, { credentials: 'include' })
  if (!res.ok) await handleResponseError(res)
  return res.json()
}

async function apiPost(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) await handleResponseError(res)
  return res.json()
}

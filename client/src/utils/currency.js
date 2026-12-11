export const FIAT_CURRENCIES = ['BRL', 'USD', 'EUR']

const LOCALE_MAP = {
  BRL: { locale: 'pt-BR', currency: 'BRL' },
  USD: { locale: 'en-US', currency: 'USD' },
  EUR: { locale: 'de-DE', currency: 'EUR' },
}

export function getUnitPrice(prices, fiatCurrency = 'BRL') {
  if (!prices) return null
  const key = fiatCurrency.toLowerCase()
  const val = prices[key]
  return typeof val === 'number' && Number.isFinite(val) ? val : null
}

export function formatFiat(amount, fiatCurrency = 'BRL') {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '—'
  const cfg = LOCALE_MAP[fiatCurrency] || LOCALE_MAP.BRL
  return new Intl.NumberFormat(cfg.locale, {
    style: 'currency',
    currency: cfg.currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)
}

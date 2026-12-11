import { useState, useEffect, useMemo, useRef } from 'react'
import { getPriceHistory } from '../services/walletApi'
import { formatFiat, getUnitPrice } from '../utils/currency'

const PERIODS = [
  { days: 1, label: '24h' },
  { days: 7, label: '7d' },
  { days: 30, label: '30d' },
]

const CONV_CURRENCIES = ['BTC', 'BRL', 'USD', 'EUR']

function formatPointTime(tsMs, days) {
  const d = new Date(tsMs)
  if (days === 1) {
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  }
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export default function BtcPriceChart({
  prices,
  fiatCurrency,
  totalBtc = 0,
  hideBalances = false,
}) {
  const [days, setDays] = useState(1)
  const [history, setHistory] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [hoverIdx, setHoverIdx] = useState(null)

  // Quick converter state
  const [convAmount, setConvAmount] = useState('1')
  const [fromCurr, setFromCurr] = useState('BTC')
  const [toCurr, setToCurr] = useState(fiatCurrency || 'BRL')

  const svgRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    const load = () => {
      getPriceHistory(fiatCurrency.toLowerCase(), days)
        .then((data) => {
          if (!cancelled) {
            setHistory(data)
            setError(null)
          }
        })
        .catch((e) => {
          if (!cancelled) setError(e.message)
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }
    load()
    const id = setInterval(load, 60000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [fiatCurrency, days])

  const points = useMemo(() => history?.points || [], [history])

  const chartGeom = useMemo(() => {
    if (points.length < 2) return null
    const W = 600
    const H = 120
    const padY = 10
    const values = points.map(p => p.price)
    const min = Math.min(...values)
    const max = Math.max(...values)
    const span = max - min || 1

    const coords = points.map((p, i) => {
      const x = (i / (points.length - 1)) * W
      const y = H - padY - ((p.price - min) / span) * (H - padY * 2)
      return { x, y, ...p }
    })

    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(2)},${c.y.toFixed(2)}`)
      .join(' ')
    const areaPath = `${linePath} L${W},${H} L0,${H} Z`

    const first = values[0]
    const last = values[values.length - 1]
    const pct = first > 0 ? ((last - first) / first) * 100 : 0

    return { W, H, coords, linePath, areaPath, min, max, pct }
  }, [points])

  const activePoint = useMemo(() => {
    if (!chartGeom || hoverIdx === null) return null
    return chartGeom.coords[hoverIdx] || null
  }, [chartGeom, hoverIdx])

  const currentUnitPrice = getUnitPrice(prices, fiatCurrency)
  const displayUnitPrice = activePoint ? activePoint.price : currentUnitPrice
  const accountValue = displayUnitPrice !== null ? totalBtc * displayUnitPrice : null

  const handlePointerMove = (clientX) => {
    if (!svgRef.current || !chartGeom) return
    const rect = svgRef.current.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const idx = Math.round(ratio * (chartGeom.coords.length - 1))
    setHoverIdx(idx)
  }

  // Live converter calculation
  const convertedResult = useMemo(() => {
    const raw = parseFloat(String(convAmount).replace(',', '.'))
    if (!Number.isFinite(raw) || raw < 0 || !prices) return '—'
    if (fromCurr === toCurr) {
      return toCurr === 'BTC' ? `${raw.toFixed(8)} BTC` : formatFiat(raw, toCurr)
    }
    let btcVal = raw
    if (fromCurr !== 'BTC') {
      const pFrom = getUnitPrice(prices, fromCurr)
      if (!pFrom) return '—'
      btcVal = raw / pFrom
    }
    if (toCurr === 'BTC') {
      return `${btcVal.toFixed(8)} BTC`
    }
    const pTo = getUnitPrice(prices, toCurr)
    if (!pTo) return '—'
    return formatFiat(btcVal * pTo, toCurr)
  }, [convAmount, fromCurr, toCurr, prices])

  const swapCurrencies = () => {
    setFromCurr(toCurr)
    setToCurr(fromCurr)
  }

  const pct = chartGeom ? chartGeom.pct : null

  return (
    <section className="market-card" aria-label="Cotação do Bitcoin e conversor">
      <div className="market-card__head">
        <div>
          <div className="market-card__eyebrow">
            <span>Cotação BTC · {fiatCurrency}</span>
            <span className="market-card__refresh">· a cada 1 min</span>
          </div>
          <div className="market-card__metrics">
            <span className="market-card__price serif tabular">
              {displayUnitPrice !== null ? formatFiat(displayUnitPrice, fiatCurrency) : '—'}
            </span>
            {pct !== null && (
              <span className={`badge-pill ${pct >= 0 ? 'badge-pill--success' : 'badge-pill--error'}`}>
                {pct >= 0 ? '+' : ''}{pct.toFixed(2)}%
              </span>
            )}
          </div>
          <div className="market-card__account tabular">
            {activePoint
              ? `${formatPointTime(activePoint.timestamp, days)} · Conta: `
              : 'Sua conta: '}
            <strong>
              {hideBalances
                ? '••••••'
                : accountValue !== null
                  ? formatFiat(accountValue, fiatCurrency)
                  : '—'}
            </strong>
          </div>
        </div>

        <div className="market-card__periods" role="group" aria-label="Período do gráfico">
          {PERIODS.map(p => (
            <button
              key={p.days}
              type="button"
              className={`pill-action ${days === p.days ? 'pill-action--active' : ''}`}
              onClick={() => {
                setHoverIdx(null)
                setDays(p.days)
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="market-card__chart-wrap">
        {loading && !chartGeom ? (
          <div className="market-card__skeleton" />
        ) : error && !chartGeom ? (
          <div className="market-card__empty">Cotação histórica indisponível no momento.</div>
        ) : chartGeom ? (
          <svg
            ref={svgRef}
            className="market-card__svg"
            viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
            preserveAspectRatio="none"
            onMouseMove={e => handlePointerMove(e.clientX)}
            onMouseLeave={() => setHoverIdx(null)}
            onTouchMove={e => {
              if (e.touches[0]) handlePointerMove(e.touches[0].clientX)
            }}
            onTouchEnd={() => setHoverIdx(null)}
            role="img"
            aria-label={`Gráfico de preço do Bitcoin em ${fiatCurrency}`}
          >
            <defs>
              <linearGradient id="btcChartFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(201, 164, 106, 0.22)" />
                <stop offset="100%" stopColor="rgba(201, 164, 106, 0)" />
              </linearGradient>
            </defs>
            <path d={chartGeom.areaPath} fill="url(#btcChartFill)" />
            <path d={chartGeom.linePath} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            {activePoint && (
              <>
                <line
                  x1={activePoint.x}
                  y1={0}
                  x2={activePoint.x}
                  y2={chartGeom.H}
                  stroke="var(--border-strong)"
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
                <circle
                  cx={activePoint.x}
                  cy={activePoint.y}
                  r="4"
                  fill="var(--accent)"
                  stroke="var(--bg-surface)"
                  strokeWidth="2"
                />
              </>
            )}
          </svg>
        ) : null}

        {chartGeom && (
          <div className="market-card__range mono">
            <span>Mín: {formatFiat(chartGeom.min, fiatCurrency)}</span>
            <span>Máx: {formatFiat(chartGeom.max, fiatCurrency)}</span>
          </div>
        )}
      </div>

      {/* Inline Live Converter */}
      <div className="converter" aria-label="Conversor de moedas">
        <span className="converter__label">Conversor</span>
        <div className="converter__controls">
          <input
            type="number"
            min="0"
            step="any"
            className="converter__input mono"
            value={convAmount}
            onChange={e => setConvAmount(e.target.value)}
            aria-label="Valor para converter"
          />
          <select
            className="converter__select"
            value={fromCurr}
            onChange={e => setFromCurr(e.target.value)}
            aria-label="Moeda de origem"
          >
            {CONV_CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>

          <button
            type="button"
            className="converter__swap"
            onClick={swapCurrencies}
            title="Inverter moedas"
            aria-label="Inverter moedas"
          >
            ⇄
          </button>

          <select
            className="converter__select"
            value={toCurr}
            onChange={e => setToCurr(e.target.value)}
            aria-label="Moeda de destino"
          >
            {CONV_CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>

          <span className="converter__result mono tabular">{convertedResult}</span>
        </div>
      </div>
    </section>
  )
}

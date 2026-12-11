import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { getBalance } from '../services/walletApi'

export function useWalletBalances(wallets) {
  const [balances, setBalances] = useState({})
  const mountedRef = useRef(true)

  const idKey = useMemo(
    () => (wallets || []).map(w => w.id).slice().sort().join(','),
    [wallets]
  )

  const fetchAll = useCallback((ids, isCancelled) => {
    if (!ids.length) return
    ids.forEach((id) => {
      getBalance(id)
        .then((data) => {
          if (mountedRef.current && !isCancelled()) {
            setBalances(prev => ({ ...prev, [id]: { data, error: null } }))
          }
        })
        .catch((e) => {
          if (mountedRef.current && !isCancelled()) {
            setBalances(prev => ({
              ...prev,
              [id]: { data: prev[id]?.data || null, error: e.message },
            }))
          }
        })
    })
  }, [])

  useEffect(() => {
    mountedRef.current = true
    let cancelled = false
    const ids = idKey ? idKey.split(',') : []

    if (ids.length === 0) {
      return () => {
        cancelled = true
        mountedRef.current = false
      }
    }

    fetchAll(ids, () => cancelled)
    const interval = setInterval(() => fetchAll(ids, () => cancelled), 60000)

    return () => {
      cancelled = true
      mountedRef.current = false
      clearInterval(interval)
    }
  }, [idKey, fetchAll])

  const refresh = useCallback(() => {
    const ids = idKey ? idKey.split(',') : []
    fetchAll(ids, () => false)
  }, [idKey, fetchAll])

  return { balances, refresh }
}

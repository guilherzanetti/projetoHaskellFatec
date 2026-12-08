import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { login as apiLogin, register as apiRegister, getServerInfo } from '../services/walletApi'

const AuthContext = createContext(null)

function readSavedAuth() {
  const saved = localStorage.getItem('auth')
  if (!saved) return { token: null, user: null }
  try {
    const { token, user } = JSON.parse(saved)
    return { token: token || null, user: user || null }
  } catch {
    localStorage.removeItem('auth')
    return { token: null, user: null }
  }
}

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(readSavedAuth)
  const [network, setNetwork] = useState('mainnet')

  const logout = useCallback(() => {
    setAuth({ token: null, user: null })
    localStorage.removeItem('auth')
  }, [])

  useEffect(() => {
    getServerInfo()
      .then((info) => {
        if (info?.network) setNetwork(info.network)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const handleExpired = () => logout()
    window.addEventListener('auth:expired', handleExpired)
    return () => window.removeEventListener('auth:expired', handleExpired)
  }, [logout])

  const login = useCallback(async (email, password, otpCode) => {
    const data = await apiLogin(email, password, otpCode)
    setAuth({ token: data.token, user: data.user })
    localStorage.setItem('auth', JSON.stringify({ token: data.token, user: data.user }))
    return data
  }, [])

  const register = useCallback(async (email, username, password) => {
    const data = await apiRegister(email, username, password)
    setAuth({ token: data.token, user: data.user })
    localStorage.setItem('auth', JSON.stringify({ token: data.token, user: data.user }))
    return data
  }, [])

  const updateUser = useCallback((updatedUser) => {
    setAuth((prev) => {
      const next = { token: prev.token, user: updatedUser }
      localStorage.setItem('auth', JSON.stringify(next))
      return next
    })
  }, [])

  return (
    <AuthContext.Provider value={{ user: auth.user, token: auth.token, network, login, register, logout, loading: false, updateUser }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be inside AuthProvider')
  return ctx
}

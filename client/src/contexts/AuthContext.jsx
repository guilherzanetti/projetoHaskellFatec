import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import {
  login as apiLogin,
  register as apiRegister,
  logout as apiLogout,
  getCurrentUser,
  getServerInfo,
  setCurrentUserId,
} from '../services/walletApi'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [network, setNetwork] = useState('mainnet')

  const clearSession = useCallback(() => {
    setUser(null)
    setCurrentUserId('')
    localStorage.removeItem('auth')
  }, [])

  const logout = useCallback(() => {
    apiLogout()
    clearSession()
  }, [clearSession])

  useEffect(() => {
    // Remove legacy localStorage JWT if present from older versions
    localStorage.removeItem('auth')

    getServerInfo()
      .then((info) => {
        if (info?.network) setNetwork(info.network)
      })
      .catch(() => {})

    getCurrentUser()
      .then((u) => {
        if (u) {
          setUser(u)
          setCurrentUserId(u.id)
        }
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const handleExpired = () => clearSession()
    window.addEventListener('auth:expired', handleExpired)
    return () => window.removeEventListener('auth:expired', handleExpired)
  }, [clearSession])

  const login = useCallback(async (email, password, otpCode) => {
    const data = await apiLogin(email, password, otpCode)
    setUser(data.user)
    setCurrentUserId(data.user?.id || '')
    return data
  }, [])

  const register = useCallback(async (email, username, password) => {
    const data = await apiRegister(email, username, password)
    setUser(data.user)
    setCurrentUserId(data.user?.id || '')
    return data
  }, [])

  const updateUser = useCallback((updatedUser) => {
    setUser(updatedUser)
    setCurrentUserId(updatedUser?.id || '')
  }, [])

  return (
    <AuthContext.Provider value={{ user, network, login, register, logout, loading, updateUser }}>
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

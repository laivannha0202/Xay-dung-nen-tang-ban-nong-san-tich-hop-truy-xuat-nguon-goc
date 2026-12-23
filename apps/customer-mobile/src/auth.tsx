import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { storage } from './storage'
import { api, ApiError, getToken, setToken } from './api'
import { bindMemory } from './memory'

export interface User {
  id: string
  email: string
  name: string | null
  phone: string | null
  role: string
}

interface Ctx {
  user: User | null
  booting: boolean
  /** Resolves true when the password used was temporary and must be replaced now. */
  login: (email: string, password: string) => Promise<boolean>
  register: (input: { name: string; email: string; phone: string; password: string }) => Promise<void>
  /** Re-reads `/me` so every header using the context sees an edited profile at once. */
  refresh: () => Promise<void>
  /** Stores the bearer the API re-issued after a password change. */
  adoptToken: (token: string) => Promise<void>
  /** Resolves `{ revoked }`: false means the bearer may still be valid server-side. */
  logout: () => Promise<{ revoked: boolean }>
  /** Drops local auth state without calling the server: for when the session is already dead. */
  clearSession: () => Promise<void>
}

const AuthCtx = createContext<Ctx | null>(null)
const TOKEN_KEY = 'agrimarket.token'

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [booting, setBooting] = useState(true)
  const generation = useRef(0)
  const writes = useRef<Promise<void>>(Promise.resolve())
  const persist = useCallback((token: string | null) => {
    const write = writes.current.catch(() => undefined).then(async () => {
      if (token === null) await storage.del(TOKEN_KEY)
      else await storage.set(TOKEN_KEY, token)
    })
    writes.current = write
    return write
  }, [])

  useEffect(() => {
    let active = true
    const restore = async (saved: string) => {
      const version = generation.current
      try {
        const profile = await api<User>('/me')
        if (!active || generation.current !== version || getToken() !== saved) return
        if (profile.role !== 'CUSTOMER') throw new ApiError(403, 'FORBIDDEN', 'Vui lòng sử dụng tài khoản khách hàng.')
        setUser(profile)
      } catch (error) {
        if (active && generation.current === version && getToken() === saved && error instanceof ApiError && [401, 403].includes(error.status)) {
          generation.current += 1
          setToken(null)
          setUser(null)
          await persist(null).catch(() => undefined)
        }
      }
    }
    void (async () => {
      const version = generation.current
      try {
        const saved = await storage.get(TOKEN_KEY)
        if (active && generation.current === version && saved) {
          setToken(saved)
          await restore(saved)
        }
      } finally {
        if (active) setBooting(false)
      }
    })().catch(() => undefined)
    const subscription = AppState.addEventListener('change', (state) => {
      const saved = getToken()
      if (state === 'active' && saved) void restore(saved)
    })
    return () => {
      active = false
      subscription.remove()
    }
  }, [persist])

  const login = useCallback(async (email: string, password: string) => {
    const version = ++generation.current
    const res = await api<{ token: string; user: User; must_change_password?: boolean }>('/auth/login', {
      method: 'POST',
      body: { email, password },
    })
    if (res.user.role !== 'CUSTOMER') throw new ApiError(403, 'FORBIDDEN', 'Vui lòng sử dụng tài khoản khách hàng.')
    if (generation.current !== version) return false
    await persist(res.token)
    if (generation.current !== version) return false
    setToken(res.token)
    setUser(res.user)
    return res.must_change_password === true
  }, [persist])

  const register = useCallback(async (input: { name: string; email: string; phone: string; password: string }) => {
    const version = ++generation.current
    const res = await api<{ token: string; user: User }>('/auth/customer/register', { method: 'POST', body: input })
    if (generation.current !== version) return
    await persist(res.token)
    if (generation.current !== version) return
    setToken(res.token)
    setUser(res.user)
  }, [persist])
  const refresh = useCallback(async () => {
    const version = generation.current
    const token = getToken()
    const profile = await api<User>('/me')
    if (generation.current === version && getToken() === token && profile.role === 'CUSTOMER') setUser(profile)
  }, [])

  const adoptToken = useCallback(async (next: string) => {
    generation.current += 1
    setToken(next)
    await persist(next)
  }, [persist])

  /** Revokes the bearer on the server first; local state is always cleared. */
  const logout = useCallback(async () => {
    const version = ++generation.current
    let revoked = false
    try {
      await api('/auth/logout', { method: 'POST' })
      revoked = true
    } catch {
      // Offline: the token stays valid until it expires, so say so instead of lying.
    } finally {
      if (generation.current === version) {
        setToken(null)
        setUser(null)
        await persist(null)
      }
    }
    return { revoked }
  }, [persist])

  const clearSession = useCallback(async () => {
    generation.current += 1
    setToken(null)
    setUser(null)
    await persist(null)
  }, [persist])

  // Favourites and recently viewed follow the account: login merges the device's guest lists,
  // logout (user → null) drops back to the guest lists left on this device.
  useEffect(() => {
    void bindMemory(user?.id ?? null)
  }, [user?.id])

  const value = useMemo(
    () => ({ user, booting, login, register, logout, clearSession, refresh, adoptToken }),
    [user, booting, login, register, logout, clearSession, refresh, adoptToken],
  )
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

export function useAuth(): Ctx {
  const ctx = useContext(AuthCtx)
  if (!ctx) throw new Error('useAuth needs AuthProvider')
  return ctx
}

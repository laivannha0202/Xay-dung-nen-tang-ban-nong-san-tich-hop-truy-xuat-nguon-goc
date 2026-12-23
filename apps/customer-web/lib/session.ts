import { cache } from 'react'
import { cookies } from 'next/headers'
import { serverFetch } from './api'
import type { SessionUser } from '@agrimarket/core'

export type { SessionUser }

export const currentUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies()
  if (!jar.has('am_token')) return null
  const cookie = jar.toString()
  try {
    return await serverFetch<SessionUser>('/me', cookie)
  } catch {
    return null
  }
})

export async function authCookie(): Promise<string> {
  return (await cookies()).toString()
}

/**
 * Shopping surfaces are CUSTOMER-only. An admin session is a valid session but not a
 * shopper: treat it as a guest here instead of letting 403s surface as page errors.
 */
export async function currentCustomer(): Promise<SessionUser | null> {
  const user = await currentUser()
  return user?.role === 'CUSTOMER' ? user : null
}

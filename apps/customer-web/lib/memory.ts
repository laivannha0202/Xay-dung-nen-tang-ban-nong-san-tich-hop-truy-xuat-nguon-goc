'use client'

import { useSyncExternalStore } from 'react'
import { createProductMemory, type ProductMemory } from '@agrimarket/core'
import { api } from './api'

const memory = createProductMemory({
  read: async (key) => localStorage.getItem(key),
  write: async (key, value) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value),
  request: (path, method, body, owner) => api<ProductMemory>(`${path}?owner=${encodeURIComponent(owner)}`, {
    method, body: JSON.stringify(body), keepalive: method !== 'GET',
  }),
  watch(refresh) {
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
    }
  },
})

export const { bindMemory, refreshMemory, favourites, recentlyViewed } = memory
export function useMemory() {
  return useSyncExternalStore(memory.subscribe, memory.snapshot, memory.serverSnapshot)
}

// Search terms are device-local and never included in product sync.
const SEARCH_KEY = 'agri.search-history.v1'
function writeTerms(terms: string[]) {
  try {
    if (terms.length) localStorage.setItem(SEARCH_KEY, JSON.stringify(terms))
    else localStorage.removeItem(SEARCH_KEY)
  } catch { /* Private browsing may disable storage. */ }
}
export const searchHistory = {
  read(): string[] {
    try {
      const terms: unknown = JSON.parse(localStorage.getItem(SEARCH_KEY) ?? '[]')
      return Array.isArray(terms) ? terms.filter((term) => typeof term === 'string') : []
    } catch { return [] }
  },
  add(term: string) {
    const t = term.trim()
    if (t.length < 2) return
    writeTerms([t, ...this.read().filter((s) => s.toLowerCase() !== t.toLowerCase())].slice(0, 8))
  },
  remove(term: string) {
    writeTerms(this.read().filter((s) => s !== term))
  },
  clear() { writeTerms([]) },
}

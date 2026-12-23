import { useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { createProductMemory, type ProductMemory } from '@agrimarket/core'
import { api } from './api'
import { storage } from './storage'

const memory = createProductMemory({
  read: storage.get,
  write: (key, value) => value === null ? storage.del(key) : storage.set(key, value),
  request: (path, method, body) => api<ProductMemory>(path, { method, body }),
  watch(refresh) {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh()
    })
    return () => subscription.remove()
  },
})

export const { bindMemory, refreshMemory, favourites, recentlyViewed } = memory
export function useMemory() {
  return useSyncExternalStore(memory.subscribe, memory.snapshot, memory.serverSnapshot)
}

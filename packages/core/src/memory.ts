export const FAVOURITES_MAX = 100
export const RECENTLY_VIEWED_MAX = 12
export interface ProductMemory {
  favourites: string[]
  viewed: string[]
}

type Edit = 'POST' | 'DELETE'

const EMPTY: ProductMemory = { favourites: [], viewed: [] }
const FAV = 'agri.favourites.v1'
const VIEWED = 'agri.viewed.v1'
/** Account edits the API has not acknowledged yet, stored per customer so they only ever replay to that account. */
const pendingKey = (customer: string) => `agri.memory-pending.v1.${customer}`
/** Guest lists claimed by one account; kept until that account's merge succeeds. */
const guestKey = (customer: string) => `agri.guest-merge.v1.${customer}`
/** Extra attempts for one request in one sync run; the next return or reconnect starts a new run. */
const RETRY_DELAYS = [1000, 3000]
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const editPath = /^\/me\/(?:favourites|recently-viewed)\/[0-9a-f-]{36}$/i
const prepend = (list: string[], id: string, max: number) => [id, ...list.filter((v) => v !== id)].slice(0, max)
/** The API refused this edit for good (product gone or payload invalid); retrying cannot help. */
const isRejected = (e: unknown) => {
  const status = (e as { status?: unknown } | null)?.status
  return status === 404 || status === 422
}

interface MemoryAdapter {
  read: (key: string) => Promise<string | null>
  write: (key: string, value: string | null) => Promise<void>
  request: (path: string, method: 'GET' | Edit, body: ProductMemory | undefined, owner: string) => Promise<ProductMemory>
  watch: (refresh: () => void) => () => void
  /** Test seam for the retry backoff. */
  sleep?: (ms: number) => Promise<void>
}

type Sent = ProductMemory | 'rejected' | null

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Local-first favourites and recently viewed. Edits show at once and are queued until the API acknowledges them;
 * a transient failure keeps the local list on screen and retries on the next return or reconnect.
 * Everything runs through one serial queue, so edits reach the API in order.
 */
export function createProductMemory(adapter: MemoryAdapter) {
  const sleep = adapter.sleep ?? delay
  let state = EMPTY
  let customer: string | null | undefined
  let unwatch: (() => void) | undefined
  let generation = 0
  let revision = 0
  let work: Promise<void> = Promise.resolve()
  let refreshing: Promise<void> | null = null
  let pending = new Map<string, Edit>()
  let guest: ProductMemory | null = null
  const listeners = new Set<() => void>()

  function publish(value: ProductMemory) {
    // Ids are UUIDs, so a comma join compares the ordered lists exactly.
    if (value.favourites.join() === state.favourites.join() && value.viewed.join() === state.viewed.join()) return
    state = value
    listeners.forEach((notify) => notify())
  }
  function clean(raw: unknown, max: number): string[] {
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string' && uuid.test(v)).slice(0, max) : []
  }
  async function ids(key: string, max: number) {
    try { return clean(JSON.parse(await adapter.read(key) ?? '[]'), max) } catch { return [] }
  }
  /** Lists saved on this device while signed out. */
  async function guestLists(): Promise<ProductMemory> {
    const [favourites, viewed] = await Promise.all([ids(FAV, FAVOURITES_MAX), ids(VIEWED, RECENTLY_VIEWED_MAX)])
    return { favourites, viewed }
  }
  /** Guest lists this account already owns from an earlier, unmerged sign-in. */
  async function ownedGuest(id: string): Promise<ProductMemory | null> {
    try {
      const raw = JSON.parse(await adapter.read(guestKey(id)) ?? 'null')
      if (!raw || typeof raw !== 'object') return null
      const lists = { favourites: clean(raw.favourites, FAVOURITES_MAX), viewed: clean(raw.viewed, RECENTLY_VIEWED_MAX) }
      return lists.favourites.length || lists.viewed.length ? lists : null
    } catch { return null }
  }
  function savePending() {
    if (!customer) return
    void adapter.write(pendingKey(customer), pending.size ? JSON.stringify([...pending]) : null)
      .catch(() => { /* Storage may be full; edits still reach the API while the app stays open. */ })
  }
  async function restorePending(id: string, current: () => boolean) {
    let raw: unknown
    try { raw = JSON.parse(await adapter.read(pendingKey(id)) ?? '[]') } catch { raw = [] }
    if (!current() || !Array.isArray(raw)) return
    const ops = raw.filter((op): op is [string, Edit] => Array.isArray(op) && typeof op[0] === 'string'
      && editPath.test(op[0]) && (op[1] === 'POST' || op[1] === 'DELETE'))
    pending = new Map([...ops, ...pending])
  }
  /** One request with bounded retries. Stops for good once the session has changed, so nothing is sent for another account. */
  async function send(run: () => Promise<ProductMemory>, current: () => boolean): Promise<Sent> {
    for (let attempt = 0; current(); attempt++) {
      try { return await run() } catch (e) {
        if (isRejected(e)) return 'rejected'
        if (attempt >= RETRY_DELAYS.length) return null
        await sleep(RETRY_DELAYS[attempt])
      }
    }
    return null
  }
  /**
   * Sends the guest merge and queued edits, oldest first. Returns the list the API last sent back,
   * or 'blocked' while an edit is still unsent (the local list then stays on screen).
   */
  async function flush(current: () => boolean): Promise<ProductMemory | 'blocked' | undefined> {
    let latest: ProductMemory | undefined
    let rejected = false
    const owner = customer
    if (!owner) return
    if (guest) {
      const merged = await send(() => adapter.request('/me/memory/merge', 'POST', guest!, owner), current)
      if (merged === null || !current()) return 'blocked'
      guest = null
      void adapter.write(guestKey(owner), null).catch(() => {})
      if (merged !== 'rejected') latest = merged
    }
    for (const [path, method] of [...pending]) {
      if (pending.get(path) !== method) continue
      const sent = await send(() => adapter.request(path, method, undefined, owner), current)
      if (sent === null || !current()) return 'blocked'
      // A second tap while the first request was in flight supersedes its acknowledgement.
      if (pending.get(path) !== method) continue
      pending.delete(path)
      savePending()
      if (sent === 'rejected') rejected = true
      else latest = sent
    }
    if (latest || !rejected) return latest
    // A refused edit leaves the local list ahead of the server: take the server's list instead.
    const server = await send(() => adapter.request('/me/memory', 'GET', undefined, customer!), current)
    if (server === null) return 'blocked'
    return server === 'rejected' ? undefined : server
  }
  /** Flushes, then reads the server's list only when nothing was sent. */
  async function refresh(current: () => boolean): Promise<ProductMemory | 'blocked' | undefined> {
    const flushed = await flush(current)
    if (flushed) return flushed
    const server = await send(() => adapter.request('/me/memory', 'GET', undefined, customer!), current)
    return server && server !== 'rejected' ? server : undefined
  }
  function enqueue(action: (current: () => boolean) => Promise<ProductMemory | 'blocked' | undefined>): Promise<void> {
    const session = generation
    const version = ++revision
    const current = () => session === generation
    const step = work.then(async () => {
      if (!current()) return
      const value = await action(current)
      if (value && value !== 'blocked' && current() && revision === version) publish(value)
    }).catch(() => { /* Unexpected failure: keep what the shopper sees; the next return or reconnect syncs again. */ })
    work = step
    return step
  }
  function refreshMemory(): Promise<void> {
    if (!customer) return Promise.resolve()
    if (!refreshing) {
      // Concurrent triggers (focus, mount, reconnect) share one queued read.
      const run = enqueue(refresh)
      refreshing = run
      void run.then(() => { if (refreshing === run) refreshing = null })
    }
    return refreshing
  }
  function bindMemory(id: string | null): Promise<void> {
    if (customer === id) return work
    generation++
    customer = id
    pending = new Map()
    guest = null
    refreshing = null
    unwatch?.()
    unwatch = id ? adapter.watch(() => { void refreshMemory() }) : undefined
    publish(EMPTY)
    return enqueue(async (current) => {
      const lists = await guestLists()
      if (!current()) return
      if (!id) return lists
      // Guest lists belong to the first account that signs in here, even if its merge fails.
      const prior = await ownedGuest(id)
      if (!current()) return
      const hasNew = lists.favourites.length > 0 || lists.viewed.length > 0
      if (hasNew) {
        const owned = {
          favourites: [...new Set([...lists.favourites, ...(prior?.favourites ?? [])])].slice(0, FAVOURITES_MAX),
          viewed: [...new Set([...lists.viewed, ...(prior?.viewed ?? [])])].slice(0, RECENTLY_VIEWED_MAX),
        }
        await adapter.write(guestKey(id), JSON.stringify(owned))
        await Promise.all([adapter.write(FAV, null), adapter.write(VIEWED, null)])
        if (!current()) return
        guest = owned
      } else {
        guest = prior
      }
      await restorePending(id, current)
      if (!current()) return
      return refresh(current)
    })
  }
  function change(key: 'favourites' | 'viewed', list: string[], path: string, method: Edit) {
    refreshing = null
    publish({ ...state, [key]: list })
    if (!customer) {
      void adapter.write(key === 'favourites' ? FAV : VIEWED, list.length ? JSON.stringify(list) : null).catch(() => {})
      return
    }
    pending.delete(path)
    pending.set(path, method)
    savePending()
    void enqueue(flush)
  }
  return {
    bindMemory, refreshMemory,
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    snapshot: () => state,
    serverSnapshot: () => EMPTY,
    favourites: {
      toggle(id: string) {
        const remove = state.favourites.includes(id)
        const list = remove ? state.favourites.filter((v) => v !== id) : prepend(state.favourites, id, FAVOURITES_MAX)
        change('favourites', list, `/me/favourites/${id}`, remove ? 'DELETE' : 'POST')
        return !remove
      },
    },
    recentlyViewed: {
      add(id: string) {
        if (state.viewed[0] === id) return
        change('viewed', prepend(state.viewed, id, RECENTLY_VIEWED_MAX), `/me/recently-viewed/${id}`, 'POST')
      },
    },
  }
}

import { describe, expect, it } from 'vitest'
import { createProductMemory, type ProductMemory } from '@agrimarket/core'

const P1 = 'a1b2c3d4-0000-4000-8000-000000000001'
const P2 = 'a1b2c3d4-0000-4000-8000-000000000002'
const GONE = 'a1b2c3d4-0000-4000-8000-0000000000ff'
const KNOWN = [P1, P2]

/** In-memory device storage plus a fake API that keeps one list per account. */
function harness() {
  const store = new Map<string, string>()
  const accounts = new Map<string, ProductMemory>()
  const net = { user: null as string | null, down: false, gets: 0 }
  const list = (user: string) => {
    let value = accounts.get(user)
    if (!value) accounts.set(user, (value = { favourites: [], viewed: [] }))
    return value
  }
  const memory = createProductMemory({
    read: async (key) => store.get(key) ?? null,
    write: async (key, value) => {
      if (value === null) store.delete(key)
      else store.set(key, value)
    },
    request: async (path, method, body) => {
      if (net.down) throw new TypeError('network down')
      if (!net.user) throw Object.assign(new Error('unauthorised'), { status: 401 })
      const mine = list(net.user)
      if (method === 'GET' && path === '/me/memory') {
        net.gets++
        return structuredClone(mine)
      }
      if (path === '/me/memory/merge' && body) {
        mine.favourites = [...new Set([...mine.favourites, ...body.favourites])]
        mine.viewed = [...new Set([...mine.viewed, ...body.viewed])]
        return structuredClone(mine)
      }
      const [, , kind, id] = path.split('/')
      if (!KNOWN.includes(id)) throw Object.assign(new Error('not found'), { status: 404 })
      const key = kind === 'favourites' ? 'favourites' : 'viewed'
      mine[key] = method === 'DELETE'
        ? mine[key].filter((v) => v !== id)
        : [id, ...mine[key].filter((v) => v !== id)]
      return structuredClone(mine)
    },
    watch: () => () => {},
    sleep: async () => {},
  })
  return { memory, store, accounts, net }
}

describe('product memory sync', () => {
  it('keeps an edit made while offline and sends it once the connection returns', async () => {
    const { memory, accounts, net } = harness()
    net.user = 'A'
    await memory.bindMemory('A')

    net.down = true
    memory.favourites.toggle(P1)
    await memory.refreshMemory()
    expect(memory.snapshot().favourites).toEqual([P1])
    expect(accounts.get('A')?.favourites).toEqual([])

    net.down = false
    await memory.refreshMemory()
    expect(accounts.get('A')?.favourites).toEqual([P1])
    expect(memory.snapshot().favourites).toEqual([P1])
  })

  it('retains a removal made while the save is still in flight', async () => {
    const { memory, accounts, net } = harness()
    net.user = 'A'
    await memory.bindMemory('A')
    memory.favourites.toggle(P1)
    await Promise.resolve()
    memory.favourites.toggle(P1)
    await memory.refreshMemory()
    expect(accounts.get('A')?.favourites).toEqual([])
    expect(memory.snapshot().favourites).toEqual([])
  })
  it('shares one read between concurrent refresh triggers', async () => {
    const { memory, net } = harness()
    net.user = 'A'
    await memory.bindMemory('A')
    net.gets = 0

    await Promise.all([memory.refreshMemory(), memory.refreshMemory(), memory.refreshMemory()])
    expect(net.gets).toBe(1)
  })

  it('does not replay one account edit under another account', async () => {
    const { memory, accounts, net } = harness()
    net.user = 'A'
    await memory.bindMemory('A')

    net.down = true
    memory.favourites.toggle(P1)
    await memory.refreshMemory()

    net.down = false
    net.user = 'B'
    await memory.bindMemory('B')
    expect(accounts.get('B')?.favourites).toEqual([])
    expect(memory.snapshot().favourites).toEqual([])

    net.user = 'A'
    await memory.bindMemory('A')
    expect(accounts.get('A')?.favourites).toEqual([P1])
    expect(memory.snapshot().favourites).toEqual([P1])
  })

  it('drops an edit the API rejects for good and shows the server list', async () => {
    const { memory, net } = harness()
    net.user = 'A'
    await memory.bindMemory('A')

    memory.favourites.toggle(GONE)
    await memory.refreshMemory()
    expect(memory.snapshot().favourites).toEqual([])
  })

  it('does not notify subscribers when a refresh returns the same list', async () => {
    const { memory, net } = harness()
    net.user = 'A'
    await memory.bindMemory('A')
    let notified = 0
    memory.subscribe(() => notified++)

    await memory.refreshMemory()
    expect(notified).toBe(0)
  })

  it('keeps a failed guest merge with the account that signed in first', async () => {
    const { memory, accounts, store, net } = harness()
    store.set('agri.favourites.v1', JSON.stringify([P1]))

    net.user = 'A'
    net.down = true
    await memory.bindMemory('A')

    net.down = false
    net.user = 'B'
    await memory.bindMemory('B')
    expect(accounts.get('B')?.favourites).toEqual([])
    expect(memory.snapshot().favourites).toEqual([])

    net.user = 'A'
    await memory.bindMemory('A')
    expect(accounts.get('A')?.favourites).toEqual([P1])
    expect(memory.snapshot().favourites).toEqual([P1])
  })

  it('merges guest lists into the account once, on sign-in', async () => {
    const { memory, accounts, store, net } = harness()
    store.set('agri.favourites.v1', JSON.stringify([P1]))
    net.user = 'A'
    await memory.bindMemory('A')
    expect(accounts.get('A')?.favourites).toEqual([P1])
    expect(store.has('agri.favourites.v1')).toBe(false)

    net.gets = 0
    await memory.refreshMemory()
    expect(accounts.get('A')?.favourites).toEqual([P1])
    expect(net.gets).toBe(1)
  })
})

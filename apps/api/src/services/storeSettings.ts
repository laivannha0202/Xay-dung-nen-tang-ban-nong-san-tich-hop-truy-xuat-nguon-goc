import { q, type Tx, txq } from '../db.js'

/** Shop identity, receiving account and payment deadline: owner data kept in `settings`. */
export const STORE_KEYS = [
  'store_name', 'store_legal_name', 'store_address', 'store_hotline', 'store_email', 'store_tax_code',
  'bank_name', 'bank_account_number', 'bank_account_name', 'payment_deadline_hours',
] as const

export const DEFAULT_PAYMENT_DEADLINE_HOURS = 24

export async function storeInfo(c: Tx | null = null) {
  const sql = `SELECT key, value FROM settings WHERE key = ANY($1)`
  const rows = c
    ? await txq<{ key: string; value: string }>(c, sql, [STORE_KEYS])
    : await q<{ key: string; value: string }>(sql, [STORE_KEYS])
  const value = Object.fromEntries(rows.map((r) => [r.key, r.value.trim()])) as Partial<Record<(typeof STORE_KEYS)[number], string>>
  const bank = value.bank_name && value.bank_account_number && value.bank_account_name
    ? { bank_name: value.bank_name, account_number: value.bank_account_number, account_name: value.bank_account_name }
    : null
  return {
    store: {
      name: value.store_name || 'AgriMarket',
      legal_name: value.store_legal_name ?? '',
      address: value.store_address ?? '',
      hotline: value.store_hotline ?? '',
      email: value.store_email ?? '',
      tax_code: value.store_tax_code ?? '',
    },
    bank,
    payment_deadline_hours: Number(value.payment_deadline_hours) || DEFAULT_PAYMENT_DEADLINE_HOURS,
  }
}

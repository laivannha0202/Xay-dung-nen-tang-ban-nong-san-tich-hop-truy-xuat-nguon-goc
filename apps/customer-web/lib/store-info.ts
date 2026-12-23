import { serverFetch } from './api'

export interface StoreIdentity {
  name: string
  legal_name: string
  address: string
  hotline: string
  email: string
  tax_code: string
}

export interface StoreInfoPayload {
  store: StoreIdentity
  bank: { bank_name: string; account_number: string; account_name: string } | null
  payment_deadline_hours: number
}

/** Shop identity and bank details as configured by staff; null when the API cannot be reached. */
export async function getStoreInfo(): Promise<StoreInfoPayload | null> {
  return serverFetch<StoreInfoPayload>('/store-info', undefined, 60).catch(() => null)
}

/** Only the fields the shop has filled in: an empty value is omitted, never replaced. */
export function storeContactEntries(store: StoreIdentity): Array<{ label: string; value: string }> {
  return [
    { label: 'Địa chỉ', value: store.address },
    { label: 'Hotline', value: store.hotline },
    { label: 'Email', value: store.email },
    { label: 'Mã số thuế', value: store.tax_code },
  ].filter((entry) => entry.value)
}

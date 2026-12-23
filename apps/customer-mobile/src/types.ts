/** Wire shapes are shared with the two websites; re-exported so screens keep `./types` imports. */
export type { Address, Category, HomePayload, Order, OrderLine, OrderSummary, Product, ProductDetail, ProductList, PromotionWallet, Quote, TracePayload, Voucher } from '@agrimarket/core'

import type { Order } from '@agrimarket/core'

/** GET /store-info. Empty strings mean "not configured": callers omit them, never invent a value. */
export interface StoreInfo {
  store: { name: string; legal_name: string; address: string; hotline: string; email: string; tax_code: string }
  bank: { bank_name: string; account_number: string; account_name: string } | null
  payment_deadline_hours: number
}

/** Bank-transfer instructions the API issues per order; null once no transfer is expected. */
export interface PaymentInstructions {
  bank_name: string
  account_number: string
  account_name: string
  amount_vnd: number
  content: string
  pay_before: string | null
}

/** A refund row as the order detail returns it, including the account the money goes to. */
export interface OrderRefund {
  id?: string
  amount_vnd: number
  status: string
  reason: string
  kind?: 'COMPENSATION' | 'RETURN' | 'CANCEL'
  beneficiary_bank?: string | null
  beneficiary_account?: string | null
  beneficiary_name?: string | null
}

/** GET /me/orders/:id: the shared Order plus fields the API adds beyond packages/core. */
export type OrderDetail = Omit<Order, 'refunds'> & {
  refunds?: OrderRefund[]
  payment_instructions?: PaymentInstructions | null
}

/** GET /me/alerts: one recalled lot this customer received. */
export interface RecallAlert {
  order_id: string
  order_code: string
  batch_code: string
  product_name: string
  reason: string
  started_at: string
}

/** Same vocabulary as the storefront, with the Admin-specific key names. */
export {
  vnd,
  qty,
  dateVN,
  dayVN,
  dateTimeVN,
  ORDER_STATUS,
  PAYMENT_STATUS,
  PAYMENT_METHOD,
  ACTIVITY_LABEL,
  COMPLAINT_TYPE,
  COMPLAINT_STATUS,
  QUALITY_STATUS as QUALITY,
  PUBLICATION_STATUS as PUBLICATION,
  SAFETY_STATUS as SAFETY,
  RECALL_SEVERITY,
  codDue,
  STATUS_LABEL,
} from '@agrimarket/core'

/** Refund kinds as the API stores them; CANCEL is created by closing a failed delivery. */
export const REFUND_KIND: Record<string, string> = {
  COMPENSATION: 'Bồi thường',
  RETURN: 'Trả hàng',
  CANCEL: 'Hủy đơn',
}

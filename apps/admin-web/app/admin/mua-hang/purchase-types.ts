export interface Purchase {
  id: string; code: string; supplier_id: string; supplier_name: string; status: string
  due_date: string; received_vnd: number; paid_vnd: number; balance_vnd: number
}
export interface Options {
  suppliers: {id:string;name:string}[]
  products: {id:string;name:string;unit:string}[]
  batches: {id:string;code:string;product_id:string;supplier_id:string}[]
  warehouses: {id:string;name:string}[]
}
export const purchaseStatus: Record<string,string> = {DRAFT:'Nháp',OPEN:'Đang nhận hàng',CLOSED:'Đã đóng',CANCELLED:'Đã hủy'}

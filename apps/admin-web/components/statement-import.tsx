'use client'

import { useState } from 'react'
import { api, ApiFailure } from '@/lib/api'

type Kind = 'BANK_TRANSFER' | 'COD' | 'REFUND'
type Entry = {reference:string; kind:Kind; target:string; amount_vnd:number; occurred_at:string}

function parseStatement(input:string):Entry[] {
  const lines=input.replace(/^\uFEFF/,'').trim().split(/\r?\n/).filter(line=>line.trim())
  if (lines[0]?.toLowerCase().startsWith('reference')) lines.shift()
  if (!lines.length || lines.length>200) throw new Error('Nhập từ 1 đến 200 giao dịch.')
  return lines.map((line,i)=>{
    const fields=line.split(line.includes('\t')?'\t':',').map(s=>s.trim())
    const [reference,kind,target,amount,occurred_at]=fields
    if (fields.length!==5 || !reference || !target || !['BANK_TRANSFER','COD','REFUND'].includes(kind??'') ||
        !/^\d+$/.test(amount??'') || !Number.isSafeInteger(Number(amount)) || Number(amount)<=0 ||
        !occurred_at || !/(Z|[+-]\d{2}:\d{2})$/.test(occurred_at) || !Number.isFinite(Date.parse(occurred_at))) {
      throw new Error('Dòng '+(i+1)+' không đúng mẫu. Kiểm tra số tiền nguyên và thời gian ISO có múi giờ.')
    }
    return {reference,kind:kind as Kind,target,amount_vnd:Number(amount),occurred_at}
  })
}

export function StatementImport() {
  const [input,setInput]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [failed,setFailed]=useState(false)
  async function submit(e:React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true);setMessage('');setFailed(false)
    try {
      const entries=parseStatement(input)
      const result=await api<{matched:number;review:number}>('/admin/payment-statements',{method:'POST',body:JSON.stringify({entries})})
      setMessage('Đã khớp '+result.matched+' giao dịch, '+result.review+' cần kiểm tra.')
      setInput('')
    } catch (error) {
      setFailed(true)
      setMessage(error instanceof ApiFailure?error.payload.message:error instanceof Error?error.message:'Không thể nhập sao kê.')
    } finally {setBusy(false)}
  }
  return <form className="card p-4 space-y-3" onSubmit={submit}>
    <h2 className="font-semibold">Nhập sao kê và tự động đối soát</h2>
    <p className="text-sm">Chỉ nhập giao dịch thực tế đã thu hoặc đã chuyển trả tiền. Mỗi dòng có 5 cột, phân tách bằng dấu phẩy hoặc tab (Excel), không dùng dấu phân cách hàng nghìn.</p>
    <p className="text-xs break-all font-mono">reference,kind,target,amount_vnd,occurred_at</p>
    <p className="text-sm">Loại BANK_TRANSFER hoặc COD: target là mã đơn hàng. Loại REFUND: target là mã yêu cầu hoàn tiền đã duyệt (hiển thị bên dưới). Thời gian có dạng 2026-12-01T09:00:00+07:00.</p>
    <label className="label" htmlFor="statement-file">Chọn tệp CSV/TSV hoặc TXT theo mẫu</label>
    <input id="statement-file" type="file" accept=".csv,.tsv,.txt" disabled={busy} onChange={async e=>{
      const file=e.target.files?.[0]
      if(!file)return
      if(file.size>200000){setFailed(true);setMessage('Tệp vượt giới hạn 200 KB.');return}
      try{setInput(await file.text());setMessage('');setFailed(false)}catch{setFailed(true);setMessage('Không đọc được tệp.')}
    }}/>
    <label className="label" htmlFor="statement-data">Dữ liệu giao dịch</label>
    <textarea id="statement-data" className="input font-mono text-xs" rows={6} required value={input} disabled={busy} onChange={e=>setInput(e.target.value)}/>
    <div className="flex gap-3 items-center flex-wrap">
      <button className="btn-primary" disabled={busy}>{busy?'Đang xử lý…':'Nhập và đối soát'}</button>
      {message&&!failed&&<button type="button" className="btn-secondary" onClick={()=>window.location.reload()}>Cập nhật danh sách</button>}
      {message&&<p role="status" className={failed?'text-red-700':'text-ink-600'}>{message}</p>}
    </div>
  </form>
}

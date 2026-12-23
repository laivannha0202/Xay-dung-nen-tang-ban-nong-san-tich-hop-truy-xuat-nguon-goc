import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import { fileURLToPath } from 'node:url'
import type { TraceAlert, TracePayload as PublicTrace } from '@agrimarket/core'
import { config } from '../config.js'


/** Shape returned by the public trace endpoint — deliberately free of contact PII. */
export interface TracePayload {
  batch: {
    id: string
    code: string
    harvest_date: string
    pack_date: string | null
    expiry_date: string
    harvested_qty: number
    quality_status: string
    safety_status: string
    publication_status: string
    storage_condition: string
    is_expired: boolean
    is_demo?: boolean
  }
  product: {
    name: string; sku: string; slug: string; unit: string
    description: string; storage: string; origin_note: string; image: string | null
  }
  farm: {
    name: string; province: string; district: string; commune: string
    latitude: number | null; longitude: number | null
  }
  supplier: { name: string; business_type: string }
  season: { code: string; variety: string; sown_at: string; expected_harvest_at: string; area_ha: number }
  timeline: {
    activity: string
    activity_at: string
    performer: string
    materials: string
    pesticide_name: string | null
    isolation_days: number | null
    note: string
  }[]
  lab_tests: {
    laboratory: string
    sampled_at: string
    resulted_at: string
    overall_result: string
    is_demo?: boolean
    metrics: { metric: string; measured_value: string; unit: string; reference_limit: string; result: string }[]
  }[]
  pending_lab_result?: {
    laboratory: string | null
    sampled_at: string
    resulted_at: string | null
    overall_result: string
    is_demo?: boolean
  } | null
  certificates: { type: string; number: string; issuer: string; valid_from: string; valid_until: string | null }[]
  alert: TraceAlert | null
  qr_status: PublicTrace['qr_status']
  recall: { reason: string | null; severity: string | null; started_at: string | null } | null
}

const ACTIVITY_LABEL: Record<string, string> = {
  TILLING: 'Làm đất',
  SOWING: 'Gieo trồng',
  FERTILIZING: 'Bón phân',
  PESTICIDE: 'Phun thuốc BVTV',
  IRRIGATION: 'Tưới nước',
  PRUNING: 'Tỉa cành',
  HARVEST: 'Thu hoạch',
  OTHER: 'Khác',
}

const FONT = fileURLToPath(new URL('../../assets/Roboto-Regular.ttf', import.meta.url))
const dmy = (v: string | null) => (v ? new Date(v).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—')

/**
 * The AgriMarket mark, drawn as vectors so it matches `packages/ui/brand/icon.svg` at any size.
 * Always drawn on the brand green square: the leaf itself is pale and needs the contrast.
 */
function mark(doc: PDFKit.PDFDocument, x: number, y: number, size: number) {
  doc.save()
  doc.roundedRect(x, y, size, size, size * 0.25).fill('#1c7439')
  doc.translate(x, y).scale(size / 32)
  doc.path('M24 8C15.6 8 10.4 12.1 10.4 17.9c0 1.6.8 3.2.8 3.2s.8-4.8 4.8-6.4c-1.6 2.4-1.6 4.8-1.6 4.8 6.4 0 8.8-4 8.8-11.2Z').fill('#d9efe1')
  doc
    .moveTo(9.6, 24.4)
    .bezierCurveTo(10.8, 20.8, 13, 17.8, 16.2, 15.6)
    .lineWidth(1.8)
    .lineCap('round')
    .stroke('#7cc79f')
  doc.restore()
}

/**
 * Per-batch trace report as PDF. Text-based (not a screenshot) so it stays searchable
 * and contains exactly the public trace data — no supplier/farm contact details.
 */
export async function renderTracePdf(trace: TracePayload, token: string): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 42, info: { Title: `Truy xuất nguồn gốc ${trace.batch.code}` } })
  doc.registerFont('noto', FONT)
  doc.font('noto')

  const chunks: Buffer[] = []
  doc.on('data', (c: Buffer) => chunks.push(c))
  const { promise: done, resolve: finish } = Promise.withResolvers<Buffer>()
  doc.on('end', () => finish(Buffer.concat(chunks)))

  const line = (label: string, value: string) =>
    doc.fontSize(9).fillColor('#555').text(`${label}: `, { continued: true }).fillColor('#000').text(value || '—')

  mark(doc, 42, 38, 22)
  doc.fontSize(16).fillColor('#1f5c3f').text('PHIẾU TRUY XUẤT NGUỒN GỐC NÔNG SẢN', 74, 40)
  doc.moveDown(0.2)
  doc.fontSize(9).fillColor('#666').text('AgriMarket — thông tin công khai theo mã tem QR')
  doc.moveDown(0.8)

  if (trace.alert) {
    doc.fillColor('#b00020').fontSize(11).text(`${trace.alert.title}`)
    doc.fontSize(9).fillColor('#b00020').text(trace.alert.message)
    doc.fillColor('#000').moveDown(0.6)
  }
  if (trace.qr_status !== 'ACTIVE') {
    doc.fillColor('#b00020').fontSize(10)
      .text(trace.qr_status === 'REPLACED' ? 'Tem này đã được thay thế.' : 'Tem này đã bị vô hiệu hóa.')
  }

  // Demo rows must never read as a verified audit trail.
  if (trace.batch.is_demo) {
    doc.fillColor('#a35a00').fontSize(10).text('DỮ LIỆU MINH HOẠ (DEMO)')
    doc.fontSize(9).fillColor('#a35a00').text(
      'Hồ sơ này được tạo từ dữ liệu mẫu của bản demo, không phải hồ sơ truy xuất đã xác thực.',
    )
    doc.fillColor('#000').moveDown(0.5)
  }

  doc.fontSize(11).fillColor('#000').text(`Lô ${trace.batch.code} — ${trace.product.name}`)
  doc.moveDown(0.4)
  line('Mã sản phẩm (SKU)', trace.product.sku)
  line('Đơn vị tính', trace.product.unit)
  line('Ngày thu hoạch', dmy(trace.batch.harvest_date))
  line('Ngày đóng gói', dmy(trace.batch.pack_date))
  line('Hạn sử dụng', dmy(trace.batch.expiry_date))
  line('Bảo quản', trace.batch.storage_condition)
  line('Kết quả kiểm nghiệm', trace.batch.quality_status === 'PASS' ? 'Đạt' : trace.batch.quality_status)
  if (trace.product.origin_note) line('Xuất xứ', trace.product.origin_note)

  doc.moveDown(0.8).fontSize(11).text('Nông trại & nhà cung cấp')
  doc.moveDown(0.3)
  line('Nông trại', trace.farm.name)
  line('Địa chỉ', [trace.farm.commune, trace.farm.district, trace.farm.province].filter(Boolean).join(', '))
  line('Nhà cung cấp', `${trace.supplier.name} (${trace.supplier.business_type})`)
  line('Mùa vụ', `${trace.season.code}${trace.season.variety ? ` — giống ${trace.season.variety}` : ''}`)
  line('Gieo trồng', dmy(trace.season.sown_at))
  line('Dự kiến thu hoạch', dmy(trace.season.expected_harvest_at))

  doc.moveDown(0.8).fontSize(11).text('Nhật ký canh tác')
  doc.moveDown(0.3)
  for (const log of trace.timeline) {
    const isolation = log.isolation_days !== null ? ` (cách ly ${log.isolation_days} ngày)` : ''
    doc.fontSize(9).fillColor('#000').text(`• ${dmy(log.activity_at)} — ${ACTIVITY_LABEL[log.activity] ?? log.activity}`, { continued: true })
    doc.fillColor('#444').text(`${log.performer ? ` · ${log.performer}` : ''}${log.pesticide_name ? ` · ${log.pesticide_name}` : ''}${isolation}`, { continued: false })
    if (log.note) doc.fillColor('#666').text(`   ${log.note}`)
  }

  doc.moveDown(0.8).fontSize(11).fillColor('#000').text('Kiểm nghiệm')
  doc.moveDown(0.3)
  if (trace.lab_tests.length === 0) {
    doc.fontSize(9).text('Chưa có phiếu kiểm nghiệm được xác nhận.')
  }
  for (const test of trace.lab_tests) {
    const demo = test.is_demo ? ' (PHIẾU MINH HOẠ — DEMO, không phải chứng từ thật)' : ''
    doc.fontSize(9).text(`${test.laboratory} — lấy mẫu ${dmy(test.sampled_at)}, kết quả ${dmy(test.resulted_at)}: ${test.overall_result === 'PASS' ? 'ĐẠT' : 'KHÔNG ĐẠT'}${demo}`)
    for (const m of test.metrics) {
      doc.fontSize(8).fillColor('#444').text(`   - ${m.metric}: ${m.measured_value} ${m.unit} (giới hạn ${m.reference_limit}) — ${m.result === 'PASS' ? 'đạt' : 'không đạt'}`)
    }
    doc.fillColor('#000')
  }
  if (trace.pending_lab_result) {
    const p = trace.pending_lab_result
    const demo = p.is_demo ? ' (PHIẾU MINH HOẠ — DEMO)' : ''
    doc.moveDown(0.3).fontSize(9).fillColor('#9a3412')
      .text(`Đang chờ xử lý: ${p.laboratory ?? ''} — lấy mẫu ${dmy(p.sampled_at)}, kết quả ${dmy(p.resulted_at)}: KHÔNG ĐẠT${demo}. Kết quả này chưa được cập nhật vào trạng thái lô.`)
    doc.fillColor('#000')
  }

  if (trace.certificates.length > 0) {
    doc.moveDown(0.8).fontSize(11).text('Chứng nhận')
    doc.moveDown(0.3)
    for (const c of trace.certificates) {
      doc.fontSize(9).text(`• ${c.type} — số ${c.number}, ${c.issuer}, hiệu lực ${dmy(c.valid_from)} → ${dmy(c.valid_until)}`)
    }
  }

  const qr = await QRCode.toBuffer(`${config.publicWebUrl}/t/${token}`, { width: 240, margin: 1 })
  const y = doc.y + 16
  doc.image(qr, doc.page.width - 42 - 90, y, { width: 90 })
  doc.fontSize(8).fillColor('#666').text(
    `Xuất ngày ${dmy(new Date().toISOString())}. Tra cứu trực tuyến tại ${config.publicWebUrl}/t/<mã tem>.` +
      (trace.batch.is_demo ? ' DỮ LIỆU MINH HOẠ — không dùng làm bằng chứng truy xuất.' : ''),
    42, y + 20, { width: doc.page.width - 42 - 130 },
  )

  doc.end()
  return done
}

/**
 * Printable QR label (ADM-06-02): QR plus the batch identity a picker needs on the box.
 * PDF rather than PNG so text stays vector/sharp at any sticker size, with no rasterizer.
 */
export async function renderLabelPdf(
  url: string,
  b: { code: string; product_name: string; harvest_date: string; expiry_date: string },
): Promise<Buffer> {
  const qr = await QRCode.toBuffer(url, { width: 360, margin: 1, errorCorrectionLevel: 'M' })
  const doc = new PDFDocument({ size: [420, 520], margin: 24, info: { Title: `Tem ${b.code}` } })
  doc.registerFont('noto', FONT)
  doc.font('noto')
  const chunks: Buffer[] = []
  doc.on('data', (c: Buffer) => chunks.push(c))
  const { promise: done, resolve: finish } = Promise.withResolvers<Buffer>()
  doc.on('end', () => finish(Buffer.concat(chunks)))

  mark(doc, 24, 22, 18)
  doc.fontSize(15).fillColor('#186231').text('AgriMarket', 48, 25)
  doc.moveDown(0.3).fontSize(16).fillColor('#000').text(b.product_name, { align: 'center' })
  doc.fontSize(13).text(`Lô ${b.code}`, { align: 'center' })
  // Flow the QR after the heading instead of a fixed y: a long product name used to push
  // the batch line into the code. The sticker is fixed height, so the code shrinks to the
  // space left rather than spilling onto a second page.
  const qrY = doc.y + 10
  const qrSize = Math.min(360, doc.page.height - 24 - qrY - 46)
  doc.image(qr, 30, qrY, { width: qrSize })
  doc.fontSize(11).fillColor('#333').text(`Thu hoạch: ${b.harvest_date}`, 30, qrY + qrSize + 6, { width: 360, align: 'center' })
  doc.text(`Hạn dùng: ${b.expiry_date}`, { width: 360, align: 'center' })
  doc.fontSize(8).fillColor('#666').text('Quét mã để xem hồ sơ truy xuất nguồn gốc', { width: 360, align: 'center' })
  doc.end()
  return done
}

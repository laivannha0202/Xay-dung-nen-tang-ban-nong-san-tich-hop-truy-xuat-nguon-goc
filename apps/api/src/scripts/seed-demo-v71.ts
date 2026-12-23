/**
 * Adds the V7.1 demo departments and catalogue on a database that must not be wiped
 * (dev/staging with real orders). Idempotent: every row is keyed by its natural code
 * (category slug / sku / batch code), so re-running changes nothing.
 *
 *   pnpm --filter @agrimarket/api exec tsx src/scripts/seed-demo-v71.ts
 *
 * Demo ratings are labelled as demo: reviews point at DEMO orders (products flagged
 * `is_demo`), never at a lab certificate or a traceability claim.
 *
 * The storefront rule is unchanged: a lot is only sellable as PASS + PUBLISHED with an effective
 * PASS lab test. Rather than loosen that rule, the seeder writes a lab test flagged `is_demo`
 * whose laboratory name says DEMO — the UI renders it as illustrative, not as a real document.
 */
import { one, pool, q } from '../db.js'
import { config } from '../config.js'
import { todayVN } from '../services/invariants.js'
import { ensureFarm, type FarmKey } from './demo-farms.js'

// Calendar dates in Asia/Ho_Chi_Minh, the business zone the API reports against.
const iso = (offset: number) => todayVN(offset)
/** Illustrative lab document for a demo lot. Flagged `is_demo`; the name itself says DEMO. */
const DEMO_LAB = 'Phiếu minh hoạ DEMO — không phải phòng kiểm nghiệm'
const DEMO_METRICS = [
  { metric: 'Dư lượng thuốc BVTV', value: '0,01', unit: 'mg/kg', limit: '≤ 0,05' },
  { metric: 'Kim loại nặng (Pb)', value: '0,02', unit: 'mg/kg', limit: '≤ 0,1' },
  { metric: 'Vi sinh vật E. coli', value: 'Không phát hiện', unit: 'CFU/g', limit: '≤ 10' },
]

/** Adds the illustrative PASS test a demo lot needs to satisfy the same publish rule as real lots. */
async function addDemoLabTest(batchId: string, adminId: string, sampledAt: string, resultedAt: string) {
  const existing = await one<{ id: string }>(`SELECT id FROM lab_tests WHERE batch_id=$1 AND is_effective`, [batchId])
  if (existing) return
  const test = await one<{ id: string }>(
    `INSERT INTO lab_tests (batch_id, laboratory, sampled_at, resulted_at, overall_result, is_effective, confirmed_by, confirmed_at, is_demo)
     VALUES ($1,$2,$3,$4,'PASS',true,$5,now(),true) RETURNING id`,
    [batchId, DEMO_LAB, sampledAt, resultedAt, adminId],
  )
  for (const m of DEMO_METRICS) {
    await q(
      `INSERT INTO lab_test_metrics (lab_test_id, metric, measured_value, unit, reference_limit, result)
       VALUES ($1,$2,$3,$4,$5,'PASS')`,
      [test!.id, m.metric, m.value, m.unit, m.limit],
    )
  }
}

const CATEGORIES = [
  { slug: 'rau-cu', name: 'Rau củ', desc: 'Rau ăn lá, củ quả thu hoạch trong ngày', order: 1 },
  { slug: 'trai-cay', name: 'Trái cây', desc: 'Trái cây trong nước và nhập khẩu theo mùa', order: 2 },
  { slug: 'nam', name: 'Nấm', desc: 'Nấm tươi trồng trong nhà lạnh', order: 3 },
  { slug: 'gao-ngu-coc', name: 'Gạo', desc: 'Gạo, nếp đóng gói theo lô', order: 4 },
  { slug: 'ngu-coc', name: 'Ngũ cốc', desc: 'Yến mạch, ngũ cốc nguyên hạt', order: 5 },
  { slug: 'cac-loai-dau', name: 'Các loại đậu', desc: 'Đậu, hạt khô đóng gói', order: 6 },
  { slug: 'dac-san', name: 'Đặc sản Hưng Yên', desc: 'Mật ong, tương bần, bánh đậu xanh', order: 7 },
]

interface Demo {
  slug: string
  sku: string
  name: string
  cat: string
  price: number
  unit: string
  shelf: number
  desc: string
  storage: string
  origin: string
  farm: FarmKey
  /** Storage printed on the lot label — must match what the product page promises. */
  batchStorage: string
}
const PRODUCTS: Demo[] = [
  // ---- Trái cây ----
  { slug: 'tao-do', sku: 'SP-TAODO', name: 'Táo đỏ New Zealand', cat: 'trai-cay', price: 78000, unit: 'kg', shelf: 21,
    desc: 'Táo đỏ nhập khẩu, trái đều, giòn và ngọt thanh — ăn trực tiếp hoặc làm salad.', storage: 'Ngăn mát 4–8°C.', origin: 'New Zealand.', farm: 'nz', batchStorage: 'Bảo quản mát 4–8°C' },
  { slug: 'le-han-quoc', sku: 'SP-LEHQ', name: 'Lê Hàn Quốc', cat: 'trai-cay', price: 115000, unit: 'kg', shelf: 25,
    desc: 'Lê Hàn Quốc vỏ vàng, thịt giòn nhiều nước, vị ngọt mát — ăn tươi hoặc hầm.', storage: 'Nơi mát 0–5°C.', origin: 'Hàn Quốc.', farm: 'kr', batchStorage: 'Bảo quản mát 0–5°C' },
  { slug: 'kiwi-vang', sku: 'SP-KIWIVANG', name: 'Kiwi vàng', cat: 'trai-cay', price: 128000, unit: 'kg', shelf: 14,
    desc: 'Kiwi vàng ruột vàng, vị ngọt dịu ít chua, nhiều vitamin C.', storage: 'Ngăn mát, dùng trong 2 tuần.', origin: 'New Zealand.', farm: 'nz', batchStorage: 'Bảo quản mát 0–4°C' },
  { slug: 'mit-thai', sku: 'SP-MIT', name: 'Mít Thái múi vàng', cat: 'trai-cay', price: 42000, unit: 'kg', shelf: 5,
    desc: 'Mít Thái múi vàng dày cơm, ngọt đậm, ít xơ — bán cả múi đã tách.', storage: 'Ngăn mát, dùng trong 2 ngày sau khi tách.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Bảo quản mát 8–12°C' },
  { slug: 'na-dai-loan', sku: 'SP-NA', name: 'Na Đài Loan', cat: 'trai-cay', price: 68000, unit: 'kg', shelf: 6,
    desc: 'Na Đài Loan quả mắt to, thịt trắng dẻo, ngọt và thơm; chín đều sau 1–2 ngày để nơi mát.', storage: 'Nhiệt độ phòng đến khi mềm, sau đó ngăn mát.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Bảo quản mát 12–15°C' },
  { slug: 'dua-xiem', sku: 'SP-DUAXIEM', name: 'Dừa xiêm xanh', cat: 'trai-cay', price: 25000, unit: 'quả', shelf: 12,
    desc: 'Dừa xiêm nước ngọt tự nhiên, gọt sẵn phần cuống để uống ngay.', storage: 'Nơi thoáng mát, dùng trong 3 ngày.', origin: 'Bến Tre.', farm: 'bt', batchStorage: 'Bảo quản mát 10–12°C' },

  // ---- Rau củ ----
  { slug: 'ot-chuong', sku: 'SP-OTCHUONG', name: 'Ớt chuông', cat: 'rau-cu', price: 45000, unit: 'kg', shelf: 10,
    desc: 'Ớt chuông đỏ vàng, giòn, vị ngọt dịu — xào hoặc ăn sống trong salad.', storage: 'Ngăn mát tủ lạnh.', origin: 'Lâm Đồng.', farm: 'ld', batchStorage: 'Bảo quản mát 8–10°C' },
  { slug: 'ca-tim', sku: 'SP-CATIM', name: 'Cà tím', cat: 'rau-cu', price: 22000, unit: 'kg', shelf: 8,
    desc: 'Cà tím quả chắc, ruột trắng ít hạt — nướng, kho hay xào đều hợp.', storage: 'Nơi mát, dùng trong 4–5 ngày.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Bảo quản mát 10–12°C' },
  { slug: 'sup-lo', sku: 'SP-SUPLO', name: 'Súp lơ', cat: 'rau-cu', price: 38000, unit: 'kg', shelf: 8,
    desc: 'Súp lơ hoa trắng đều, bông chắc — luộc, xào hoặc làm món nướng.', storage: 'Ngăn mát, dùng trong 5 ngày.', origin: 'Lâm Đồng.', farm: 'ld', batchStorage: 'Bảo quản mát 0–4°C' },
  { slug: 'bap-cai', sku: 'SP-BAPCAI', name: 'Bắp cải', cat: 'rau-cu', price: 19000, unit: 'kg', shelf: 14,
    desc: 'Bắp cải cuộn chắc, lá giòn — luộc, xào hay muối chua.', storage: 'Nơi mát, tránh ánh nắng.', origin: 'Hải Dương.', farm: 'hd', batchStorage: 'Bảo quản mát 0–4°C' },
  { slug: 'khoai-tay', sku: 'SP-KHOAIY', name: 'Khoai tây', cat: 'rau-cu', price: 26000, unit: 'kg', shelf: 30,
    desc: 'Khoai tây củ đều, ruột vàng — chiên, hầm hoặc nghiền.', storage: 'Nơi khô mát, không để cạnh hành tây.', origin: 'Đà Lạt.', farm: 'ld', batchStorage: 'Nơi khô mát 10–15°C, tránh ánh sáng' },
  { slug: 'khoai-lang', sku: 'SP-KHOAIL', name: 'Khoai lang mật', cat: 'rau-cu', price: 24000, unit: 'kg', shelf: 21,
    desc: 'Khoai lang mật ruột vàng, luộc hay nướng đều dẻo ngọt tự nhiên.', storage: 'Nơi khô thoáng.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Nơi khô thoáng 15–20°C' },
  { slug: 'hanh-la', sku: 'SP-HANHLA', name: 'Hành lá', cat: 'rau-cu', price: 15000, unit: 'bó', shelf: 5,
    desc: 'Hành lá bó chắc, thân trắng dài — phi thơm hay rắc canh.', storage: 'Ngăn mát, bọc giấy.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Bảo quản mát 2–4°C' },
  { slug: 'rau-muong-bo', sku: 'SP-MONGTOI', name: 'Rau muống', cat: 'rau-cu', price: 13000, unit: 'bó', shelf: 4,
    desc: 'Rau muống non, ngọn mập — xào tỏi hoặc luộc chấm kho quẹt. Bó khoảng 500 g.', storage: 'Ngăn mát, dùng trong 2 ngày.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Bảo quản mát 2–4°C' },
  { slug: 'bi-xanh', sku: 'SP-BIXANH', name: 'Bí xanh', cat: 'rau-cu', price: 17000, unit: 'kg', shelf: 20,
    desc: 'Bí xanh non, ruột trắng mềm — nấu canh tôm hoặc xào.', storage: 'Nơi mát, tránh va đập.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Nơi mát 10–15°C' },

  // ---- Nấm ----
  { slug: 'nam-kim-cham', sku: 'SP-NAMKIM', name: 'Nấm kim châm', cat: 'nam', price: 15000, unit: 'gói', shelf: 14,
    desc: 'Nấm kim châm trắng, sợi dài — lẩu, nướng giấy bạc hoặc xào bơ. Gói 150 g.', storage: 'Ngăn mát 2–4°C.', origin: 'Trang trại nấm Hưng Yên.', farm: 'nam', batchStorage: 'Bảo quản mát 2–4°C' },
  { slug: 'nam-huong', sku: 'SP-NAMHUONG', name: 'Nấm hương', cat: 'nam', price: 65000, unit: 'kg', shelf: 10,
    desc: 'Nấm hương tươi mũ dày, thơm đậm — xào, kho hay nấu nước dùng.', storage: 'Ngăn mát, dùng trong 5 ngày.', origin: 'Trang trại nấm Hưng Yên.', farm: 'nam', batchStorage: 'Bảo quản mát 2–4°C' },
  { slug: 'nam-dui-ga', sku: 'SP-NAMGIA', name: 'Nấm đùi gà', cat: 'nam', price: 55000, unit: 'kg', shelf: 12,
    desc: 'Nấm đùi gà thân trắng chắc, thịt giòn — nướng mỡ hành hoặc áp chảo.', storage: 'Ngăn mát, dùng trong 6 ngày.', origin: 'Trang trại nấm Hưng Yên.', farm: 'nam', batchStorage: 'Bảo quản mát 2–4°C' },

  // ---- Gạo ----
  { slug: 'gao-lut', sku: 'SP-GAOLUT', name: 'Gạo lứt huyết rồng', cat: 'gao-ngu-coc', price: 32000, unit: 'kg', shelf: 180,
    desc: 'Gạo lứt huyết rồng còn cám, cơm dẻo chắc, giàu chất xơ — vo kỹ rồi nấu như gạo thường.', storage: 'Nơi khô ráo, đậy kín.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Nơi khô ráo, đậy kín' },
  { slug: 'gao-jasmine', sku: 'SP-GAOJA', name: 'Gạo thơm Jasmine', cat: 'gao-ngu-coc', price: 26000, unit: 'kg', shelf: 180,
    desc: 'Gạo thơm Jasmine hạt dài, cơm mềm thơm nhẹ — dùng hằng ngày.', storage: 'Nơi khô ráo, tránh ẩm.', origin: 'An Giang.', farm: 'ag', batchStorage: 'Nơi khô ráo, tránh ẩm' },
  { slug: 'yen-mach', sku: 'SP-YENMACH', name: 'Yến mạch cán dẹt', cat: 'ngu-coc', price: 68000, unit: 'gói', shelf: 240,
    desc: 'Yến mạch cán dẹt nguyên hạt, nấu cháo hoặc ngâm sữa qua đêm. Gói 500 g.', storage: 'Nơi khô mát, đậy kín sau khi mở.', origin: 'Nhập khẩu.', farm: 'nk', batchStorage: 'Nơi khô mát, đậy kín' },
  { slug: 'hat-dieu', sku: 'SP-HATDIEU', name: 'Hạt điều rang bơ', cat: 'ngu-coc', price: 95000, unit: 'hộp', shelf: 120,
    desc: 'Hạt điều rang bơ, hạt to đều — dùng làm quà hoặc ăn vặt. Hộp 250 g.', storage: 'Hộp kín, tránh nắng.', origin: 'Bình Phước.', farm: 'bp', batchStorage: 'Nơi khô mát, hộp kín' },

  // ---- Các loại đậu ----
  { slug: 'dau-xanh', sku: 'SP-DAUXANH', name: 'Đậu xanh nguyên vỏ', cat: 'cac-loai-dau', price: 42000, unit: 'kg', shelf: 240,
    desc: 'Đậu xanh hạt mẩy, vỏ xanh đều — nấu chè, làm giá hoặc nhân bánh.', storage: 'Nơi khô ráo, đậy kín.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Nơi khô ráo, đậy kín' },
  { slug: 'dau-den', sku: 'SP-DAUDEN', name: 'Đậu đen xanh lòng', cat: 'cac-loai-dau', price: 48000, unit: 'kg', shelf: 240,
    desc: 'Đậu đen xanh lòng, hạt nhỏ — nấu chè hoặc nấu nước uống.', storage: 'Nơi khô ráo.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Nơi khô ráo, đậy kín' },
  { slug: 'dau-do', sku: 'SP-DAUDO', name: 'Đậu đỏ', cat: 'cac-loai-dau', price: 56000, unit: 'kg', shelf: 240,
    desc: 'Đậu đỏ hạt lớn, chắc — nấu chè, hầm xương hoặc trộn mứt.', storage: 'Nơi khô ráo, đậy kín.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Nơi khô ráo, đậy kín' },
  { slug: 'dau-tuong', sku: 'SP-DAUTUONG', name: 'Đậu nành', cat: 'cac-loai-dau', price: 38000, unit: 'kg', shelf: 240,
    desc: 'Đậu nành hạt tròn, protein cao — làm sữa đậu hoặc nấu tương.', storage: 'Nơi khô ráo.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Nơi khô ráo, đậy kín' },
  { slug: 'dau-phong', sku: 'SP-DAUPHONG', name: 'Đậu phộng nhân đỏ', cat: 'cac-loai-dau', price: 65000, unit: 'kg', shelf: 180,
    desc: 'Đậu phộng nhân đỏ, hạt chắc — rang hoặc làm bơ đậu phộng.', storage: 'Nơi khô mát, hộp kín.', origin: 'Hưng Yên.', farm: 'hy', batchStorage: 'Nơi khô mát, hộp kín' },

  // ---- Đặc sản Hưng Yên ----
  { slug: 'mat-ong-hoa-nhan', sku: 'SP-MATONGNHAN', name: 'Mật ong hoa nhãn', cat: 'dac-san', price: 165000, unit: 'chai', shelf: 365,
    desc: 'Mật ong hoa nhãn Hưng Yên, màu vàng sậm, thơm mùi hoa — dùng pha nước hoặc chế biến. Chai 500 ml.', storage: 'Nơi thoáng, tránh nắng trực tiếp.', origin: 'Hưng Yên.', farm: 'cs', batchStorage: 'Nơi thoáng mát, tránh nắng trực tiếp' },
  { slug: 'tuong-ban', sku: 'SP-TUONGBAN', name: 'Tương bần', cat: 'dac-san', price: 45000, unit: 'chai', shelf: 180,
    desc: 'Tương bần ủ đậu nành và gạo nếp, vị đậm mặn ngọt — chấm rau hay kho cá. Chai 500 ml (sản phẩm chế biến).', storage: 'Nơi mát, đậy kín sau khi mở.', origin: 'Bần Yên Nhân, Hưng Yên.', farm: 'cs', batchStorage: 'Nơi mát, đậy kín sau khi mở' },
  { slug: 'banh-dau-xanh', sku: 'SP-BANHDAUX', name: 'Bánh đậu xanh', cat: 'dac-san', price: 85000, unit: 'hộp', shelf: 45,
    desc: 'Bánh đậu xanh Hưng Yên, bột mịn, ngọt nhẹ — hộp 500 g dùng làm quà.', storage: 'Nơi khô mát, tránh ẩm.', origin: 'Hưng Yên.', farm: 'cs', batchStorage: 'Nơi khô mát, tránh ẩm' },
]

/** Demo ratings: a handful of DEMO orders get a DEMO review, so the star average is real data. */
const REVIEWS: Record<string, { rating: number; comment: string }> = {
  'tao-do': { rating: 5, comment: 'Táo giòn, ngọt vừa, đóng hộp cẩn thận.' },
  'ot-chuong': { rating: 4, comment: 'Ớt tươi, màu đẹp, giao nhanh.' },
  'nam-kim-cham': { rating: 5, comment: 'Nấm trắng tươi, nấu lẩu rất ngọt.' },
  'mat-ong-hoa-nhan': { rating: 5, comment: 'Mật sánh, thơm mùi hoa nhãn, đóng chai kỹ.' },
  'tuong-ban': { rating: 4, comment: 'Đúng vị tương bần, mặn vừa.' },
  'dau-xanh': { rating: 4, comment: 'Đậu mẩy, nấu chè nhanh mềm.' },
  'rau-muong-bo': { rating: 5, comment: 'Rau non, bó chắc, giao trong ngày.' },
  'mit-thai': { rating: 4, comment: 'Mít ngọt, múi dày, giao đúng hẹn.' },
  'le-han-quoc': { rating: 5, comment: 'Lê giòn mọng nước, quả đều.' },
}

export async function main() {
  if (config.isProd) throw new Error('Demo seed is disabled in production')
  const admin = await one<{ id: string }>(`SELECT id FROM users WHERE role='ADMIN' ORDER BY created_at LIMIT 1`)
  if (!admin) throw new Error('No ADMIN user: run the normal seed first.')
  const warehouse = await one<{ id: string }>(`SELECT id FROM warehouses ORDER BY code LIMIT 1`)
  if (!warehouse) throw new Error('No warehouse: run the normal seed first.')
  const customers = await q<{ id: string }>(
    `SELECT id FROM users WHERE role='CUSTOMER' ORDER BY created_at LIMIT 2`,
  )
  if (!customers.length) throw new Error('No CUSTOMER users: run the normal seed first.')

  // Departments: `seed.ts` owns four of them, the two new groups are added here.
  for (const c of CATEGORIES) {
    await q(
      `INSERT INTO categories (slug, name, description, sort_order) VALUES ($1,$2,$3,$4)
       ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description, sort_order=EXCLUDED.sort_order`,
      [c.slug, c.name, c.desc, c.order],
    )
  }
  // Department tiles: a photo per slug, so every tile on the home page has artwork.
  for (const c of CATEGORIES) {
    await q(`UPDATE categories SET image_url=$2 WHERE slug=$1`, [c.slug, `/images/categories/${c.slug}.jpg`])
  }

  let supplier = await one<{ id: string }>(`SELECT id FROM suppliers WHERE code='NCC-HY-001'`)
  if (!supplier) {
    supplier = await one<{ id: string }>(
      `INSERT INTO suppliers (code, name, business_type, contact_name, contact_phone, contact_email)
       VALUES ('NCC-HY-001','HTX Rau an toàn Hưng Yên','Hợp tác xã','Đỗ Văn Hợp','0912555777','hop@htx-hungyen.vn')
       ON CONFLICT (code) DO NOTHING RETURNING id`,
    )
    supplier = supplier ?? (await one<{ id: string }>(`SELECT id FROM suppliers WHERE code='NCC-HY-001'`))!
  }
  // One farm per origin region: the passport must not show a Hưng Yên orchard for imported fruit.
  const farmIds = new Map<FarmKey, string>()
  for (const key of new Set(PRODUCTS.map((p) => p.farm))) {
    farmIds.set(key, await ensureFarm(key, supplier.id))
  }

  let added = 0
  for (const p of PRODUCTS) {
    const category = await one<{ id: string }>(`SELECT id FROM categories WHERE slug=$1`, [p.cat])
    if (!category) throw new Error(`Missing category ${p.cat}`)

    let product = await one<{ id: string }>(`SELECT id FROM products WHERE slug=$1 OR sku=$2`, [p.slug, p.sku])
    if (!product) {
      product = await one<{ id: string }>(
        `INSERT INTO products (category_id, sku, slug, name, description, storage, origin_note, unit, base_price_vnd, shelf_life_days, is_demo)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true) RETURNING id`,
        [category.id, p.sku, p.slug, p.name, p.desc, p.storage, p.origin, p.unit, p.price, p.shelf],
      )
      added++
    }
    const productId = product!.id
    await q(`UPDATE products SET is_demo=true, category_id=$2 WHERE id=$1`, [productId, category.id])
    await q(
      `INSERT INTO product_images (product_id, url, alt, sort_order)
       SELECT $1,$2,$3,0 WHERE NOT EXISTS (SELECT 1 FROM product_images WHERE product_id=$1 AND sort_order=0)`,
      [productId, `/images/products/${p.slug}.jpg`, p.name],
    )

    const code = p.sku.replace('SP-', '')
    // Pack/harvest day: at most a third of the shelf life ago (capped), so expiry = pack + shelf stays in the future.
    const packOff = -Math.min(Math.floor(p.shelf / 3), 50)
    const seasonCode = `SS-DEMO-${code}`
    let season = await one<{ id: string }>(`SELECT id FROM crop_seasons WHERE code=$1`, [seasonCode])
    if (!season) {
      season = await one<{ id: string }>(
        `INSERT INTO crop_seasons (farm_id, product_id, code, variety, area_ha, sown_at, expected_harvest_at, status)
         VALUES ($1,$2,$3,$6,1,$4,$5,'HARVESTED') RETURNING id`,
        [farmIds.get(p.farm)!, productId, seasonCode, iso(-90), iso(packOff), p.name],
      )
      await q(
        `INSERT INTO cultivation_logs (season_id, activity, activity_at, performer, materials, note) VALUES
           ($1,'SOWING',$2,'Tổ kỹ thuật','Hạt/cây giống','Xuống giống theo lịch vụ'),
           ($1,'FERTILIZING',$3,'Tổ kỹ thuật','Phân hữu cơ vi sinh','Bón thúc'),
           ($1,'HARVEST',$4,'Tổ thu hoạch','Thu hoạch tay','Chọn lô đạt tiêu chuẩn bán')`,
        [season!.id, iso(-90), iso(-70), iso(packOff)],
      )
    }

    const batchCode = `LO-DEMO-${code}`
    let batch = await one<{ id: string }>(`SELECT id FROM batches WHERE code=$1`, [batchCode])
    if (!batch) {
      batch = await one<{ id: string }>(
        `INSERT INTO batches (season_id, product_id, code, harvest_date, pack_date, expiry_date, harvested_qty,
                              storage_condition, quality_status, publication_status, safety_status, published_at, published_by, is_demo)
         VALUES ($1,$2,$3,$4,$4,$5,$6,$7,'PASS','PUBLISHED','NORMAL',now(),$8,true) RETURNING id`,
        [season!.id, productId, batchCode, iso(packOff), iso(packOff + p.shelf), 120, p.batchStorage, admin.id],
      )
      await q(
        `INSERT INTO qr_codes (batch_id, token) VALUES ($1,$2)`,
        [batch!.id, `demo-${p.slug}`],
      )
      await q(
        `INSERT INTO inventory (warehouse_id, batch_id, on_hand_qty, reserved_qty, received_at) VALUES ($1,$2,$3,0,$4)`,
        [warehouse.id, batch!.id, 120, iso(packOff)],
      )
      await q(
        `INSERT INTO stock_movements (warehouse_id, batch_id, type, quantity, on_hand_after, reason, source_type, actor_id)
         VALUES ($1,$2,'IN',120,120,'Nhập kho ban đầu','RECEIPT',$3)`,
        [warehouse.id, batch!.id, admin.id],
      )
      await q(
        `INSERT INTO batch_events (batch_id, type, title, description, actor_id) VALUES
           ($1,'HARVEST','Thu hoạch','Thu hoạch và phân loại tại vườn',$2),
           ($1,'LAB_PASS','Kiểm nghiệm đạt (DEMO)','Phiếu minh hoạ, không phải chứng từ thật',$2),
           ($1,'PUBLISHED','Công khai hồ sơ lô','Đủ điều kiện công khai',$2)`,
        [batch!.id, admin.id],
      )
    }
    // Same gate as the API: a sellable lot needs an effective PASS test. Ours is flagged DEMO.
    await addDemoLabTest(batch!.id, admin.id, iso(packOff), iso(Math.min(packOff + 1, 0)))

    const review = REVIEWS[p.slug]
    if (review) {
      const existing = await one<{ id: string }>(`SELECT id FROM reviews WHERE product_id=$1 AND is_demo`, [productId])
      if (!existing) {
        const customer = customers[added % customers.length]!
        const orderCode = `AGM-DEMO-${code}`
        let order = await one<{ id: string }>(`SELECT id FROM orders WHERE code=$1`, [orderCode])
        if (!order) {
          order = await one<{ id: string }>(
            `INSERT INTO orders (code, customer_id, status, payment_method, payment_status, address_snapshot,
                                 gross_subtotal_vnd, batch_discount_vnd, subtotal_vnd, discount_vnd, ship_fee_vnd, total_vnd, placed_at, is_demo)
             VALUES ($1,$2,'COMPLETED','COD','PAID',$3,$4::int,0,$4::int,0,$5::int,$4::int+$5::int,
                     LEAST(now(), ($6::date + time '09:00') AT TIME ZONE 'Asia/Ho_Chi_Minh'),true) RETURNING id`,
            // Placed on the lot's pack day, never before the goods existed.
            [orderCode, customer.id, JSON.stringify({ province: 'Tỉnh Hưng Yên', ward: 'Phường Phố Hiến', street: '12 Lý Thường Kiệt' }), p.price, p.price >= 500_000 ? 0 : 20_000, iso(packOff)],
          )
        }
        const line = await one<{ id: string }>(
          `INSERT INTO order_lines (order_id, product_id, product_name, sku, unit, unit_price_vnd, quantity, total_vnd)
           VALUES ($1,$2,$3,$4,$5,$6,1,$6) RETURNING id`,
          [order!.id, productId, p.name, p.sku, p.unit, p.price],
        )
        // The sale is a real chain: the lot leaves stock and the shipment is delivered.
        await q(
          `INSERT INTO order_line_allocations (order_line_id, warehouse_id, batch_id, reserved_qty, shipped_qty, unit_price_vnd, discount_vnd, status)
           VALUES ($1,$2,$3,1,1,$4,0,'ACTIVE')`,
          [line!.id, warehouse.id, batch!.id, p.price],
        )
        await q(
          `WITH stock AS (
             UPDATE inventory SET on_hand_qty=on_hand_qty-1 WHERE warehouse_id=$1 AND batch_id=$2 RETURNING on_hand_qty)
           INSERT INTO stock_movements (warehouse_id, batch_id, type, quantity, on_hand_after, reason, source_type, source_id, actor_id)
           SELECT $1,$2,'OUT',1,on_hand_qty,$3,'ORDER',$4,$5 FROM stock`,
          [warehouse.id, batch!.id, `Xuất cho đơn ${orderCode}`, order!.id, admin.id],
        )
        await q(
          `INSERT INTO shipments (order_id, carrier, tracking_code, status, shipped_at, delivered_at)
           SELECT id, 'Giao nội bộ', 'NB-' || code, 'DELIVERED', placed_at, placed_at FROM orders WHERE id=$1
           ON CONFLICT (order_id) DO NOTHING`,
          [order!.id],
        )
        await q(
          `INSERT INTO reviews (customer_id, order_line_id, product_id, rating, comment, created_at, is_demo)
           VALUES ($1,$2,$3,$4,$5,now(),true)`,
          [customer.id, line!.id, productId, review.rating, review.comment],
        )
      }
    }
  }
  // A DEMO review order is inserted with payment_status='PAID'; without a matching payment row the
  // admin order page showed "PAID" with nothing collected, and COD then looked collectable again.
  await q(
    `INSERT INTO payments (order_id, method, amount_vnd, status, paid_at, reference, recorded_by)
     SELECT o.id, 'COD', o.total_vnd, 'PAID', o.placed_at, 'PT-' || o.code, $1
       FROM orders o
      WHERE o.code LIKE 'AGM-DEMO-%' AND o.payment_status='PAID'
        AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id)`,
    [admin.id],
  )

  console.log(`demo v7.1: ${added} sản phẩm mới, ${PRODUCTS.length} sản phẩm demo, ${Object.keys(REVIEWS).length} đánh giá demo`)
}

if (process.argv[1]?.endsWith('seed-demo-v71.ts')) {
  await main()
  await pool.end()
}

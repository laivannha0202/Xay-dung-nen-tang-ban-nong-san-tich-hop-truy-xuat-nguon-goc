/**
 * Playwright E2E against the real local stack (API :4000, shop :3000, admin :3001).
 * Bring the servers up first: pnpm db:up, pnpm api, pnpm shop, pnpm admin.
 *
 *   pnpm e2e:local
 *   PLAYWRIGHT_CHROMIUM=/path/to/chrome.exe   explicit browser binary
 *
 * Bundled Chromium is used when installed; otherwise any ms-playwright build,
 * then the system Edge/Chrome — no download step is required.
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const SHOP = process.env.SHOP_URL ?? 'http://localhost:3000'
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001'
const CUSTOMER = { email: 'khach1@example.com', password: 'Khach@123456' }
const ADMIN_USER = { email: 'admin@agrimarket.vn', password: 'Admin@123456' }

/** Fallback chain: env override → installed Playwright builds → system Chrome/Edge. */
function findChromium() {
  if (process.env.PLAYWRIGHT_CHROMIUM) return process.env.PLAYWRIGHT_CHROMIUM
  const store = process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'ms-playwright')
  if (store && existsSync(store)) {
    const exe = process.platform === 'win32' ? 'chrome.exe' : 'chrome'
    for (const dir of readdirSync(store).filter((d) => d.startsWith('chromium-')).sort().reverse()) {
      const hit = [
        join(store, dir, 'chrome-win64', exe),
        join(store, dir, 'chrome-linux', exe),
        join(store, dir, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
      ].find(existsSync)
      if (hit) return hit
    }
  }
  const system = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].find(existsSync)
  return system ?? undefined
}

const steps = []
const step = (name, ok, note = '') => {
  steps.push({ name, ok, note })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? ` :: ${note}` : ''}`)
}

const executablePath = findChromium()
const browser = await chromium.launch(executablePath ? { executablePath } : {})
const errors = []
async function openSession() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  context.on('weberror', (e) => errors.push(e.error().message))
  context.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  context.on('response', (r) => {
    if (r.status() === 401 || r.status() >= 500) errors.push(`${r.status()} ${r.url()}`)
  })
  return context.newPage()
}
let page = await openSession()

try {
  // 1. Shop reachable -----------------------------------------------------------
  const home = await page.goto(SHOP, { waitUntil: 'domcontentloaded' })
  step('shop home', home?.status() === 200, `${home?.status()} ${await page.title()}`)

  // 2. Log in from a public QR, keeping the original token in the return URL.
  const qrPath = '/t/demo-ca-chua-lo-0001'
  await page.goto(`${SHOP}${qrPath}`, { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: 'Đăng nhập', exact: true }).last().click()
  await page.fill('#email', CUSTOMER.email)
  await page.fill('#password', CUSTOMER.password)
  await page.locator('form').getByRole('button', { name: 'Đăng nhập' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/dang-nhap'), { timeout: 20_000 })
  step('login returns to the original QR', new URL(page.url()).pathname === qrPath, new URL(page.url()).pathname)
  const complaint = page.locator('form:visible').filter({ hasText: 'Báo cáo vấn đề cho lô' })
  await complaint.getByLabel('Mô tả', { exact: true }).fill('Thử gửi một khiếu nại gắn với đúng lô qua tem QR.')
  await complaint.getByLabel('Ảnh đính kèm (JPG hoặc PNG)').setInputFiles({
    name: 'qa.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X3ioAAAAASUVORK5CYII=', 'base64'),
  })
  // Measure the actual file control, not the success card rendered after submission.
  for (const width of [320, 360, 390, 414]) {
    await page.setViewportSize({ width, height: 844 })
    const fits = await complaint.getByLabel('Ảnh đính kèm (JPG hoặc PNG)').evaluate((input) =>
      document.documentElement.scrollWidth <= innerWidth && input.getBoundingClientRect().right <= innerWidth,
    )
    step(`QR complaint fits ${width}px`, fits)
    if (width === 390 && process.env.AGRI_E2E_EVIDENCE) {
      await page.screenshot({ path: join(process.env.AGRI_E2E_EVIDENCE, 'readiness-web-trace-390.png'), fullPage: true })
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  await complaint.getByRole('button', { name: 'Gửi khiếu nại' }).click()
  const backToTrace = page.getByRole('link', { name: 'Về trang truy xuất' })
  await backToTrace.waitFor()
  step('QR complaint with image returns to original token', (await backToTrace.getAttribute('href')) === qrPath)
  await backToTrace.click()

  // 3. Add an in-stock product to the cart ---------------------------------------
  const product = await (await fetch('http://127.0.0.1:4000/api/v1/products?limit=50')).json()
  const item = product.data.find((p) => p.available > 0)
  await page.goto(`${SHOP}/san-pham/${item.slug}`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Thêm vào giỏ/ }).click()
  await page.getByRole('button', { name: 'Đã thêm vào giỏ' }).waitFor()
  await page.goto(`${SHOP}/gio-hang`, { waitUntil: 'networkidle' })
  const checkoutLink = page.getByRole('link', { name: /Tiến hành đặt hàng/ })
  const ok = await checkoutLink.waitFor({ timeout: 15_000 }).then(() => true).catch(() => false)
  step('cart', ok, item.slug)

  // 4. Checkout: pick a ward by diacritic-free search, then save the address -----
  await page.goto(`${SHOP}/thanh-toan`, { waitUntil: 'networkidle' })
  const existing = page.locator('input[name="address"]').first()
  if (await existing.count()) {
    await existing.check()
    step('address saved', true, 'existing address reused')
  } else {
    await page.getByRole('button', { name: /Thêm địa chỉ/ }).click()
    await page.fill('#co-ward', 'nhu quynh')
    await page.getByRole('option', { name: /Như Quỳnh/ }).click()
    await page.fill('input[name="recipient_name"]', 'Khách E2E')
    await page.fill('input[name="phone"]', '0912345678')
    await page.fill('input[name="street_detail"]', '12 Đường Làng')
    await page.getByRole('button', { name: 'Lưu địa chỉ' }).click()
    await page.waitForSelector('input[name="address"]:checked', { timeout: 20_000 })
    step('address saved', true, 'Như Quỳnh')
  }

  // 5. Preview settled (fee + allocation known) then place the order --------------
  await page.getByRole('button', { name: /Xác nhận đặt hàng/ }).click({ timeout: 20_000 })
  await page.waitForURL(/dat-hang-thanh-cong/, { timeout: 30_000 })
  const orderPath = new URL(page.url()).pathname
  step('place order', true, orderPath)

  const orderBody = await page.textContent('body')
  step('order confirmation rendered', /AGM-\d{4}-\d{4,}/.test(orderBody ?? ''), orderBody?.match(/AGM-\d{4}-\d{4,}/)?.[0])

  // 7. Admin login ---------------------------------------------------------------
  // The order page still hydrates its cart. Never revoke its cookies to sign in another user.
  page = await openSession()
  await page.goto(`${ADMIN}/dang-nhap`, { waitUntil: 'networkidle' })
  await page.fill('#email', ADMIN_USER.email)
  await page.fill('#password', ADMIN_USER.password)
  await page.locator('form').getByRole('button', { name: 'Đăng nhập' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/dang-nhap'), { timeout: 20_000 })
  step('login admin', true, new URL(page.url()).pathname)
  const guardPage = await page.context().newPage()
  try {
    await guardPage.goto(`${SHOP}/thanh-toan`, { waitUntil: 'domcontentloaded' })
    const redirected = await guardPage.waitForURL((url) => url.pathname === '/dang-nhap', { timeout: 15_000 })
      .then(() => true).catch(() => false)
    step('checkout redirects admin to customer login', redirected, new URL(guardPage.url()).pathname)
  } finally {
    await guardPage.close()
  }

  // 8. Service-area console lists 104 wards --------------------------------------
  await page.goto(`${ADMIN}/admin/cai-dat`, { waitUntil: 'networkidle' })
  const wardRows = page
    .locator('section', { hasText: 'Vùng giao hàng Hưng Yên' })
    .locator('tbody tr')
  const listed = await wardRows.nth(103).waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
  step('admin service area console', listed, `${await wardRows.count()} ward rows`)
  await page.goto(`${ADMIN}/admin/kho`, { waitUntil: 'networkidle' })
  step('admin warehouse actions and reconciliation are visible',
    await page.getByRole('button', { name: /Điều chuyển kho/ }).isVisible()
    && await page.getByRole('button', { name: /Ghi nhận kiểm kê/ }).isVisible()
    && await page.getByRole('heading', { name: 'Đối soát tồn kho' }).isVisible())
  if (process.env.AGRI_E2E_EVIDENCE) {
    await page.screenshot({ path: join(process.env.AGRI_E2E_EVIDENCE, 'readiness-admin-warehouse.png'), fullPage: true })
  }

  // 9. Dashboard 14-day chart: a non-zero day must paint a visible bar ----------
  await page.goto(`${ADMIN}/admin`, { waitUntil: 'networkidle' })
  const bars = await page.$$eval('[data-testid="orders-bar"]', (els) =>
    els.map((e) => ({ orders: Number(e.dataset.orders), h: e.getBoundingClientRect().height, w: e.getBoundingClientRect().width })),
  )
  const peak = Math.max(...bars.map((b) => b.orders))
  const visible = bars.filter((b) => b.orders > 0 && b.h > 4 && b.w > 0)
  step('dashboard chart bars', peak > 0 && visible.length > 0, `${bars.length} days, peak ${peak}, ${visible.length} bars >4px`)
} catch (e) {
  step('e2e aborted', false, e.message.split('\n')[0])
} finally {
  await browser.close()
}

step('no browser errors, unauthorized requests or server failures', errors.length === 0)
const bad = steps.filter((s) => !s.ok)
if (errors.length) console.log(`\npage errors: ${[...new Set(errors)].slice(0, 5).join(' | ')}`)
console.log(`\n${steps.length - bad.length}/${steps.length} steps passed`)
process.exit(bad.length ? 1 : 0)

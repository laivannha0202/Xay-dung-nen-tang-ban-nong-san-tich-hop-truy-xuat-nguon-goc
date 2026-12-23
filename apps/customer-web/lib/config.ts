/** The storefront never renders admin links; this is the only cross-site URL it knows. */
export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? 'http://localhost:4000/api/v1'
export const ADMIN_WEB = process.env.NEXT_PUBLIC_ADMIN_WEB ?? 'http://localhost:3001'

/**
 * Uploads live on the API origin (`/api/v1/uploads/:name`), seed images in the Next public dir.
 * Only public storefront assets go through the image optimizer, never API uploads.
 */
export const mediaUrl = (url: string | null | undefined): string | null =>
  url && url.startsWith('/uploads/') ? `${API_BASE}${url}` : (url ?? null)

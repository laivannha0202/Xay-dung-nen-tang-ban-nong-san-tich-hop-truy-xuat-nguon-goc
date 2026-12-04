import Constants from 'expo-constants'

/**
 * API base: explicit EXPO_PUBLIC_API_BASE wins, else app.json `extra.apiBase`, else the host
 * that served this bundle (a phone that loaded the app from 192.168.x.x can reach the API there
 * too — `localhost` would be the phone itself).
 */
const devHost = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost'

export const API_BASE =
  process.env.EXPO_PUBLIC_API_BASE ??
  (Constants.expoConfig?.extra?.apiBase as string | undefined) ??
  `http://${devHost}:4000/api/v1`

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

let token: string | null = null
export const setToken = (v: string | null) => {
  token = v
}
export const getToken = () => token

interface Init extends Omit<RequestInit, 'body'> {
  body?: unknown
}

/** Bearer-authenticated JSON call; the token is held in memory + SecureStore by the caller. */
export async function api<T>(path: string, init: Init = {}): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' }
  const multipart = init.body instanceof FormData
  if (init.body !== undefined && !multipart) headers['content-type'] = 'application/json'
  if (token) headers.authorization = `Bearer ${token}`
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      body: multipart ? init.body as FormData : init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch {
    // Network failure gets its own code: the caller cannot know whether the server acted.
    throw new ApiError(0, 'NETWORK', 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.')
  }
  const data = (await res.json().catch(() => null)) as
    | { error?: { code: string; message: string; field_errors?: Record<string, string> } }
    | null
  if (!res.ok) {
    const e = data?.error
    throw new ApiError(res.status, e?.code ?? 'UNKNOWN', e?.message ?? 'Đã xảy ra lỗi.', e?.field_errors)
  }
  return data as T
}

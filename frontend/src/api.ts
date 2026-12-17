export type User = { id: string; username: string; display_name: string; csrf_token: string }
export type Point = [number, number]
export type Boundary = { type: 'Polygon'; coordinates: Point[][] }
export type Season = { id: string; crop: string; sowing_date: string; end_date: string | null }
export type Farm = { id: string; name: string; area_m2: number; boundary_version: number; boundary: Boundary; seasons?: Season[] }
export type Version = { version: number; area_m2: number; valid_from: string; boundary: Boundary }

let csrf = ''
export function session(user: User | null) { csrf = user?.csrf_token || '' }
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export async function api<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api' + path, {
      method, credentials: 'same-origin', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    })
  } catch { throw new ApiError(0, 'Could not reach the app. Check the connection and try again.') }
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('session-expired'))
    let message = 'Something went wrong. Please try again.'
    try {
      const body = await response.json()
      if (typeof body.detail === 'string') message = body.detail
      else if (Array.isArray(body.detail)) message = body.detail.map((e: { field: string; message: string }) =>
        e.field + ' — ' + e.message.replace('Value error, ', '')).join(' ')
    } catch { /* Proxy may return HTML during downtime. */ }
    throw new ApiError(response.status, message)
  }
  return response.status === 204 ? undefined as T : response.json()
}
export const acres = (area: number) => (area / 4046.8564224).toLocaleString(undefined, { maximumFractionDigits: 3 })
export const hectares = (area: number) => (area / 10000).toLocaleString(undefined, { maximumFractionDigits: 3 })

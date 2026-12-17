export type State = 'checking' | 'online' | 'offline' | 'unknown'
export type Services = [State, State, State, State]

export const checking: Services = ['online', 'checking', 'checking', 'checking']

export async function checkServices(): Promise<Services> {
  try {
    const response = await fetch('/api/health', {
      cache: 'no-store', signal: AbortSignal.timeout(6500),
    })
    const data = await response.json()
    if (response.status === 200 && data.status === 'healthy' &&
        data.database === 'connected' && data.postgis === 'available') {
      return ['online', 'online', 'online', 'online']
    }
    if (response.status === 503 && data.status === 'unhealthy') {
      if (data.database === 'unavailable' && data.postgis === 'unknown') {
        return ['online', 'online', 'offline', 'unknown']
      }
      if (data.database === 'connected' && data.postgis === 'unavailable') {
        return ['online', 'online', 'online', 'offline']
      }
    }
  } catch {
    // A network error or a non-JSON proxy response cannot confirm database health.
  }
  return ['online', 'offline', 'unknown', 'unknown']
}

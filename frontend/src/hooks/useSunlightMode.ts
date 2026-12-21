import { useEffect, useState } from 'react'

const SUNLIGHT_KEY = 'chm_sunlight_mode'

export function useSunlightMode(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SUNLIGHT_KEY) === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    try {
      window.localStorage.setItem(SUNLIGHT_KEY, enabled ? '1' : '0')
    } catch {
      /* Ignore private-browsing storage failures. */
    }
  }, [enabled])

  return [enabled, setEnabled]
}

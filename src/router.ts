import { useEffect, useState } from 'react'

// Hash routes are plain names (#dashboard, #loc-main) so they also work inside
// the private Claude artifact preview.
export function currentRoute(): string {
  return decodeURIComponent(location.hash.replace(/^#/, '')) || 'dashboard'
}

export function go(route: string) {
  if (currentRoute() === route) return
  location.hash = route
  window.scrollTo({ top: 0 })
}

export function useRoute(): string {
  const [r, setR] = useState(currentRoute())
  useEffect(() => {
    const h = () => setR(currentRoute())
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  return r
}

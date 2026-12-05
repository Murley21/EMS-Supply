import { useEffect, useState } from 'react'

// Hash routes are plain names (#dashboard, #loc-main) so they also work inside
// the private Claude artifact preview.
export function currentRoute(): string {
  return decodeURIComponent(location.hash.replace(/^#/, '')) || 'dashboard'
}

// Screens visited, newest last, so back buttons return to the screen you came from
// (owner request 2026-12-05). Our own list, so "back" never leaves the app.
const trail: string[] = [currentRoute()]
let replacing = false
window.addEventListener('hashchange', () => {
  const r = currentRoute()
  if (replacing) {
    replacing = false
    trail[trail.length - 1] = r
    if (trail.at(-2) === r) trail.pop()
  } else if (trail.at(-2) === r) trail.pop() // went back (our back button or the browser's)
  else if (trail.at(-1) !== r) trail.push(r)
  if (trail.length > 50) trail.shift()
})

/** Go back to the previous screen; `fallback` when there is none (e.g. opened from a link). */
export function goBack(fallback: string) {
  const prev = trail.at(-2)
  go(prev && prev !== currentRoute() ? prev : fallback)
}

/** Open a screen. `replace`: swap the current screen (e.g. leave a finished form) so Back skips it. */
export function go(route: string, replace = false) {
  if (currentRoute() === route) return
  if (replace) {
    replacing = true
    location.replace(`#${route}`)
  } else location.hash = route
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

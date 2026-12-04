import type { DbState } from '../domain/types'

/**
 * Where data is stored. The prototype ships with a browser (localStorage)
 * backend. A SupabaseBackend will implement the same contract, with the
 * business rules running as Postgres functions so web + iOS + Android share
 * one database, one set of permissions and one transaction log.
 */
export interface Backend {
  readonly name: string
  readonly description: string
  load(): Promise<DbState | null>
  save(state: DbState): Promise<void>
  /** Optional: live changes made on another device. */
  watch?(cb: (s: DbState) => void): () => void
}

const KEY = 'ems-inventory:db:v1'

export class LocalStorageBackend implements Backend {
  name = 'This device (browser storage)'
  description = 'Data is saved in this browser on this device only. It is not shared with other devices yet.'
  private memory: DbState | null = null

  async load() {
    try {
      const raw = localStorage.getItem(KEY)
      return raw ? (JSON.parse(raw) as DbState) : this.memory
    } catch {
      return this.memory
    }
  }

  async save(state: DbState) {
    this.memory = state
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      // storage blocked (private mode / sandbox): keep in memory for this session
      this.description = 'Browser storage is blocked here, so changes last only until this page is closed.'
    }
  }
}

// ---------------------------------------------------------------------------
// Private-preview backend: when the app runs as a private Claude artifact, the
// artifact's own document store keeps the data, so the same data shows on the
// owner's iPhone and Chromebook. Product photos are kept in separate documents
// because each document is limited to 256 KB. This is a PROTOTYPE store only —
// Supabase/Postgres replaces it before real use.

type Snap = { exists: boolean; data(): Record<string, unknown> | undefined; metadata: { hasPendingWrites: boolean; fromCache: boolean } }
interface DocRef {
  get(): Promise<Snap>
  set(d: Record<string, unknown>): Promise<void>
  onSnapshot(next: (s: Snap) => void, err?: (e: { code: string }) => void): () => void
}
export interface ArtifactDb {
  doc(path: string): DocRef
}

const MAIN = 'app/state'

export class ArtifactDbBackend implements Backend {
  name = 'Private preview cloud storage'
  description = 'Saved in your private preview. The same data appears on any device where you open this preview while signed in to Claude.'
  private lastJson = ''
  private photoVer: Record<string, string> = {}
  private photos: Record<string, string | null> = {}
  private queue: Promise<void> = Promise.resolve()
  private pending: DbState | null = null
  private db: ArtifactDb
  constructor(db: ArtifactDb) {
    this.db = db
  }

  private photoKey(p: string | null) {
    if (!p) return ''
    let h = 0
    for (let i = 0; i < p.length; i += 97) h = (h * 31 + p.charCodeAt(i)) | 0
    return `${p.length}-${h}`
  }

  private split(state: DbState) {
    const vers: Record<string, string> = {}
    const products = state.products.map((p) => {
      vers[p.id] = this.photoKey(p.photo)
      return { ...p, photo: null }
    })
    return { core: { ...state, products }, vers }
  }

  private async withPhotos(core: DbState, vers: Record<string, string>): Promise<DbState> {
    for (const [id, v] of Object.entries(vers)) {
      if (!v) this.photos[id] = null
      else if (this.photoVer[id] !== v || !(id in this.photos)) {
        const s = await this.db.doc(`photos/${id}`).get()
        this.photos[id] = s.exists ? ((s.data()?.dataUrl as string) ?? null) : null
      }
    }
    this.photoVer = vers
    return { ...core, products: core.products.map((p) => ({ ...p, photo: this.photos[p.id] ?? null })) }
  }

  private async parse(s: Snap): Promise<DbState | null> {
    const d = s.data()
    if (!s.exists || !d || typeof d.json !== 'string') return null
    this.lastJson = d.json
    return this.withPhotos(JSON.parse(d.json) as DbState, (d.photos as Record<string, string>) ?? {})
  }

  async load() {
    const snap = await Promise.race([
      this.db.doc(MAIN).get(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000)),
    ])
    return this.parse(snap)
  }

  /** Coalesces rapid saves: one write at a time, always the newest state. */
  save(state: DbState): Promise<void> {
    this.pending = state
    this.queue = this.queue.then(async () => {
      const s = this.pending
      if (!s) return
      this.pending = null
      const { core, vers } = this.split(s)
      for (const p of s.products) {
        if (vers[p.id] && vers[p.id] !== this.photoVer[p.id]) {
          await this.db.doc(`photos/${p.id}`).set({ dataUrl: p.photo })
          this.photos[p.id] = p.photo
        }
      }
      this.photoVer = vers
      const json = JSON.stringify(core)
      if (json === this.lastJson) return
      if (json.length > 250_000) {
        this.description = 'Preview storage is full (prototype limit). Older history must be cleared — use Administration → Reset.'
        return
      }
      this.lastJson = json
      try {
        await this.db.doc(MAIN).set({ json, photos: vers, savedAt: new Date().toISOString() })
      } catch (e) {
        this.description = `Could not save to preview storage (${(e as { code?: string }).code ?? 'error'}). Recent changes may be lost.`
      }
    })
    return this.queue
  }

  /** Live updates written from another device. */
  watch(cb: (s: DbState) => void) {
    return this.db.doc(MAIN).onSnapshot(
      (s) => {
        const d = s.data()
        if (s.metadata.hasPendingWrites || !d || d.json === this.lastJson || this.pending) return
        void this.parse(s).then((st) => st && cb(st))
      },
      () => {},
    )
  }
}

/** Uses the private-preview store when available, otherwise this browser. */
export async function detectBackend(): Promise<Backend> {
  const c = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude
  if (typeof c?.use !== 'function') return new LocalStorageBackend()
  try {
    const db = (await Promise.race([c.use('db'), new Promise((r) => setTimeout(() => r(null), 8000))])) as ArtifactDb | null
    return db ? new ArtifactDbBackend(db) : new LocalStorageBackend()
  } catch {
    return new LocalStorageBackend()
  }
}

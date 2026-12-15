import { openDB } from 'idb'
import type { Board } from './scene.ts'
const db = openDB('airink', 1, {
  upgrade(db) {
    db.createObjectStore('boards', { keyPath: 'id' })
  },
})
export const fresh = (name = 'My first board'): Board => ({
  id: crypto.randomUUID(),
  name,
  items: [],
  revision: 0,
})
export async function all(): Promise<Board[]> {
  return (await db).getAll('boards')
}
export async function save(board: Board, remove = false) {
  const tx = (await db).transaction('boards', 'readwrite')
  const previous: Board | undefined = await tx.store.get(board.id)
  if ((previous?.revision ?? 0) !== board.revision) {
    throw Error('Board changed in another tab. Export your changes before reloading.')
  }
  if (remove) await tx.store.delete(board.id)
  else await tx.store.put({ ...board, revision: board.revision + 1 })
  await tx.done
  board.revision++
}

import { availableParallelism } from 'node:os'

export interface LoadTiming {
  importMs: number
  constructMs: number
  initMs: number
}

export function loadConcurrency(value: unknown, count: number) {
  const limit = Number(value)
  const workers = Number.isSafeInteger(limit) && limit > 0 ? limit : Math.min(8, availableParallelism())
  return Math.max(1, Math.min(workers, count))
}

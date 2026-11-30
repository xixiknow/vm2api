/**
 * Lightweight in-process live event bus for panel VM quota / IQ / auto-reset updates.
 *
 * Bridges hot-path quota writers (`account-quota.mjs`, `vm-registry.mjs`, `codex-slot.mjs`),
 * background coordinators (`gpt-iq-runtime.mjs`, `auto-reset-runtime.mjs`), and panel routes
 * into two consumers:
 * 1. Throttled `dashboard` `'panel'` cache invalidation (<= 1/sec) so `GET /api/panel/vms`
 *    never stays stale for 10-15s without hammering Redis on high-QPS traffic.
 * 2. Live SSE `event: quota` frames on `/api/panel/pool/stream` so open list/detail views
 *    reflect 5H/7D, reset-credit, IQ, and auto-reset updates within ~500ms.
 */
import { getCacheRuntime } from '../cache/index.mjs'
import { listQuotaFromHeaders, isOfficialWindowLimited, parseResetMs } from '../pool/quota-window.mjs'
import { buildCodexUsageView, extraToCodexSnapshot } from '../protocol/codex-usage.mjs'

const PANEL_INVALIDATE_THROTTLE_MS = 1_000

const listeners = new Set()
let invalidateTimer = null
let lastInvalidateAt = 0

function schedulePanelCacheInvalidate() {
  const cache = getCacheRuntime()
  if (!cache?.dashboard?.invalidateNamespace) return
  const now = Date.now()
  const elapsed = now - lastInvalidateAt
  if (elapsed >= PANEL_INVALIDATE_THROTTLE_MS) {
    lastInvalidateAt = now
    cache.dashboard.invalidateNamespace('panel').catch(() => {})
    return
  }
  if (invalidateTimer) return
  invalidateTimer = setTimeout(() => {
    invalidateTimer = null
    lastInvalidateAt = Date.now()
    getCacheRuntime()?.dashboard?.invalidateNamespace?.('panel')?.catch?.(() => {})
  }, PANEL_INVALIDATE_THROTTLE_MS - elapsed)
  invalidateTimer.unref?.()
}

/**
 * Synchronously await panel dashboard cache invalidation before sending an HTTP mutation response,
 * preventing immediate frontend refetches from racing with stale SWR entries.
 */
export async function invalidatePanelCacheNow(namespaces = ['panel', 'overview']) {
  const cache = getCacheRuntime()
  if (!cache?.dashboard?.invalidateNamespaces) return
  lastInvalidateAt = Date.now()
  try {
    await cache.dashboard.invalidateNamespaces(namespaces)
  } catch {}
}

/**
 * Subscribe to live per-VM patch events emitted by quota / IQ / auto-reset updates.
 * @param {(event: { vmId: string, patch: Record<string, unknown> }) => void} listener
 * @returns {() => void}
 */
export function onPanelVmLive(listener) {
  if (typeof listener !== 'function') return () => {}
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Emit a live partial patch for a single VM (e.g., updated 5H/7D windows, reset credits,
 * `iq_check`, or `auto_reset`) and schedule throttled `'panel'` SWR invalidation.
 */
export function emitPanelVmLive(vmId, patch, { invalidatePanel = true } = {}) {
  const id = String(vmId || '').trim()
  if (!id || !patch || typeof patch !== 'object') return
  if (invalidatePanel) schedulePanelCacheInvalidate()
  if (!listeners.size) return
  const event = { vmId: id, patch }
  for (const fn of listeners) {
    try {
      fn(event)
    } catch {}
  }
}

/**
 * Extract a panel-shaped Codex quota + credits + reset-credits patch from a VM object.
 */
export function buildCodexQuotaLivePatch(vm, now = Date.now()) {
  if (!vm || typeof vm !== 'object') return null
  const extra = vm.codex?.extra || vm.codex_extra || null
  const usage =
    extra && Object.keys(extra).length > 0
      ? buildCodexUsageView(extraToCodexSnapshot(extra), now)
      : vm.codex?.usage || vm.codex_usage || null
  const q = usage?.quota || {}
  return {
    utilization_5h: q.utilization_5h ?? null,
    utilization_7d: q.utilization_7d ?? null,
    reset_5h: q.reset_5h ?? null,
    reset_7d: q.reset_7d ?? null,
    status_5h: q.status_5h ?? null,
    status_7d: q.status_7d ?? null,
    codex_usage: usage,
    reset_credits: vm.codex?.reset_credits ?? vm.reset_credits ?? null,
    codex_credits: vm.codex?.credits ?? vm.codex_credits ?? null,
  }
}

/**
 * Extract a panel-shaped Claude quota patch from an account row (matches `quotaFromAccount`).
 */
export function buildClaudeQuotaLivePatch(acc, now = Date.now()) {
  const u = acc?.unified || {}
  const listed = listQuotaFromHeaders(u, { now })
  const o5 = u.official?.['5h'] || u['5h'] || {}
  const o7 = u.official?.['7d'] || u['7d'] || {}
  const o5ResetMs = parseResetMs(o5.reset)
  const o7ResetMs = parseResetMs(o7.reset)
  const o5Elapsed = Number.isFinite(o5ResetMs) && o5ResetMs <= now
  const o7Elapsed = Number.isFinite(o7ResetMs) && o7ResetMs <= now
  const o5Limited = isOfficialWindowLimited(o5, { now })
  const o7Limited = isOfficialWindowLimited(o7, { now })
  const utilization_5h = o5Limited
    ? 1.0
    : listed.utilization_5h != null
      ? listed.utilization_5h
      : o5Elapsed
        ? 0
        : o5.utilization != null
          ? Number(o5.utilization)
          : null
  const utilization_7d = o7Limited
    ? 1.0
    : listed.utilization_7d != null
      ? listed.utilization_7d
      : o7Elapsed
        ? 0
        : o7.utilization != null
          ? Number(o7.utilization)
          : null
  const status_5h = o5Limited ? 'rejected' : listed.status_5h || (o5Elapsed ? 'active' : o5.status || null)
  const status_7d = o7Limited ? 'rejected' : listed.status_7d || (o7Elapsed ? 'active' : o7.status || null)
  const oi =
    listed.utilization_7d_oi != null || listed.status_7d_oi || listed.reset_7d_oi
      ? { utilization: listed.utilization_7d_oi, status: listed.status_7d_oi, reset: listed.reset_7d_oi }
      : u['7d_oi'] || {}
  return {
    utilization_5h,
    utilization_7d,
    utilization_7d_oi:
      oi.utilization != null ? Number(oi.utilization) : u.fable?.utilization != null ? Number(u.fable.utilization) : null,
    reset_5h: listed.reset_5h || o5.reset || null,
    reset_7d: listed.reset_7d || o7.reset || null,
    reset_7d_oi: oi.reset || listed.reset_7d_oi || null,
    status_5h,
    status_7d,
    status_7d_oi: oi.status || listed.status_7d_oi || null,
    ...(u.fable !== undefined ? { fable: u.fable } : {}),
  }
}

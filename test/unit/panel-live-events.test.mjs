import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import {
  buildClaudeQuotaLivePatch,
  buildCodexQuotaLivePatch,
  emitPanelVmLive,
  onPanelVmLive,
} from '../../src/lib/admin/panel-live-events.mjs'
import { servePoolSeatStream } from '../../src/lib/admin/pool-seat-stream.mjs'

test('emitPanelVmLive notifies listeners and unsubscribe stops delivery', () => {
  const seen = []
  const off = onPanelVmLive((evt) => seen.push(evt))
  emitPanelVmLive('vm-1', { utilization_5h: 0.42 }, { invalidatePanel: false })
  off()
  emitPanelVmLive('vm-1', { utilization_5h: 0.55 }, { invalidatePanel: false })
  assert.deepEqual(seen, [{ vmId: 'vm-1', patch: { utilization_5h: 0.42 } }])
})

test('buildCodexQuotaLivePatch clears expired 5h window and preserves live 7d window', () => {
  const now = Date.parse('2026-11-30T12:00:00.000Z')
  const patch = buildCodexQuotaLivePatch(
    {
      codex: {
        extra: {
          codex_5h_used_percent: 100,
          codex_5h_window_minutes: 300,
          codex_5h_reset_at: new Date(now - 60_000).toISOString(),
          codex_7d_used_percent: 25,
          codex_7d_window_minutes: 10080,
          codex_7d_reset_at: new Date(now + 4 * 24 * 3600_000).toISOString(),
        },
        reset_credits: { available_count: 2 },
      },
    },
    now,
  )
  assert.equal(patch.utilization_5h, null)
  assert.equal(patch.utilization_7d, 0.25)
  assert.equal(patch.codex_usage.windows.find((w) => w.id === '5h').expired, true)
  assert.deepEqual(patch.reset_credits, { available_count: 2 })
})

test('buildClaudeQuotaLivePatch clears elapsed official 5h window without headers', () => {
  const now = Date.parse('2026-11-30T12:00:00.000Z')
  const patch = buildClaudeQuotaLivePatch(
    {
      unified: {
        official: {
          '5h': { utilization: 1, status: 'rejected', reset: new Date(now - 60_000).toISOString() },
          '7d': { utilization: 0.5, status: 'allowed', reset: new Date(now + 3600_000).toISOString() },
        },
      },
    },
    now,
  )
  assert.equal(patch.utilization_5h, 0)
  assert.equal(patch.status_5h, 'active')
  assert.equal(patch.utilization_7d, 0.5)
  assert.equal(patch.status_7d, 'allowed')
})

test('servePoolSeatStream emits filtered event: quota frames on live VM updates', async () => {
  const req = new EventEmitter()
  const chunks = []
  const res = Object.assign(new EventEmitter(), {
    writableEnded: false,
    destroyed: false,
    write(chunk) {
      chunks.push(String(chunk))
    },
  })
  servePoolSeatStream({
    req,
    res,
    getScheduler: () => null,
    proxyPool: null,
    writeSSEHeaders() {},
    visibleVmIds: () => new Set(['vm-a']),
    quotaThrottleMs: 20,
    pingMs: 60_000,
  })
  emitPanelVmLive('vm-a', { utilization_5h: 0.31 }, { invalidatePanel: false })
  emitPanelVmLive('vm-hidden', { utilization_5h: 0.99 }, { invalidatePanel: false })
  await new Promise((resolve) => setTimeout(resolve, 60))
  req.emit('close')

  const joined = chunks.join('')
  const quotaMatch = joined.match(/event: quota\ndata: (.+)\n\n/)
  assert.ok(quotaMatch, 'expected SSE quota frame')
  const payload = JSON.parse(quotaMatch[1])
  assert.deepEqual(payload.vms, { 'vm-a': { utilization_5h: 0.31 } })
})

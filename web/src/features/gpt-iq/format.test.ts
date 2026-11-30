import { describe, expect, it } from 'vitest'
import {
  buildRecentIqSlots,
  formatIq24hLine,
  iqBucketState,
  iqOutcomeState,
  iqPillVisual,
  iqSortScore,
  RECENT_IQ_RUNS,
  shouldShowIqBadge,
  wrapPreviewHtmlWithCsp,
} from './format'
import type { GptIqHistoryItem, GptIqVmSummary } from './types'

function sampleIq(over: Partial<GptIqVmSummary> = {}): GptIqVmSummary {
  return {
    enabled: true,
    mode: 'inherit',
    running: false,
    isolated: false,
    isolated_at: null,
    status: 'normal',
    raw_status: 'normal',
    reference_only: false,
    label: '正常',
    reason: '分类结果为正常',
    benchmark: 'pelican',
    model: 'gpt-6-astra',
    reasoning_effort: 'low',
    interval_min: 5,
    last_checked_at: '2026-11-27T02:00:00Z',
    next_run_at: '2026-11-27T02:05:00Z',
    last_duration_ms: 42_000,
    last_error: null,
    has_artifact: true,
    stale_24h: false,
    consecutive_degraded: 0,
    summary_24h: { total: 6, normal: 6, degraded: 0, unknown: 0, error: 0 },
    ...over,
  }
}

function historyItem(
  status: GptIqHistoryItem['status'],
  idx: number,
  over: Partial<GptIqHistoryItem> = {}
): GptIqHistoryItem {
  return {
    at: new Date(1_800_000_000_000 - idx * 60_000).toISOString(),
    status,
    raw_status: status,
    label: status,
    reference_only: false,
    benchmark: 'pelican',
    model: 'gpt-6-astra',
    reasoning_effort: 'low',
    duration_ms: 15_000,
    input_tokens: null,
    output_tokens: null,
    reasoning_tokens: null,
    isolated: false,
    reason: '',
    error: null,
    trigger: 'scheduled',
    ...over,
  }
}

describe('gpt-iq format helpers', () => {
  it('hides pill when disabled and no records exist', () => {
    expect(
      shouldShowIqBadge(
        sampleIq({
          enabled: false,
          status: null,
          summary_24h: {
            total: 0,
            normal: 0,
            degraded: 0,
            unknown: 0,
            error: 0,
          },
        })
      )
    ).toBe(false)
    expect(shouldShowIqBadge(sampleIq())).toBe(true)
  })

  it('maps visual pills for running, isolated, degraded, reference, normal, and pending', () => {
    expect(iqPillVisual(sampleIq({ running: true }))).toEqual({
      text: '测智中',
      tone: 'running',
    })
    expect(
      iqPillVisual(sampleIq({ isolated: true, status: 'degraded' }))
    ).toEqual({
      text: '降智隔离',
      tone: 'bad',
    })
    expect(iqPillVisual(sampleIq({ status: 'degraded' })).tone).toBe('bad')
    expect(
      iqPillVisual(sampleIq({ status: 'degraded', reference_only: true })).text
    ).toBe('参考降智')
    expect(iqPillVisual(sampleIq({ status: 'normal' })).text).toBe('满血')
    expect(iqPillVisual(sampleIq({ status: null })).text).toBe('待测智')
  })

  it('classifies 30-min IQ buckets and formats 24h rollup line', () => {
    expect(iqBucketState([0, 0, 0, 0])).toBe('none')
    expect(iqBucketState([5, 0, 0, 0])).toBe('ok')
    expect(iqBucketState([4, 1, 0, 0])).toBe('bad')
    expect(iqBucketState([0, 0, 0, 2])).toBe('warn')
    expect(iqBucketState([3, 0, 1, 0])).toBe('caution')
    expect(
      formatIq24hLine(
        sampleIq({
          summary_24h: {
            total: 5,
            normal: 4,
            degraded: 1,
            unknown: 0,
            error: 0,
          },
        })
      )
    ).toBe('近 24h（5 次）：满血 4 · 降智 1')
  })

  it('injects strict CSP meta into preview HTML', () => {
    const wrapped = wrapPreviewHtmlWithCsp(
      '<!doctype html><html><head><title>x</title></head><body><svg/></body></html>'
    )
    expect(wrapped).toContain('Content-Security-Policy')
    expect(wrapped).toContain("default-src 'none'")
    expect(wrapped).toContain('<svg/>')
  })
})

describe('buildRecentIqSlots', () => {
  it('pads empty history to exactly 48 none slots matching the 24h bar length', () => {
    const res = buildRecentIqSlots([])
    expect(res.capacity).toBe(RECENT_IQ_RUNS)
    expect(res.capacity).toBe(48)
    expect(res.total).toBe(0)
    expect(res.slots).toHaveLength(48)
    expect(res.slots.every((s) => s.state === 'none' && s.item === null)).toBe(
      true
    )
  })

  it('left-pads fewer than 48 runs and places newest on the far right', () => {
    const history = [
      historyItem('degraded', 0),
      historyItem('error', 1),
      historyItem('normal', 2),
    ]
    const res = buildRecentIqSlots(history, 48)
    expect(res.slots).toHaveLength(48)
    expect(res.total).toBe(3)
    expect(res.normal).toBe(1)
    expect(res.degraded).toBe(1)
    expect(res.error).toBe(1)
    expect(res.slots.slice(0, 45).every((s) => s.state === 'none')).toBe(true)
    expect(res.slots[45]).toMatchObject({ state: 'ok', fromLatest: 3 })
    expect(res.slots[46]).toMatchObject({ state: 'warn', fromLatest: 2 })
    expect(res.slots[47]).toMatchObject({ state: 'bad', fromLatest: 1 })
  })

  it('truncates histories longer than 48 runs to the latest 48 chronologically', () => {
    const history: GptIqHistoryItem[] = []
    for (let i = 0; i < 60; i++) {
      history.push(
        historyItem(i === 0 ? 'degraded' : i >= 48 ? 'error' : 'normal', i)
      )
    }
    const res = buildRecentIqSlots(history, 48)
    expect(res.slots).toHaveLength(48)
    expect(res.total).toBe(48)
    expect(res.error).toBe(0)
    expect(res.degraded).toBe(1)
    expect(res.normal).toBe(47)
    expect(res.slots[0]).toMatchObject({ state: 'ok', fromLatest: 48 })
    expect(res.slots[47]).toMatchObject({ state: 'bad', fromLatest: 1 })
  })

  it('maps reference_only outcomes to caution', () => {
    expect(iqOutcomeState('normal', false)).toBe('ok')
    expect(iqOutcomeState('normal', true)).toBe('caution')
    expect(iqOutcomeState('degraded', false)).toBe('bad')
    expect(iqOutcomeState('degraded', true)).toBe('caution')
    expect(iqOutcomeState('unknown')).toBe('caution')
    expect(iqOutcomeState('error')).toBe('warn')
  })
})

describe('iqSortScore', () => {
  it('orders highest-risk IQ states ahead of healthy and idle slots', () => {
    const scores = [
      iqSortScore(sampleIq({ isolated: true, status: 'degraded' })),
      iqSortScore(sampleIq({ status: 'degraded' })),
      iqSortScore(sampleIq({ status: 'error' })),
      iqSortScore(sampleIq({ status: 'unknown' })),
      iqSortScore(sampleIq({ running: true })),
      iqSortScore(sampleIq({ status: 'normal' })),
      iqSortScore(sampleIq({ enabled: true, status: null })),
      iqSortScore(sampleIq({ enabled: false, status: null })),
    ]
    for (let i = 1; i < scores.length; i++) {
      expect(scores[i - 1]!).toBeGreaterThan(scores[i]!)
    }
    expect(iqSortScore(null)).toBeNull()
  })
})

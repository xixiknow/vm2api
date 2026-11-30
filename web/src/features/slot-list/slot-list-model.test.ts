import type { Vm } from '@/types/panel-vm'
import { describe, expect, it } from 'vitest'
import {
  credentialText,
  gridColsFor,
  gridMinWidthFor,
  nodeExtra,
  resetEta,
  rowDimmed,
  runtimeExtra,
  shortCountdown,
  showCragFlag,
  slotResetSummary,
} from './slot-list-model'

const MIN = 60_000

describe('slot list countdown', () => {
  it('keeps two units', () => {
    expect(shortCountdown(0)).toBe('<1m')
    expect(shortCountdown(30 * MIN)).toBe('30m')
    expect(shortCountdown((2 * 60 + 50) * MIN)).toBe('2h50m')
    expect(shortCountdown(((6 * 24 + 16) * 60 + 50) * MIN)).toBe('6d16h')
  })

  it('reads reset times and marks overdue windows', () => {
    const now = 1_800_000_000_000
    expect(resetEta(null, now)).toBeNull()
    expect(resetEta(now - MIN, now)).toBe('已过重置')
    expect(resetEta(now + (10 * 60 + 10) * MIN, now)).toBe('10h10m')
    // 秒级 epoch 也认。
    expect(resetEta((now + 30 * MIN) / 1000, now)).toBe('30m')
  })
})

describe('slot list account facts only flag exceptions', () => {
  it('omits the plain vm runtime and the local node', () => {
    expect(runtimeExtra({ id: 'a' })).toBeNull()
    expect(runtimeExtra({ id: 'a', runtime_type: 'kvm' })).toBe('kvm')
    expect(nodeExtra({ id: 'a' })).toBeNull()
    expect(nodeExtra({ id: 'a', node_id: 'local' })).toBeNull()
    expect(nodeExtra({ id: 'a', node_name: 'hk-02', node_id: 'n2' })).toBe(
      'hk-02'
    )
  })

  it('flags crag but not the default kernel or Gemini', () => {
    expect(showCragFlag({ id: 'a' })).toBe(false)
    expect(showCragFlag({ id: 'a', dataplane: 'crag' })).toBe(true)
    expect(showCragFlag({ id: 'a', resolved_dataplane: 'crag' })).toBe(true)
    expect(
      showCragFlag({
        id: 'g',
        dataplane: 'crag',
        gemini: { auth_method: 'oauth' } as Vm['gemini'],
      })
    ).toBe(false)
  })

  it('names a missing credential', () => {
    expect(credentialText({ id: 'a', has_token: false })).toBe('无凭证')
  })
})

describe('slot list dimming', () => {
  it('dims switched-off and unschedulable slots, not live ones', () => {
    expect(rowDimmed({ id: 'a', schedule_state: 'on' })).toBe(false)
    expect(rowDimmed({ id: 'a', schedule_state: 'off' })).toBe(true)
    expect(rowDimmed({ id: 'a', schedulable: false })).toBe(true)
    expect(rowDimmed({ id: 'a', schedule_state: 'unschedulable' })).toBe(true)
  })

  it('keeps the upstream Gemini rule: only a disabled environment dims', () => {
    const gemini = (auth_state: string) =>
      ({ auth_state }) as unknown as Vm['gemini']
    expect(rowDimmed({ id: 'g', gemini: gemini('authorized') })).toBe(false)
    expect(rowDimmed({ id: 'g', gemini: gemini('disabled') })).toBe(true)
  })
})

describe('slot list reset summary and dynamic grid', () => {
  const now = 1_800_000_000_000
  const HOUR = 3600_000
  const DAY = 24 * HOUR

  it('adds the IQ column width only when GPT slots are present', () => {
    expect(gridColsFor({ showIq: false }).split(' ')).toHaveLength(12)
    expect(gridColsFor({ showIq: true }).split(' ')).toHaveLength(13)
    expect(gridMinWidthFor({ showIq: true })).toBeGreaterThan(
      gridMinWidthFor({ showIq: false })
    )
  })

  it('counts valid GPT reset vouchers, filters expired ones, and exposes auto_reset', () => {
    const info = slotResetSummary(
      {
        id: 'gpt-1',
        platform: 'openai',
        family: 'codex',
        has_token: true,
        reset_credits: {
          available_count: 3,
          credits: [
            { expires_at: new Date(now - HOUR).toISOString() },
            { expires_at: new Date(now + 12 * HOUR).toISOString() },
            { expires_at: new Date(now + 10 * DAY).toISOString() },
          ],
        },
        auto_reset: {
          enabled: true,
          mode: 'inherit',
          has_overrides: false,
          auto_paused: false,
          paused_reason: null,
          daily_count: 1,
          max_per_day: 2,
          last_reset_at: null,
          last_result: null,
          should_rescue: false,
        },
      },
      now
    )
    expect(info.kind).toBe('codex')
    expect(info.count).toBe(2)
    expect(info.sortValue).toBe(2)
    expect(info.expiryTone).toBe('urgent')
    expect(info.autoReset?.daily_count).toBe(1)
    expect(info.title).toContain('今日 1/2 次')
  })

  it('summarizes Claude ready cards, cooldown, ineligible, and Gemini na', () => {
    const ready = slotResetSummary(
      {
        id: 'c-1',
        can_claude_reset: true,
        claude_reset_credits: {
          eligible: true,
          held_count: 2,
          credits: [
            { ref: 'r1', kind: 'full', state: 'ready', resets_left: 1 },
            { ref: 'r2', kind: 'session', state: 'ready', resets_left: 1 },
          ],
        },
      },
      now
    )
    expect(ready.kind).toBe('claude')
    expect(ready.count).toBe(2)
    expect(ready.coolingDown).toBe(false)
    expect(ready.cardSummary).toBe('全量×1·5h×1')

    const cool = slotResetSummary(
      {
        id: 'c-2',
        can_claude_reset: true,
        claude_reset_credits: {
          eligible: true,
          held_count: 1,
          cooldown_until: new Date(now + 2 * HOUR).toISOString(),
          credits: [
            { ref: 'r1', kind: 'full', state: 'cooldown', resets_left: 1 },
          ],
        },
      },
      now
    )
    expect(cool.coolingDown).toBe(true)
    expect(cool.cardSummary).toBe('冷却 2h0m')

    const ineligible = slotResetSummary(
      {
        id: 'c-3',
        can_claude_reset: true,
        claude_reset_credits: { eligible: false },
      },
      now
    )
    expect(ineligible.count).toBeNull()
    expect(ineligible.emptyLabel).toBe('不可用')

    const gem = slotResetSummary(
      { id: 'g-1', gemini: { id: 'g-1' } as unknown as Vm['gemini'] },
      now
    )
    expect(gem.kind).toBe('na')
    expect(gem.emptyLabel).toBe('—')
  })
})

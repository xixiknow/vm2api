import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Vm } from '@/types/panel-vm'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  VmActionsContext,
  type VmActions,
} from '@/features/vm/vm-actions-context'
import { rowData } from '@/features/vm/vm-list-table'
import {
  AccountCell,
  IqCell,
  LoadCell,
  QuotaCell,
  ResetCell,
  SchedCell,
  SpendCell,
} from './slot-list-cells'
import { SlotListTable } from './slot-list-table'

const NOOP_ACTIONS: VmActions = {
  openDetail: () => {},
  openTest: () => {},
  openStats: () => {},
  openReauth: () => {},
  openRecovery: () => {},
  refreshToken: () => {},
  recover: () => {},
  refreshingId: null,
  recoveringId: null,
}

function html(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <VmActionsContext.Provider value={NOOP_ACTIONS}>
          {node}
        </VmActionsContext.Provider>
      </TooltipProvider>
    </QueryClientProvider>
  )
}

function claude(over: Partial<Vm> = {}): Vm {
  return {
    id: 'vm-01',
    name: '01',
    email: 'nutanix.ops@gmail.com',
    has_token: true,
    subscription_type: 'pro',
    schedulable: true,
    schedule_state: 'on',
    schedule_level: 3,
    schedule_level_mode: 'auto',
    seats_used: 0,
    seats_max: 20,
    queue_depth: 0,
    health_24h: [[10, 0]],
    ...over,
  }
}

describe('SlotListTable header', () => {
  it('shows the merged columns and drops the old ones', () => {
    const out = html(<SlotListTable vms={[claude()]} />)
    // 只看表头行（上方汇总条里本来就有「排队」KPI）。
    const head = out.slice(
      out.indexOf('role="table"'),
      out.indexOf('data-vm-row')
    )
    for (const label of [
      '>账号<',
      '>调度<',
      '健康 · 24h',
      '请求中',
      ' / 执行位',
      '今日请求',
      '7 天窗口花费',
      '>累计',
    ]) {
      expect(head).toContain(label)
    }
    for (const gone of [
      '执行位/在途',
      '今日请求数',
      '>排队<',
      '>Token<',
      '$/请求',
      '总费用',
    ]) {
      expect(head).not.toContain(gone)
    }
    // 密度切换替代了「次要信息常显」，默认双行。
    expect(out).not.toContain('次要信息常显')
    expect(out).toContain('aria-label="行密度"')
    expect(out).toMatch(/aria-pressed="true"[^>]*>双行</)
    expect(out).toContain('data-density="comfortable"')
  })
})

describe('SlotListTable account column', () => {
  it('keeps the name, tier and masked email, and hides default values', () => {
    const out = html(<SlotListTable vms={[claude()]} />)
    expect(out).toContain('>01</span>')
    expect(out).toContain('>Pro</span>')
    expect(out).toContain('nutan...@gmail')
    expect(out).toContain('aria-label="打开 vm-01 详情页"')
    expect(out).not.toContain('默认')
    expect(out).not.toMatch(/>vm<\/span>/)
    expect(out).not.toMatch(/>local<\/span>/)
  })

  it('flags crag, kvm and remote nodes as exceptions', () => {
    const out = html(
      <SlotListTable
        vms={[
          claude({
            dataplane: 'crag',
            runtime_type: 'kvm',
            node_id: 'n2',
            node_name: 'hk-02',
          }),
        ]}
      />
    )
    expect(out).toContain('>crag</span>')
    expect(out).toContain('>kvm</span>')
    expect(out).toContain('>hk-02</span>')
  })

  it('drops the second line in compact mode', () => {
    const comfortable = html(<AccountCell vm={claude()} compact={false} />)
    const compact = html(<AccountCell vm={claude()} compact />)
    expect(comfortable).toContain('nutan...@gmail')
    expect(compact).not.toContain('>nutan...@gmail<')
    // 单行时邮箱等明细收进名称的悬停提示。
    expect(compact).toMatch(/title="01 · vm-01\nnutan\.\.\.@gmail/)
  })
})

describe('SlotListTable scheduling column', () => {
  it('stays quiet for a live slot', () => {
    const out = html(<SchedCell vm={claude()} compact={false} />)
    expect(out).not.toMatch(/<\/svg>开<\/span>/)
    // 自动优先级只写「P3」，不再带「自」后缀。
    expect(out).toContain('>P3</span>')
    expect(out).not.toContain('</small>')
  })

  it('names the problem and its reason for an unschedulable slot', () => {
    const vm = claude({
      schedulable: false,
      schedule_state: 'unschedulable',
      unschedulable_reason: 'org_disabled',
      unschedulable_text: '组织禁用',
    })
    const out = html(<SchedCell vm={vm} compact={false} />)
    expect(out).toMatch(/<\/svg>不可调度<\/span>/)
    expect(out).toContain('>组织禁用</div>')
    // 单行模式：原因进悬停提示，不占位。
    const compact = html(<SchedCell vm={vm} compact />)
    expect(compact).toContain('title="组织禁用"')
    expect(compact).not.toContain('>组织禁用</div>')
  })

  it('outlines a manual priority instead of adding a suffix', () => {
    const out = html(
      <SchedCell
        vm={claude({ schedule_level: 8, schedule_level_mode: 'manual' })}
        compact={false}
      />
    )
    expect(out).toMatch(
      /shadow-\[inset_0_0_0_1px_currentColor\][^"]*"[^>]*>P8</
    )
    expect(out).not.toContain('手</small>')
  })

  it('dims everything but the scheduling column on unschedulable rows', () => {
    const dead = html(
      <SlotListTable
        vms={[claude({ schedule_state: 'unschedulable', schedulable: false })]}
      />
    )
    const live = html(<SlotListTable vms={[claude()]} />)
    expect(dead).toContain('opacity-[0.45]')
    expect(dead).toContain('opacity-60')
    expect(live).not.toContain('opacity-[0.45]')
  })
})

describe('SlotListTable usage and load columns', () => {
  const now = 1_800_000_000_000
  const MIN = 60_000

  it('shortens the reset countdown to two units', () => {
    const out = html(
      <QuotaCell
        vm={claude()}
        w={{
          key: '7d',
          label: '7D',
          pct: 16,
          note: null,
          reset: now + ((6 * 24 + 16) * 60 + 50) * MIN,
        }}
        now={now}
        compact={false}
      />
    )
    expect(out).toContain('>16%</span>')
    expect(out).toContain('>6d16h</span>')
    expect(out).not.toContain('6d16h50m')
  })

  it('renders not-applicable and unprobed windows quietly', () => {
    expect(
      html(<QuotaCell vm={claude()} w={undefined} now={now} compact={false} />)
    ).toContain('title="不适用"')
    const unprobed = html(
      <QuotaCell
        vm={claude()}
        w={{ key: 'fable', label: 'Fable', pct: null, note: null, reset: null }}
        now={now}
        compact={false}
      />
    )
    expect(unprobed).toContain('>未测</span>')
    expect(unprobed).not.toContain('未探测</span>')
    // Fable 的「未探测」走 note，同样画成「未测」而不是警示色文字。
    const fableNote = html(
      <QuotaCell
        vm={claude()}
        w={{
          key: 'fable',
          label: 'Fable',
          pct: null,
          note: '未探测',
          reset: null,
        }}
        now={now}
        compact={false}
      />
    )
    expect(fableNote).toContain('>未测</span>')
    expect(fableNote).not.toContain('status-warn')
    // 真正的问题（周满）保持警示色。
    expect(
      html(
        <QuotaCell
          vm={claude()}
          w={{
            key: 'fable',
            label: 'Fable',
            pct: null,
            note: '满',
            reset: null,
          }}
          now={now}
          compact={false}
        />
      )
    ).toMatch(/status-warn[^>]*>满</)
  })

  it('shows the queue only when something is waiting, in both densities', () => {
    const idle = rowData(claude())
    const busy = rowData(claude({ queue_depth: 3, seats_used: 20 }))
    expect(html(<LoadCell r={idle} compact={false} />)).not.toContain('排队')
    expect(html(<LoadCell r={idle} compact={false} />)).toContain('执行位 0/20')
    const full = html(<LoadCell r={busy} compact={false} />)
    expect(full).toContain('排队 3')
    expect(html(<LoadCell r={busy} compact />)).toContain('排队 3')
    expect(html(<LoadCell r={busy} compact />)).not.toContain('执行位 20/20')
  })

  it('puts token and per-request cost under the seven-day spend', () => {
    const r = {
      ...rowData(claude()),
      spend: 22.62,
      tokens: 15_000_000,
      perReq: 0.073,
    }
    const out = html(<SpendCell r={r} compact={false} />)
    expect(out).toContain('$22.62')
    expect(out).toMatch(/>15(\.0)?M · \$0\.073\/次</)
    expect(html(<SpendCell r={r} compact />)).not.toContain('/次')
  })

  it('marks a slot with no requests in the last 24h', () => {
    const out = html(<SlotListTable vms={[claude({ health_24h: [] })]} />)
    expect(out).toContain('24h 无请求')
    expect(out).toContain('aria-label="近 24 小时 48 格请求健康时间线"')
  })

  it('degrades overdue quota bars instead of rendering a solid red 100% bar', () => {
    const out = html(
      <QuotaCell
        vm={claude()}
        w={{
          key: '5h',
          label: '5H',
          pct: 100,
          note: null,
          reset: now - 5 * MIN,
        }}
        now={now}
        compact={false}
      />
    )
    expect(out).toContain('>待刷新</span>')
    expect(out).toContain('>已过重置</span>')
    expect(out).not.toContain('>100%</span>')
    expect(out).not.toContain('width:100%')
  })
})

describe('SlotListTable dedicated IQ and Reset columns', () => {
  const now = 1_800_000_000_000
  const HOUR = 3600_000

  function codex(over: Partial<Vm> = {}): Vm {
    return {
      id: 'gpt-01',
      name: 'gpt-01',
      platform: 'openai',
      family: 'codex',
      has_token: true,
      schedulable: true,
      schedule_state: 'on',
      schedule_level: 5,
      schedule_level_mode: 'auto',
      health_24h: [[12, 0]],
      ...over,
    }
  }

  it('hides the IQ column on Claude-only lists and shows it alongside Reset when GPT slots exist', () => {
    const claudeOut = html(<SlotListTable vms={[claude()]} />)
    const claudeHead = claudeOut.slice(
      claudeOut.indexOf('role="table"'),
      claudeOut.indexOf('data-vm-row')
    )
    expect(claudeHead).toContain('>重置</button>')
    expect(claudeHead).not.toContain('>测智</button>')

    const mixedOut = html(<SlotListTable vms={[claude(), codex()]} />)
    const mixedHead = mixedOut.slice(
      mixedOut.indexOf('role="table"'),
      mixedOut.indexOf('data-vm-row')
    )
    expect(mixedHead).toContain('>测智</button>')
    expect(mixedHead).toContain('>重置</button>')
  })

  it('keeps the IQ cell bright on an isolated GPT slot and renders its mini recent strip', () => {
    const isolated = codex({
      schedulable: false,
      schedule_state: 'unschedulable',
      unschedulable_reason: 'gpt_iq_degraded',
      unschedulable_text: '测智降智隔离',
      iq_check: {
        enabled: true,
        mode: 'enabled',
        running: false,
        isolated: true,
        isolated_at: new Date(now - 5 * 60_000).toISOString(),
        status: 'degraded',
        raw_status: 'degraded',
        reference_only: false,
        label: '疑似降智',
        reason: '画面异常',
        benchmark: 'pelican',
        model: 'gpt-6-astra',
        reasoning_effort: 'low',
        interval_min: 5,
        last_checked_at: new Date(now - 5 * 60_000).toISOString(),
        next_run_at: null,
        last_duration_ms: 25_000,
        last_error: null,
        has_artifact: true,
        stale_24h: false,
        consecutive_degraded: 1,
        history_count: 3,
        recent_outcomes: ['normal', 'normal', 'degraded'],
        summary_24h: { total: 3, normal: 2, degraded: 1, unknown: 0, error: 0 },
      },
    })
    const cellHtml = html(
      <IqCell vm={isolated} now={now} compact={false} />
    )
    expect(cellHtml).toContain('降智隔离')
    expect(cellHtml).toContain('近 12 次测智结果（已有 3 次）')
    expect(cellHtml).toContain('>5m</span>')

    const tableHtml = html(<SlotListTable vms={[isolated]} />)
    // The cell containing 降智隔离 must NOT have opacity-[0.45] even though the row is dimmed.
    expect(tableHtml).toMatch(
      /<div role="cell" class="(?!.*opacity-\[0\.45\])[^"]*">[^]*?降智隔离/
    )
  })

  it('renders GPT vouchers + auto-reset status and Claude reset cards in ResetCell', () => {
    const gptHtml = html(
      <ResetCell
        vm={codex({
          reset_credits: {
            available_count: 2,
            credits: [
              { expires_at: new Date(now + 48 * HOUR).toISOString() },
              { expires_at: new Date(now + 120 * HOUR).toISOString() },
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
        })}
        now={now}
        compact={false}
      />
    )
    expect(gptHtml).toContain('>2 次</b>')
    expect(gptHtml).toContain('>自动</span>')
    expect(gptHtml).toContain('2d0h过期')
    expect(gptHtml).toContain('今 1/2')

    const claudeHtml = html(
      <ResetCell
        vm={claude({
          can_claude_reset: true,
          claude_reset_credits: {
            eligible: true,
            held_count: 1,
            credits: [
              { ref: 'r1', kind: 'full', state: 'ready', resets_left: 1 },
            ],
          },
        })}
        now={now}
        compact={false}
      />
    )
    expect(claudeHtml).toContain('>1 次</b>')
    expect(claudeHtml).toContain('全量×1')
  })
})

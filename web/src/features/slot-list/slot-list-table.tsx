import {
  Fragment,
  useMemo,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import type { UsageAccountRow } from '@/types/panel-usage'
import type { Vm } from '@/types/panel-vm'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Layers,
} from 'lucide-react'
import { fmtNum, fmtUsd } from '@/lib/format'
import { cn } from '@/lib/utils'
import { fmtHealthPct } from '@/lib/vm-health'
import { isCodexVm } from '@/lib/vm-kind'
import { claudeTier, poolStatus, scheduleStateLabel } from '@/lib/vm-status'
import { useNow } from '@/hooks/use-now'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { iqSortScore } from '@/features/gpt-iq/format'
import { VmActionMenu } from '@/features/vm/vm-action-menu'
import { useVmActions } from '@/features/vm/vm-actions-context'
import type { VmBatchSelection } from '@/features/vm/vm-batch-model'
import {
  aggPct,
  aggregate,
  ASC_FIRST,
  ROW_INTERACTIVE,
  rowData,
  SORT_VALUE,
  SummaryBar,
  ToggleBtn,
  type RowData,
  type SortKey,
} from '@/features/vm/vm-list-table'
import { ZONES, zoneOf, type VmZone } from '@/features/vm/vm-rack-model'
import { VmRowDetail } from '@/features/vm/vm-row-detail'
import {
  AccountCell,
  HealthCell,
  IqCell,
  LoadCell,
  QuotaCell,
  ResetCell,
  SchedCell,
  SpendCell,
  TodayCell,
  TotalCell,
} from './slot-list-cells'
import {
  gridColsFor,
  gridMinWidthFor,
  rowDimmed,
  SELECT_COL_WIDTH,
  slotResetSummary,
  useStoredFlag,
} from './slot-list-model'

type SlotSortKey = SortKey | 'iq' | 'reset'

type Ctx = { now: number; compact: boolean }

type Col = {
  key: string
  label: string
  /** 表头里跟在主标签后的浅色说明。 */
  sub?: string
  title?: string
  sort?: SlotSortKey
  num?: boolean
  /** 列组起点：左边画一条发丝线。 */
  group?: boolean
  cell: (r: RowData, ctx: Ctx) => ReactNode
}

function buildCols(showIq: boolean): Col[] {
  return [
    {
      key: 'sched',
      label: '调度',
      cell: (r, c) => <SchedCell vm={r.vm} compact={c.compact} />,
    },
    {
      key: 'health',
      label: '健康 · 24h',
      sort: 'health',
      group: true,
      cell: (r, c) => <HealthCell vm={r.vm} compact={c.compact} />,
    },
    ...(showIq
      ? [
          {
            key: 'iq',
            label: '测智',
            title:
              'GPT 槽位最新测智状态与近 12 次结果微条；点击胶囊可预览最新产物（降序优先置顶降智/异常）',
            sort: 'iq' as const,
            cell: (r: RowData, c: Ctx) => (
              <IqCell vm={r.vm} now={c.now} compact={c.compact} />
            ),
          },
        ]
      : []),
    {
      key: '5h',
      label: '5H',
      sort: '5h',
      cell: (r, c) => (
        <QuotaCell vm={r.vm} w={r.win['5h']} now={c.now} compact={c.compact} />
      ),
    },
    {
      key: '7d',
      label: '7D',
      sort: '7d',
      cell: (r, c) => (
        <QuotaCell vm={r.vm} w={r.win['7d']} now={c.now} compact={c.compact} />
      ),
    },
    {
      key: 'fable',
      label: 'Fable',
      sort: 'fable',
      cell: (r, c) => (
        <QuotaCell vm={r.vm} w={r.win.fable} now={c.now} compact={c.compact} />
      ),
    },
    {
      key: 'reset',
      label: '重置',
      title:
        '可用额度重置次数（GPT 重置券 / Claude 重置卡），以及 GPT 自动重置开关与今日已用次数',
      sort: 'reset',
      cell: (r, c) => <ResetCell vm={r.vm} now={c.now} compact={c.compact} />,
    },
    {
      key: 'load',
      label: '请求中',
      sub: ' / 执行位',
      title:
        '请求中：正在处理的请求数（点击按它排序）。执行位：已占用 / 上限。有排队时显示「排队 N」。',
      sort: 'inflight',
      num: true,
      group: true,
      cell: (r, c) => <LoadCell r={r} compact={c.compact} />,
    },
    {
      key: 'today',
      label: '今日请求',
      title: '北京时间今日 0 点起的请求数',
      sort: 'today',
      num: true,
      cell: (r) => <TodayCell r={r} />,
    },
    {
      key: 'spend',
      label: '7 天窗口花费',
      title: '7 天额度窗口内的花费；第二行是 Token 和每次请求成本',
      sort: 'spend',
      num: true,
      cell: (r, c) => <SpendCell r={r} compact={c.compact} />,
    },
    {
      key: 'total',
      label: '累计',
      title: '账号总计；没有账号总计时是保留日志合计（下界）',
      sort: 'total',
      num: true,
      cell: (r) => <TotalCell r={r} />,
    },
  ]
}

function slotSortValue(r: RowData, key: SlotSortKey, now: number): number | null {
  if (key === 'iq') return isCodexVm(r.vm) ? iqSortScore(r.vm.iq_check) : null
  if (key === 'reset') return slotResetSummary(r.vm, now).sortValue
  return SORT_VALUE[key](r)
}

function isAscFirst(key: SlotSortKey): boolean {
  return key !== 'iq' && key !== 'reset' && ASC_FIRST.has(key)
}

const CELL =
  'flex min-w-0 flex-col justify-center gap-[3px] overflow-hidden px-2.5 whitespace-nowrap'
const NUM = 'items-end text-right font-mono tabular-nums'
const GROUP_EDGE = 'border-l border-[color:var(--hairline)]'
/** 悬停 / 聚焦 / 展开时才出现。 */
const HOVER_ONLY =
  'opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 group-aria-expanded:opacity-100 motion-reduce:transition-none'

const DENSITY = [
  [false, '双行', '双行：主读数 + 灰色明细（56px 行高）'],
  [true, '单行', '单行：只留主读数（38px 行高），明细看悬停提示或展开'],
] as const

function DensitySwitch({
  compact,
  onChange,
}: {
  compact: boolean
  onChange: (compact: boolean) => void
}) {
  return (
    <div
      role='group'
      aria-label='行密度'
      className='inline-flex gap-0.5 rounded-lg bg-muted p-0.5'
    >
      {DENSITY.map(([value, text, title]) => (
        <button
          key={text}
          type='button'
          title={title}
          aria-pressed={compact === value}
          onClick={() => onChange(value)}
          className={cn(
            'h-6 min-w-10 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground',
            compact === value &&
              'bg-card text-foreground shadow-[0_1px_2px_oklch(0_0_0/12%),0_0_0_1px_var(--border)]'
          )}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

/**
 * fork 版槽位列表（见 `slot-list-model.ts` 顶部说明）。
 * props 与上游 `VmTable` 一致，列表页无需改动。
 */
export function SlotListTable({
  vms,
  accounts,
  zoom = 100,
  showSlotCode = true,
  selection,
}: {
  vms: Vm[]
  accounts?: UsageAccountRow[]
  /** 列表放大，100–200。100 为原尺寸。 */
  zoom?: number
  showSlotCode?: boolean
  selection?: VmBatchSelection
}) {
  const actions = useVmActions()
  const now = useNow()
  const [sort, setSort] = useState<{ key: SlotSortKey; dir: 1 | -1 } | null>(
    null
  )
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [grouped, setGrouped] = useStoredFlag('kin.vm.list-group', false)
  const [compact, setCompact] = useStoredFlag('kin.vm.list-compact', false)
  const [collapsed, setCollapsed] = useState<ReadonlySet<VmZone>>(
    () => new Set<VmZone>(['off', 'none', 'dead'])
  )
  const hasCodex = useMemo(() => vms.some(isCodexVm), [vms])
  const cols = useMemo(() => buildCols(hasCodex), [hasCodex])
  const effectiveSort = sort?.key === 'iq' && !hasCodex ? null : sort
  const toggleGroup = (k: VmZone) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })
  const rows = useMemo(() => {
    const list = vms.map((vm) => rowData(vm, accounts))
    if (!effectiveSort) return list
    const sortNow = Date.now()
    // 无数据永远排在最后，不随方向翻转。
    return list
      .map((r, i) => ({ r, i, v: slotSortValue(r, effectiveSort.key, sortNow) }))
      .sort((a, b) => {
        if (a.v == null || b.v == null)
          return a.v == null && b.v == null ? a.i - b.i : a.v == null ? 1 : -1
        return effectiveSort.dir * (a.v - b.v) || a.i - b.i
      })
      .map((x) => x.r)
  }, [vms, accounts, effectiveSort])

  const total = useMemo(() => aggregate(rows), [rows])
  const sections = grouped
    ? ZONES.map(({ key: k }) => {
        const list = rows.filter((r) => zoneOf(r.vm) === k)
        return { key: k, rows: list, agg: aggregate(list), head: true }
      }).filter((g) => g.rows.length)
    : [{ key: 'all' as const, rows, agg: total, head: false }]

  const onSort = (key: SlotSortKey) => {
    const ascFirst = isAscFirst(key)
    setSort((prev) =>
      prev?.key === key
        ? prev.dir === (ascFirst ? 1 : -1)
          ? { key, dir: ascFirst ? -1 : 1 }
          : null
        : { key, dir: ascFirst ? 1 : -1 }
    )
  }

  const setOpen = (id: string, open: boolean) =>
    setExpanded((prev) => {
      if (prev.has(id) === open) return prev
      const next = new Set(prev)
      if (open) next.add(id)
      else next.delete(id)
      return next
    })
  const toggle = (id: string) => setOpen(id, !expanded.has(id))
  const onRowClick = (e: MouseEvent<HTMLDivElement>, vm: Vm) => {
    if ((e.target as HTMLElement).closest(ROW_INTERACTIVE)) return
    if (String(window.getSelection?.() ?? '')) return
    if (selection) {
      selection.onToggle(vm.id, e.shiftKey)
      return
    }
    toggle(vm.id)
  }
  const onRowKey = (e: KeyboardEvent<HTMLDivElement>, vm: Vm) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault()
      actions.openDetail(vm)
    } else if (selection && e.key === ' ') {
      e.preventDefault()
      selection.onToggle(vm.id, e.shiftKey)
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      toggle(vm.id)
    } else if (e.key === 'Escape') {
      setOpen(vm.id, false)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const list = [
        ...(e.currentTarget
          .closest('[data-vm-table]')
          ?.querySelectorAll<HTMLElement>('[data-vm-row]') ?? []),
      ]
      const next =
        list[list.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]
      if (next) {
        e.preventDefault()
        next.focus()
      }
    }
  }

  const ctx: Ctx = { now, compact }
  const stickyLeft = 'sticky z-[2] bg-[var(--row-bg)]'
  const accountLeft = selection ? 'left-[34px]' : 'left-0'
  const gridCols = gridColsFor({ showIq: hasCodex })
  const gridMinWidth = gridMinWidthFor({ showIq: hasCodex })
  const gridStyle: CSSProperties = {
    gridTemplateColumns: selection
      ? `${SELECT_COL_WIDTH}px ${gridCols}`
      : gridCols,
  }
  const tableStyle: CSSProperties = {
    minWidth: gridMinWidth + (selection ? SELECT_COL_WIDTH : 0),
    ...(zoom === 100 ? null : { zoom: zoom / 100 }),
  }
  const schedLabel =
    total.gemini > 0
      ? total.gemini === total.n
        ? 'Gemini 状态'
        : '调度 / Gemini 状态'
      : '调度'
  const allRowIds = rows.map((r) => r.vm.id)
  const selectedRowCount = selection
    ? allRowIds.filter((id) => selection.selectedIds.has(id)).length
    : 0
  const allSelected =
    allRowIds.length > 0 && selectedRowCount === allRowIds.length
  const someSelected = selectedRowCount > 0 && !allSelected
  return (
    <div className='space-y-2'>
      <SummaryBar a={total} showSlotCode={showSlotCode} />
      <div className='flex items-center justify-end gap-1.5'>
        <ToggleBtn
          on={grouped}
          icon={Layers}
          onClick={() => setGrouped(!grouped)}
        >
          按状态分组
        </ToggleBtn>
        <DensitySwitch compact={compact} onChange={setCompact} />
      </div>
      <div
        data-vm-table
        data-density={compact ? 'compact' : 'comfortable'}
        className='overflow-x-auto rounded-lg border border-border/60 bg-card text-[12.5px]'
      >
        <div role='table' aria-label='槽位列表' style={tableStyle}>
          <div
            role='row'
            className='sticky top-0 z-[6] grid h-8 border-b bg-muted/40 text-[11.5px] text-muted-foreground [--row-bg:var(--card)]'
            style={gridStyle}
          >
            {selection ? (
              <div
                role='columnheader'
                className={cn(
                  stickyLeft,
                  'left-0 flex items-center justify-center'
                )}
              >
                <Checkbox
                  aria-label='全选当前列表槽位'
                  className='data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary/20 data-[state=indeterminate]:text-primary'
                  checked={
                    allSelected ? true : someSelected ? 'indeterminate' : false
                  }
                  disabled={allRowIds.length === 0}
                  onCheckedChange={() =>
                    selection.onToggleMany?.(allRowIds, !allSelected)
                  }
                />
              </div>
            ) : null}
            <div
              role='columnheader'
              className={cn(
                stickyLeft,
                accountLeft,
                'flex items-center px-2.5'
              )}
            >
              账号
            </div>
            {cols.map((c) => {
              const active = effectiveSort && c.sort === effectiveSort.key
              const label = c.key === 'sched' ? schedLabel : c.label
              return (
                <div
                  key={c.key}
                  role='columnheader'
                  title={c.title}
                  aria-sort={
                    active
                      ? effectiveSort.dir > 0
                        ? 'ascending'
                        : 'descending'
                      : undefined
                  }
                  className={cn(
                    'flex min-w-0 items-center px-2.5 whitespace-nowrap',
                    c.num && 'justify-end',
                    c.group && GROUP_EDGE,
                    active && 'font-semibold text-foreground'
                  )}
                >
                  {c.sort ? (
                    <button
                      type='button'
                      className='inline-flex items-center gap-0.5 rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
                      title={c.title ? `${c.title}\n点击排序` : '点击排序'}
                      onClick={() => onSort(c.sort!)}
                    >
                      {label}
                      {c.sub ? (
                        <span className='font-normal text-[color:var(--text-tertiary)]'>
                          {c.sub}
                        </span>
                      ) : null}
                      {active ? (
                        effectiveSort.dir > 0 ? (
                          <ArrowUp className='size-2.5' />
                        ) : (
                          <ArrowDown className='size-2.5' />
                        )
                      ) : null}
                    </button>
                  ) : (
                    label
                  )}
                </div>
              )
            })}
            <div role='columnheader'>
              <span className='sr-only'>操作</span>
            </div>
          </div>
          {sections.map((sec) => {
            const isCol = sec.head && collapsed.has(sec.key as VmZone)
            const pct = aggPct(sec.agg)
            return (
              <Fragment key={sec.key}>
                {sec.head ? (
                  <div className='border-b bg-muted/50'>
                    <div className='sticky left-0 flex h-8 w-max items-center gap-4 px-2.5 text-[11.5px] whitespace-nowrap text-muted-foreground'>
                      <button
                        type='button'
                        aria-expanded={!isCol}
                        className='inline-flex items-center gap-1.5 rounded-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
                        onClick={() => toggleGroup(sec.key as VmZone)}
                      >
                        <ChevronRight
                          className={cn(
                            'size-3 transition-transform motion-reduce:transition-none',
                            !isCol && 'rotate-90'
                          )}
                        />
                        {ZONES.find((z) => z.key === sec.key)?.label}
                        <span className='font-mono font-normal text-muted-foreground'>
                          {sec.rows.length} 台
                        </span>
                      </button>
                      <span>
                        成功率{' '}
                        <b className='font-mono text-foreground'>
                          {fmtHealthPct(pct)}
                        </b>
                      </span>
                      <span>
                        近 24h 请求{' '}
                        <b className='font-mono text-foreground'>
                          {fmtNum(sec.agg.req)}
                        </b>
                      </span>
                      <span>
                        7 天窗口花费{' '}
                        <b className='font-mono text-foreground'>
                          {sec.agg.spend ? fmtUsd(sec.agg.spend, 2) : '—'}
                        </b>
                      </span>
                      <span>
                        执行位{' '}
                        <b className='font-mono text-foreground'>
                          {sec.agg.used}/{sec.agg.cap}
                        </b>
                      </span>
                      {isCol ? (
                        <span className='text-[color:var(--text-tertiary)]'>
                          已折叠
                        </span>
                      ) : null}
                      {selection?.onToggleMany
                        ? (() => {
                            const secIds = sec.rows.map((r) => r.vm.id)
                            const secAll =
                              secIds.length > 0 &&
                              secIds.every((id) =>
                                selection.selectedIds.has(id)
                              )
                            return (
                              <button
                                type='button'
                                className='rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10'
                                onClick={() =>
                                  selection.onToggleMany?.(secIds, !secAll)
                                }
                              >
                                {secAll ? '取消本组' : '全选本组'}
                              </button>
                            )
                          })()
                        : null}
                    </div>
                  </div>
                ) : null}
                {isCol
                  ? null
                  : sec.rows.map((r) => {
                      const vm = r.vm
                      const open = expanded.has(vm.id)
                      const selected =
                        selection?.selectedIds.has(vm.id) ?? false
                      const label = vm.gemini
                        ? poolStatus(vm).text
                        : scheduleStateLabel(vm)
                      const dim = rowDimmed(vm)
                      const detailId = `vm-row-detail-${vm.id}`
                      const edge =
                        claudeTier(vm).key === 'max'
                          ? 'shadow-[inset_2px_0_0_var(--tier-max-border)]'
                          : vm.gemini
                            ? 'shadow-[inset_2px_0_0_var(--tier-gemini-border)]'
                            : null
                      return (
                        <div key={vm.id} role='rowgroup'>
                          <div
                            data-vm-row
                            role='row'
                            tabIndex={0}
                            aria-expanded={open}
                            aria-selected={selection ? selected : undefined}
                            aria-label={
                              selection
                                ? `${vm.id}，${label}。点击或按空格切换勾选`
                                : `${vm.id}，${label}。Enter 展开明细，Shift+Enter 打开详情`
                            }
                            className={cn(
                              'group relative grid cursor-pointer border-b border-[color:var(--hairline)] bg-[var(--row-bg)] outline-none [--row-bg:var(--card)] hover:[--row-bg:color-mix(in_oklab,var(--muted)_55%,var(--card))] focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:z-[4] focus-visible:after:border-2 focus-visible:after:border-ring',
                              compact ? 'h-[38px]' : 'h-14',
                              open &&
                                '[--row-bg:color-mix(in_oklab,var(--muted)_75%,var(--card))]',
                              selected &&
                                '[--row-bg:color-mix(in_oklab,var(--primary)_12%,var(--card))]'
                            )}
                            style={gridStyle}
                            onClick={(e) => onRowClick(e, vm)}
                            onKeyDown={(e) => onRowKey(e, vm)}
                          >
                            {selection ? (
                              <div
                                role='cell'
                                className={cn(
                                  stickyLeft,
                                  'left-0 flex items-center justify-center',
                                  edge
                                )}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  selection.onToggle(vm.id, e.shiftKey)
                                }}
                              >
                                <Checkbox
                                  checked={selected}
                                  aria-label={`选择 ${vm.name || vm.id}`}
                                  tabIndex={-1}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    selection.onToggle(vm.id, e.shiftKey)
                                  }}
                                />
                              </div>
                            ) : null}
                            <div
                              role='cell'
                              className={cn(
                                stickyLeft,
                                accountLeft,
                                CELL,
                                !selection && edge
                              )}
                            >
                              <div
                                className={cn(
                                  'flex min-w-0 flex-col gap-[3px]',
                                  dim && 'opacity-60'
                                )}
                              >
                                <AccountCell
                                  vm={vm}
                                  compact={compact}
                                  now={now}
                                />
                              </div>
                            </div>
                            {cols.map((c, i) => {
                              const keepBright =
                                i === 0 ||
                                (c.key === 'iq' &&
                                  Boolean(
                                    vm.iq_check?.isolated ||
                                      vm.iq_check?.status === 'degraded'
                                  ))
                              return (
                                <div
                                  key={c.key}
                                  role='cell'
                                  className={cn(
                                    CELL,
                                    c.num && NUM,
                                    c.group && GROUP_EDGE,
                                    // 调度列（第一列）以及降智/隔离的测智列保持可读，其余在关闭 / 不可调度时淡出。
                                    dim && !keepBright && 'opacity-[0.45]'
                                  )}
                                >
                                  {c.cell(r, ctx)}
                                </div>
                              )
                            })}
                            <div
                              role='cell'
                              className='flex items-center justify-end gap-px pr-1'
                            >
                              <Button
                                type='button'
                                size='icon'
                                variant='ghost'
                                className='size-6 text-muted-foreground'
                                aria-expanded={open}
                                aria-controls={detailId}
                                aria-label={`${open ? '收起' : '展开'} ${vm.id} 明细`}
                                title='展开明细（Enter）'
                                onClick={() => toggle(vm.id)}
                              >
                                <ChevronDown
                                  className={cn(
                                    'size-3.5 transition-transform duration-150 motion-reduce:transition-none',
                                    open && 'rotate-180'
                                  )}
                                />
                              </Button>
                              <span className={HOVER_ONLY}>
                                <VmActionMenu vm={vm} />
                              </span>
                            </div>
                          </div>
                          {open ? (
                            <VmRowDetail
                              id={detailId}
                              vm={vm}
                              accounts={accounts}
                              now={now}
                              onOpenDetail={() => actions.openDetail(vm)}
                            />
                          ) : null}
                        </div>
                      )
                    })}
              </Fragment>
            )
          })}
        </div>
      </div>
    </div>
  )
}

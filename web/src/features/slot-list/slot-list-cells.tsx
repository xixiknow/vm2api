import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Vm } from '@/types/panel-vm'
import {
  Ban,
  CircleOff,
  ExternalLink,
  TriangleAlert,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { fmtResetClock } from '@/lib/fable-status'
import { fmtAgo, fmtNum, fmtUsd } from '@/lib/format'
import { tierVisual } from '@/lib/tier-visual'
import { cn } from '@/lib/utils'
import {
  fmtHealthPct,
  HEALTH_FG,
  healthSummary,
  SLOT_BG,
  type SlotState,
} from '@/lib/vm-health'
import {
  clipLabel,
  formatSlotEmail,
  isCodexVm,
  slotRawEmail,
} from '@/lib/vm-kind'
import {
  claudeTier,
  poolStatus,
  scheduleStateLabel,
  seatTitle,
  type ScheduleStateLabel,
} from '@/lib/vm-status'
import { GeminiMockBadge, SupplierBadge } from '@/features/afo/supplier-badge'
import { supplierOfSlot } from '@/features/afo/types'
import { meQueryOptions } from '@/features/auth/queries'
import { IqHealthPill, IqMiniRecentStrip } from '@/features/gpt-iq/iq-badge'
import { NodePoolBadges } from '@/features/pools/node-pool-badges'
import { ProxyChip } from '@/features/proxies/proxy-chip'
import { vmProxyTone } from '@/features/proxies/proxy-tone'
import {
  SchedulableSwitch,
  vmSchedulableProps,
} from '@/features/vm/schedulable-switch'
import { SubscriptionExpiryBadge } from '@/features/vm/subscription-expiry-badge'
import { riskFg, RISK_SOLID, riskLevel } from '@/features/vm/usage-meter'
import { PlatformMark } from '@/features/vm/vm-account-identity'
import { useVmActions } from '@/features/vm/vm-actions-context'
import { geminiSchedSummary, type RowData } from '@/features/vm/vm-list-table'
import type { WindowReadout } from '@/features/vm/vm-rack-model'
import { schedulingPriorityTextClass } from '@/features/vm/vm-type-visual'
import { windowTiming } from '@/features/vm/window-timing'
import {
  credentialText,
  nodeExtra,
  OVERDUE,
  resetEta,
  runtimeExtra,
  shortCountdown,
  showCragFlag,
  slotResetSummary,
  totalSourceLabel,
} from './slot-list-model'

const TERT = 'text-[color:var(--text-tertiary)]'
const CAUTION = 'text-[color:var(--status-caution)]'
/** 第二行：灰色小字。 */
const LINE2 = 'min-w-0 truncate text-[11.5px] leading-4 text-muted-foreground'

/** 「开」不出文字，开关本身已经说明。 */
const STATE: Record<
  Exclude<ScheduleStateLabel, '开'>,
  { cls: string; icon: LucideIcon }
> = {
  受限: { cls: 'text-[color:var(--status-warn)]', icon: TriangleAlert },
  关: { cls: TERT, icon: CircleOff },
  不可调度: { cls: 'text-[color:var(--status-bad)]', icon: Ban },
}

function Sep() {
  return (
    <span aria-hidden className='shrink-0 text-muted-foreground/45'>
      ·
    </span>
  )
}

function joinWithSep(parts: ReactNode[]): ReactNode[] {
  return parts.flatMap((part, i) =>
    i === 0 ? [part] : [<Sep key={`sep-${i}`} />, part]
  )
}

/* ───────────────────────── 账号 ───────────────────────── */

export function AccountCell({
  vm,
  compact,
  now,
}: {
  vm: Vm
  compact: boolean
  now?: number
}) {
  const me = useQuery(meQueryOptions())
  const actions = useVmActions()
  const isAfoMode =
    me.data?.backend_mode === 'afo' || me.data?.afo_mode?.enabled === true
  const plan = vm.gemini
    ? vm.gemini.account?.plan || 'Gemini'
    : claudeTier(vm).label
  const email = slotRawEmail(vm)
  const emailText = email ? formatSlotEmail(email) : '未绑定邮箱'
  const runtime = runtimeExtra(vm)
  const node = nodeExtra(vm)
  const credential = credentialText(vm)
  const showSupplier = Boolean(supplierOfSlot(vm)) || isAfoMode
  const proxyDanger = vmProxyTone(vm) === 'danger'
  const nameTitle = vm.name ? `${vm.name} · ${vm.id}` : vm.id
  const facts = [emailText, runtime, credential, node].filter(Boolean)

  const supplier = showSupplier ? (
    <SupplierBadge
      key='supplier'
      vm={vm}
      compact
      showUntagged={isAfoMode}
      onClick={
        actions.openSupplierTag
          ? () => actions.openSupplierTag?.(vm)
          : undefined
      }
    />
  ) : null

  return (
    <>
      <div className='flex min-w-0 items-center gap-1.5 leading-[18px]'>
        <PlatformMark vm={vm} />
        <button
          type='button'
          className='inline-flex min-w-0 items-center gap-1 rounded-sm font-mono text-[13px] font-semibold text-foreground underline-offset-[3px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring'
          title={[
            nameTitle,
            compact ? facts.join(' · ') : null,
            '点击打开详情页（Shift+Enter）',
          ]
            .filter(Boolean)
            .join('\n')}
          aria-label={`打开 ${vm.id} 详情页`}
          onClick={() => actions.openDetail(vm)}
        >
          <span className='truncate'>{clipLabel(vm.name || vm.id, 16)}</span>
          <ExternalLink
            className={cn(
              'size-3 shrink-0 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none',
              TERT
            )}
            aria-hidden
          />
        </button>
        {plan && plan !== '—' ? (
          <span
            className={cn(
              'shrink-0 rounded-[3px] px-1 font-mono text-[10px] leading-[1.6] font-semibold',
              tierVisual(vm).badge
            )}
          >
            {plan}
          </span>
        ) : null}
        {showCragFlag(vm) ? (
          <span
            className='shrink-0 rounded-[3px] bg-orange-200 px-1 font-mono text-[10px] leading-[1.5] font-semibold text-orange-900 dark:bg-orange-400/20 dark:text-orange-300'
            title='当前内核：crag'
          >
            crag
          </span>
        ) : null}
        <GeminiMockBadge vm={vm} compact />
        <SubscriptionExpiryBadge
          vm={vm}
          now={now}
          compact
          onClick={
            actions.openSubscriptionExpiry
              ? () => actions.openSubscriptionExpiry?.(vm)
              : undefined
          }
        />
        {compact && proxyDanger ? (
          // 有票没代理会 fail closed，单行模式也得看得见。
          <ProxyChip vm={vm} compact className='shrink-0' />
        ) : null}
        {compact ? supplier : null}
      </div>
      {compact ? null : (
        <div className='flex min-w-0 items-center gap-1.5 overflow-hidden text-[11.5px] leading-4 whitespace-nowrap text-muted-foreground'>
          {joinWithSep(
            [
              <span key='email' className='shrink-0' title={email}>
                {emailText}
              </span>,
              <ProxyChip
                key='proxy'
                vm={vm}
                compact
                className='shrink-0 border-0 bg-transparent px-0 py-0'
              />,
              vm.pools?.length ? (
                <NodePoolBadges
                  key='pools'
                  pools={vm.pools}
                  maxVisible={1}
                  compact
                  className='shrink-0 flex-nowrap'
                />
              ) : null,
              supplier,
              runtime ? (
                <span key='runtime' className='shrink-0'>
                  {runtime}
                </span>
              ) : null,
              <span key='credential' className='shrink-0'>
                {credential}
              </span>,
              node ? (
                <span key='node' className='max-w-[96px] truncate' title={node}>
                  {node}
                </span>
              ) : null,
            ].filter(Boolean)
          )}
        </div>
      )}
    </>
  )
}

/* ───────────────────────── 调度 ───────────────────────── */

function PriorityPill({ vm }: { vm: Vm }) {
  const level = Number(vm.schedule_level)
  const ok = Number.isInteger(level) && level >= 1 && level <= 10
  const manual = vm.schedule_level_mode === 'manual'
  return (
    <span
      className={cn(
        'shrink-0 rounded-[3px] px-1 font-mono text-[11px] leading-[1.5] font-bold tabular-nums',
        ok
          ? cn(
              schedulingPriorityTextClass(level),
              manual ? 'shadow-[inset_0_0_0_1px_currentColor]' : 'bg-muted'
            )
          : TERT
      )}
      title={
        ok
          ? `${manual ? '手动（manual，描边）' : '自动（auto）'} · 有效值 ${level}（1–10，数字越大越优先）`
          : '没有调度优先级'
      }
    >
      P{ok ? level : '—'}
    </span>
  )
}

function WarmupBadge({ warmup }: { warmup: NonNullable<Vm['warmup']> }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-[3px] px-1 font-mono text-[10px] leading-[1.5] font-semibold',
        warmup.phase === 'abnormal'
          ? 'bg-red-200 text-red-900 dark:bg-red-400/20 dark:text-red-300'
          : warmup.phase === 'paused'
            ? 'bg-amber-200 text-amber-900 dark:bg-amber-400/20 dark:text-amber-300'
            : 'bg-sky-200 text-sky-900 dark:bg-sky-400/20 dark:text-sky-300'
      )}
      title={`预热中 · ${warmup.accumulated_minutes}min · 目标 ${warmup.target_rpm} RPM${warmup.last_fatal_at ? ` · 近窗致命错误 ${warmup.last_fatal_at}` : ''}`}
    >
      预热
    </span>
  )
}

export function SchedCell({ vm, compact }: { vm: Vm; compact: boolean }) {
  const label = scheduleStateLabel(vm)
  const tone = poolStatus(vm)
  const breaker = label === '受限' && tone.key === 'circuit'
  const gemini = geminiSchedSummary(vm)
  const reason = gemini
    ? gemini.text
    : label === '受限' || label === '不可调度'
      ? vm.restriction_text || vm.unschedulable_text || tone.text
      : null
  const reasonTitle = gemini?.title ?? reason ?? undefined
  const state = label === '开' ? null : STATE[label]
  const StateIcon = breaker ? Zap : state?.icon
  const reasonCls =
    label === '关'
      ? TERT
      : breaker || gemini?.warn
        ? CAUTION
        : state
          ? state.cls
          : 'text-muted-foreground'
  return (
    <>
      <div
        className='flex min-w-0 items-center gap-2'
        title={compact ? reasonTitle : undefined}
      >
        <SchedulableSwitch {...vmSchedulableProps(vm)} />
        {state && StateIcon ? (
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold',
              breaker ? CAUTION : state.cls
            )}
          >
            <StateIcon className='size-3 shrink-0' aria-hidden />
            {label}
          </span>
        ) : null}
        <PriorityPill vm={vm} />
        {vm.warmup ? <WarmupBadge warmup={vm.warmup} /> : null}
        {compact && !state && gemini?.warn ? (
          <TriangleAlert
            className={cn('size-3 shrink-0', CAUTION)}
            aria-label={gemini.text ?? '注意'}
          />
        ) : null}
      </div>
      {!compact && reason ? (
        <div className={cn(LINE2, reasonCls)} title={reasonTitle}>
          {reason}
        </div>
      ) : null}
    </>
  )
}

/* ───────────────────────── 健康 ───────────────────────── */

/** 颜色 + 填充高度双重编码（越高越糟）；没请求的格子只画底轨。 */
const SLOT_FILL: Record<SlotState, string> = {
  ok: '60%',
  slow: '80%',
  down: '100%',
  none: '0%',
}

const EMPTY_SLOTS: SlotState[] = Array.from({ length: 48 }, () => 'none')

function HealthStrip({
  slots,
  compact,
}: {
  slots: SlotState[]
  compact: boolean
}) {
  return (
    <span
      role='img'
      aria-label='近 24 小时 48 格请求健康时间线'
      className={cn(
        'grid min-w-0 gap-px',
        compact ? 'h-3.5 flex-1' : 'h-[11px] w-full'
      )}
      style={{ gridTemplateColumns: `repeat(${slots.length}, minmax(0, 1fr))` }}
    >
      {slots.map((s, i) => (
        <i
          key={i}
          className='block rounded-[1px]'
          style={{
            background:
              s === 'none'
                ? 'var(--track)'
                : `linear-gradient(to top, ${SLOT_BG[s]} ${SLOT_FILL[s]}, var(--track) ${SLOT_FILL[s]})`,
          }}
        />
      ))}
    </span>
  )
}

export function HealthCell({ vm, compact }: { vm: Vm; compact: boolean }) {
  const notBilled = Boolean(
    vm.gemini && !vm.gemini.billing_ready && !vm.health_24h
  )
  const h = healthSummary(vm.health_24h)
  const has = !notBilled && h.req > 0
  const pct = has ? (
    <b
      className={cn('font-mono font-bold tabular-nums', HEALTH_FG[h.tone])}
      title='近 24h 成功请求 ÷ 总请求'
    >
      {fmtHealthPct(h.pct)}
    </b>
  ) : (
    <span className={cn('font-mono', TERT)}>—</span>
  )
  const strip = (
    <HealthStrip slots={notBilled ? EMPTY_SLOTS : h.slots} compact={compact} />
  )
  if (compact) {
    return (
      <div
        className='flex min-w-0 items-center gap-2'
        title={
          has ? `成功 ${fmtNum(h.ok)} / 总数 ${fmtNum(h.req)}` : '24h 无请求'
        }
      >
        <span className='w-[46px] shrink-0'>{pct}</span>
        {strip}
      </div>
    )
  }
  return (
    <>
      <div className='flex min-w-0 items-center gap-1.5 leading-[18px]'>
        {pct}
        {notBilled ? null : has ? (
          <span
            className='font-mono text-[11.5px] text-muted-foreground tabular-nums'
            title={`成功 ${fmtNum(h.ok)} / 总数 ${fmtNum(h.req)}`}
          >
            {h.ok}/{h.req}
          </span>
        ) : (
          <span className={cn('text-[11.5px]', TERT)}>24h 无请求</span>
        )}
      </div>
      {strip}
    </>
  )
}

/* ───────────────────────── 测智（独立列，仅 GPT 槽显示） ───────────────────────── */

function compactAgo(value: unknown, now: number): string {
  const t = Date.parse(String(value ?? ''))
  if (!Number.isFinite(t)) return ''
  const min = Math.floor(Math.max(0, now - t) / 60_000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

export function IqCell({
  vm,
  now,
  compact,
}: {
  vm: Vm
  now: number
  compact: boolean
}) {
  if (!isCodexVm(vm)) {
    return (
      <span className={cn('font-mono', TERT)} title='仅 GPT 槽位支持测智'>
        —
      </span>
    )
  }
  const iq = vm.iq_check
  const outcomes = iq?.recent_outcomes
  const ago = iq?.last_checked_at ? compactAgo(iq.last_checked_at, now) : ''
  return (
    <>
      <div className='flex min-w-0 items-center gap-1 leading-[18px]'>
        <IqHealthPill vm={vm} showWhenIdle className='ml-0' />
      </div>
      {compact || !iq ? null : outcomes && outcomes.length > 0 ? (
        <div
          className='flex min-w-0 items-center gap-1.5'
          title={`近 ${outcomes.length} 次测智记录${iq.last_checked_at ? ` · 上次 ${fmtAgo(iq.last_checked_at, now)}` : ''}`}
        >
          <IqMiniRecentStrip outcomes={outcomes} className='h-[7px] flex-1' />
          {ago ? (
            <span className='shrink-0 font-mono text-[10.5px] leading-4 text-muted-foreground tabular-nums'>
              {ago}
            </span>
          ) : null}
        </div>
      ) : iq.summary_24h.total > 0 ? (
        <div className={cn(LINE2, 'font-mono tabular-nums')}>
          {iq.summary_24h.normal}/{iq.summary_24h.total}
          {ago ? ` · ${ago}` : ''}
        </div>
      ) : (
        <div className={cn(LINE2, TERT)}>
          {iq.running ? '测智中…' : iq.enabled ? '待首测' : '定时关闭'}
        </div>
      )}
    </>
  )
}

/* ───────────────────────── 重置次数 / 自动重置 ───────────────────────── */

export function ResetCell({
  vm,
  now,
  compact,
}: {
  vm: Vm
  now: number
  compact: boolean
}) {
  const info = slotResetSummary(vm, now)
  if (info.kind === 'na') {
    return (
      <span className={cn('font-mono', TERT)} title={info.title}>
        —
      </span>
    )
  }

  const auto = info.autoReset
  const countNode =
    info.count != null ? (
      info.count > 0 ? (
        <b
          className={cn(
            'font-mono text-[12.5px] font-bold tabular-nums',
            info.coolingDown ||
              info.expiryTone === 'urgent' ||
              auto?.should_rescue
              ? 'text-[color:var(--status-warn)]'
              : 'text-[color:var(--status-ok)]'
          )}
        >
          {info.count} 次
        </b>
      ) : (
        <span className={cn('font-mono text-[12px] tabular-nums', TERT)}>
          0 次
        </span>
      )
    ) : (
      <span className={cn('text-[11.5px]', TERT)}>{info.emptyLabel}</span>
    )

  const autoPill = auto ? (
    auto.auto_paused ? (
      <span className='shrink-0 rounded-[3px] bg-[color:var(--status-warn-bg)] px-1 text-[10px] leading-[1.5] font-semibold text-[color:var(--status-warn)]'>
        暂停
      </span>
    ) : auto.enabled ? (
      <span className='shrink-0 rounded-[3px] bg-[color:var(--status-ok-solid)]/12 px-1 text-[10px] leading-[1.5] font-medium text-[color:var(--status-ok)]'>
        自动
      </span>
    ) : null
  ) : null

  let line2Parts: ReactNode[] = []
  if (!compact) {
    if (info.kind === 'codex') {
      if (info.count && info.earliestExpiresMs && info.earliestExpiresMs > now) {
        line2Parts.push(
          <span
            key='exp'
            className={cn(
              'shrink-0 font-mono tabular-nums',
              info.expiryTone === 'urgent'
                ? 'font-medium text-[color:var(--status-bad)]'
                : info.expiryTone === 'soon'
                  ? 'text-[color:var(--status-warn)]'
                  : undefined
            )}
          >
            {shortCountdown(info.earliestExpiresMs - now)}过期
          </span>
        )
      }
      if (auto) {
        if (auto.auto_paused) {
          line2Parts.push(
            <span key='auto' className='truncate text-[color:var(--status-warn)]'>
              自动暂停
            </span>
          )
        } else if (auto.should_rescue) {
          line2Parts.push(
            <span key='auto' className='truncate text-[color:var(--status-warn)]'>
              待抢救
            </span>
          )
        } else if (auto.enabled) {
          line2Parts.push(
            <span key='auto' className='truncate font-mono tabular-nums'>
              今 {auto.daily_count}/{auto.max_per_day}
            </span>
          )
        } else {
          line2Parts.push(
            <span key='auto' className={cn('truncate', TERT)}>
              自动关
            </span>
          )
        }
      }
    } else if (info.kind === 'claude') {
      if (info.cardSummary) {
        line2Parts.push(
          <span
            key='card'
            className={cn(
              'truncate',
              info.coolingDown && 'text-[color:var(--status-warn)]'
            )}
          >
            {info.cardSummary}
          </span>
        )
      }
      if (
        info.count &&
        info.earliestExpiresMs &&
        info.earliestExpiresMs > now &&
        info.expiryTone
      ) {
        line2Parts.push(
          <span
            key='exp'
            className={cn(
              'shrink-0 font-mono tabular-nums',
              info.expiryTone === 'urgent'
                ? 'font-medium text-[color:var(--status-bad)]'
                : 'text-[color:var(--status-warn)]'
            )}
          >
            {shortCountdown(info.earliestExpiresMs - now)}过期
          </span>
        )
      }
    }
  }

  return (
    <div className='min-w-0' title={info.title}>
      <div className='flex min-w-0 items-center gap-1 leading-[18px]'>
        {countNode}
        {autoPill}
      </div>
      {!compact && line2Parts.length > 0 ? (
        <div className='flex min-w-0 items-center gap-1 overflow-hidden text-[11px] leading-4 whitespace-nowrap text-muted-foreground'>
          {joinWithSep(line2Parts)}
        </div>
      ) : null}
    </div>
  )
}

/* ───────────────────────── 5H / 7D / Fable ───────────────────────── */

export function QuotaCell({
  vm,
  w,
  now,
  compact,
}: {
  vm: Vm
  w: WindowReadout | undefined
  now: number
  compact: boolean
}) {
  const bar = compact ? 'h-[3px]' : 'h-1'
  if (!w)
    return (
      <span className={cn('font-mono', TERT)} title='不适用'>
        —
      </span>
    )
  if (w.note && w.note !== '未探测') {
    // Fable 的说明：满 / 拒 / 无权限是问题，保持警示色；「—」「可用」不是。
    const quiet = w.note === '—' || w.note === '可用'
    return (
      <span
        className={cn(
          'truncate',
          w.note === '—'
            ? cn('font-mono', TERT)
            : quiet
              ? 'text-muted-foreground'
              : 'text-[color:var(--status-warn)]'
        )}
        title={w.note}
      >
        {w.note}
      </span>
    )
  }
  const left = vm.has_token ? resetEta(w.reset, now) : null
  const overdue = left === OVERDUE
  if (w.pct == null) {
    const expired = Boolean(w.expired) || overdue
    if (expired) {
      const clock = fmtResetClock(w.reset)
      return (
        <div
          className={cn(
            'grid w-full grid-cols-[auto_1fr] items-baseline font-mono tabular-nums',
            compact ? 'gap-y-0.5' : 'gap-y-1'
          )}
          title={`${w.label} 窗口已过重置时间${clock ? `（${clock}）` : ''}，等待下次采样更新`}
        >
          <span className='text-[11.5px] leading-4 text-muted-foreground'>
            待刷新
          </span>
          <span
            className={cn(
              'text-right text-[11px] leading-4 whitespace-nowrap',
              TERT
            )}
          >
            {OVERDUE}
          </span>
          <span
            className={cn(
              'col-span-2 block rounded-full bg-[repeating-linear-gradient(135deg,var(--muted)_0_3px,transparent_3px_6px)] shadow-[inset_0_0_0_1px_var(--track)]',
              bar
            )}
            aria-hidden
          />
        </div>
      )
    }
    return (
      <div
        className={cn('grid w-full', compact ? 'gap-y-0.5' : 'gap-y-1')}
        title='未探测'
      >
        <span className={cn('text-[11.5px] leading-4', TERT)}>未测</span>
        <span
          className={cn(
            'block rounded-full bg-[repeating-linear-gradient(135deg,var(--muted)_0_3px,transparent_3px_6px)] shadow-[inset_0_0_0_1px_var(--track)]',
            bar
          )}
          aria-hidden
        />
      </div>
    )
  }
  const t = windowTiming(w, now)
  if (overdue) {
    const clock = fmtResetClock(w.reset)
    return (
      <div
        className={cn(
          'grid w-full grid-cols-[auto_1fr] items-baseline font-mono tabular-nums',
          compact ? 'gap-y-0.5' : 'gap-y-1'
        )}
        title={`${w.label} 已过重置时间${clock ? `（${clock}）` : ''}，上次读数 ${w.pct.toFixed(0)}%，等待下次采样刷新`}
      >
        <span className='text-[11.5px] leading-4 text-muted-foreground'>
          {w.pct === 0 ? '0%' : '待刷新'}
        </span>
        <span
          className={cn(
            'text-right text-[11px] leading-4 whitespace-nowrap',
            TERT
          )}
        >
          {OVERDUE}
        </span>
        <span
          className={cn(
            'col-span-2 block rounded-full bg-[repeating-linear-gradient(135deg,var(--muted)_0_3px,transparent_3px_6px)] shadow-[inset_0_0_0_1px_var(--track)]',
            bar
          )}
          aria-hidden
        />
      </div>
    )
  }
  const full = w.pct >= 100
  const hot = w.pct >= 90
  const eta = full ? (left ? `${left}恢复` : '已满') : left || '未开窗'
  return (
    <div
      className={cn(
        'grid w-full grid-cols-[auto_1fr] items-baseline font-mono tabular-nums',
        compact ? 'gap-y-0.5' : 'gap-y-1'
      )}
      title={`${w.label} 用量 ${w.pct.toFixed(0)}%${
        t.elapsedPct != null
          ? ` · 时间已过 ${t.elapsedPct.toFixed(0)}% · ${fmtResetClock(w.reset)} 重置`
          : ''
      }`}
    >
      <span
        className={cn(
          'leading-4',
          w.pct >= 70 ? riskFg(w.pct) : 'text-foreground',
          hot ? 'font-extrabold' : 'font-medium'
        )}
      >
        {w.pct.toFixed(0)}%
      </span>
      <span
        className={cn(
          'text-right text-[11px] leading-4 whitespace-nowrap',
          full
            ? 'font-semibold text-[color:var(--status-bad)]'
            : !left
              ? TERT
              : 'text-muted-foreground'
        )}
      >
        {eta}
      </span>
      <span className={cn('relative col-span-2 rounded-full bg-muted', bar)}>
        <i
          className='absolute inset-y-0 left-0 rounded-full'
          style={{
            width: `${Math.min(100, w.pct)}%`,
            backgroundColor: RISK_SOLID[riskLevel(w.pct)],
          }}
        />
      </span>
    </div>
  )
}

/* ───────────────────────── 负载 / 花费 ───────────────────────── */

/** 请求中是主读数；执行位放第二行；排队只在 >0 时出现，并且单行模式也看得见。 */
export function LoadCell({ r, compact }: { r: RowData; compact: boolean }) {
  const { inflight, queue, seatsUsed, seatsMax } = r
  const full =
    seatsUsed != null &&
    seatsMax != null &&
    seatsMax > 0 &&
    seatsUsed >= seatsMax
  return (
    <>
      <div className='flex items-center justify-end gap-1.5 leading-[18px]'>
        {queue ? (
          <span
            className='rounded-[3px] bg-[color:var(--status-warn-bg)] px-1 font-sans text-[10.5px] leading-[1.6] font-semibold text-[color:var(--status-warn)]'
            title={`该槽位上排队的请求 ${queue}`}
          >
            排队 {queue}
          </span>
        ) : null}
        {inflight == null ? (
          <span className={TERT}>—</span>
        ) : (
          <b
            className={cn(
              inflight ? 'font-semibold' : cn('font-normal', TERT),
              full && 'text-[color:var(--status-warn)]'
            )}
            title={seatTitle(r.vm)}
          >
            {inflight}
          </b>
        )}
      </div>
      {compact || seatsMax == null ? null : (
        <div
          className={cn(
            LINE2,
            full && 'font-semibold text-[color:var(--status-warn)]'
          )}
          title={seatTitle(r.vm)}
        >
          执行位 {seatsUsed ?? '—'}/{seatsMax}
        </div>
      )}
    </>
  )
}

export function TodayCell({ r }: { r: RowData }) {
  return r.today ? (
    <b className='font-semibold'>{fmtNum(r.today)}</b>
  ) : (
    <span className={TERT}>0</span>
  )
}

export function SpendCell({ r, compact }: { r: RowData; compact: boolean }) {
  const detail = [
    r.tokens ? fmtNum(r.tokens) : null,
    r.perReq == null ? null : `$${r.perReq.toFixed(3)}/次`,
  ].filter(Boolean)
  return (
    <>
      <div className='leading-[18px]'>
        {r.spend ? (
          <b className='font-semibold'>{fmtUsd(r.spend, 2)}</b>
        ) : (
          <span className={TERT}>—</span>
        )}
      </div>
      {compact || !detail.length ? null : (
        <div
          className={LINE2}
          title={`7 天窗口 Token ${r.tokens ? fmtNum(r.tokens) : '—'} · 每次请求 ${
            r.perReq == null ? '—' : `$${r.perReq.toFixed(3)}`
          }`}
        >
          {detail.join(' · ')}
        </div>
      )}
    </>
  )
}

export function TotalCell({ r }: { r: RowData }) {
  return r.total ? (
    <span className='text-muted-foreground' title={totalSourceLabel(r.vm)}>
      {fmtUsd(r.total, 0)}
    </span>
  ) : (
    <span className={TERT}>—</span>
  )
}

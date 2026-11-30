import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Vm } from '@/types/panel-vm'
import { Eye, Loader2, Play, ShieldCheck, ShieldOff } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { fmtResetClock } from '@/lib/fable-status'
import { fmtAgo, fmtExpiresAt, fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import { isCodexVm } from '@/lib/vm-kind'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { StatusMark } from '@/components/status-mark'
import { vmQueryOptions, vmsListQueryOptions } from '@/features/vm/queries'
import {
  buildRecentIqSlots,
  fmtDurationSec,
  formatIq24hLine,
  IQ_BENCHMARK_LABELS,
  IQ_BUCKET_BG,
  IQ_BUCKET_LABEL,
  IQ_SKIP_REASON_LABELS,
  iqBucketState,
  iqErrorText,
  iqOutcomeState,
  iqPillVisual,
  iqStatusTone,
  RECENT_IQ_RUNS,
  shouldShowIqBadge,
  type IqPillVisual,
} from './format'
import { IqPreviewDialog } from './iq-preview-dialog'
import {
  gptIqConfigQueryOptions,
  gptIqEventsQueryOptions,
  gptIqSlotsQueryOptions,
  vmIqCheckQueryOptions,
} from './queries'
import type {
  GptIqBuckets24h,
  GptIqHistoryItem,
  GptIqStatus,
} from './types'

const PILL_CLS = {
  ok: 'border-[color:var(--status-ok-solid)]/35 bg-[color:var(--status-ok-solid)]/12 text-[color:var(--status-ok)]',
  bad: 'border-[color:var(--status-bad-solid)]/45 bg-[color:var(--status-bad-solid)]/14 text-[color:var(--status-bad)] font-semibold',
  caution:
    'border-[color:var(--status-caution-solid)]/40 bg-[color:var(--status-caution-solid)]/12 text-[color:var(--status-caution)]',
  warn: 'border-[color:var(--status-warn-solid)]/40 bg-[color:var(--status-warn-solid)]/12 text-[color:var(--status-warn)]',
  running: 'border-primary/40 bg-primary/10 text-primary',
  none: 'border-border/70 bg-muted/50 text-[color:var(--text-tertiary)]',
} as const

/**
 * Compact inline IQ status pill for GPT slots (used in dedicated list column, rack cards, etc.).
 * Clicking opens the latest preview artifact when available (stopping row expand propagation).
 */
export function IqHealthPill({
  vm,
  className,
  showWhenIdle = false,
}: {
  vm: Vm
  className?: string
  /** 独立「测智」列中，未开启且从未测过的 GPT 槽也展示安静的「未开」占位。 */
  showWhenIdle?: boolean
}) {
  const [previewOpen, setPreviewOpen] = useState(false)
  const iq = vm.iq_check
  if (!isCodexVm(vm)) return null
  if (!iq) {
    if (!showWhenIdle) return null
    return (
      <span
        className={cn(
          'inline-flex h-[18px] shrink-0 items-center rounded border px-1.5 text-[10.5px] leading-none font-medium whitespace-nowrap',
          PILL_CLS.none,
          className
        )}
        title='尚未加载或未开启 GPT 测智'
      >
        未测
      </span>
    )
  }
  const active = shouldShowIqBadge(iq)
  if (!active && !showWhenIdle) return null

  const visual: IqPillVisual = active
    ? iqPillVisual(iq)
    : { text: '未开', tone: 'none' }
  const canPreview = iq.has_artifact

  const pillContent = (
    <>
      {visual.tone === 'running' ? (
        <Loader2 className='size-2.5 shrink-0 animate-spin' aria-hidden />
      ) : iq.isolated ? (
        <ShieldOff className='size-2.5 shrink-0' aria-hidden />
      ) : null}
      <span>{visual.text}</span>
    </>
  )

  const pillClass = cn(
    'inline-flex h-[18px] shrink-0 items-center gap-1 rounded border px-1.5 text-[10.5px] leading-none font-medium whitespace-nowrap transition-opacity',
    !className && 'ml-auto',
    PILL_CLS[visual.tone],
    visual.muted && 'opacity-60',
    canPreview && 'cursor-pointer hover:brightness-110',
    className
  )

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          {canPreview ? (
            <button
              type='button'
              data-row-stop
              className={pillClass}
              aria-label={`测智状态 ${visual.text}，点击预览最新结果`}
              onClick={(e) => {
                e.stopPropagation()
                setPreviewOpen(true)
              }}
            >
              {pillContent}
            </button>
          ) : (
            <span className={pillClass} aria-label={`测智状态 ${visual.text}`}>
              {pillContent}
            </span>
          )}
        </TooltipTrigger>
        <TooltipContent side='top' className='max-w-xs space-y-1 text-[11px]'>
          <div className='flex items-center justify-between gap-3 font-semibold'>
            <span>
              测智 · {IQ_BENCHMARK_LABELS[iq.benchmark]} ({iq.model})
            </span>
            <span>{visual.text}</span>
          </div>
          <div>{formatIq24hLine(iq)}</div>
          {iq.last_checked_at ? (
            <div className='text-muted-foreground'>
              最近：
              {fmtAgo(iq.last_checked_at) || fmtExpiresAt(iq.last_checked_at)}
              {iq.last_duration_ms != null
                ? ` · ${fmtDurationSec(iq.last_duration_ms)}`
                : ''}
              {iq.stale_24h ? '（已超过 24h）' : ''}
            </div>
          ) : null}
          {iq.next_run_at && iq.enabled && !iq.isolated ? (
            <div className='text-muted-foreground'>
              下次计划：{fmtExpiresAt(iq.next_run_at)}
            </div>
          ) : null}
          {iq.isolated ? (
            <div className='text-[color:var(--status-bad)]'>
              已自动停止调度隔离 · 点开明细可复测或解除隔离
            </div>
          ) : null}
          {iq.reason ? (
            <div className='border-t pt-1 text-muted-foreground'>
              {iq.reason}
            </div>
          ) : null}
          {canPreview ? (
            <div className='text-[10.5px] opacity-80'>点击胶囊预览最新结果</div>
          ) : null}
        </TooltipContent>
      </Tooltip>
      {canPreview ? (
        <IqPreviewDialog
          vmId={vm.id}
          vmName={vm.name || vm.id}
          open={previewOpen}
          onOpenChange={setPreviewOpen}
        />
      ) : null}
    </>
  )
}

const MINI_RECENT_SLOTS = 12

/** 列表独立「测智」列第二行的迷你近 12 次逐次色彩条（左补空位、右最新）。 */
export function IqMiniRecentStrip({
  outcomes,
  className,
}: {
  outcomes?: readonly GptIqStatus[] | null
  className?: string
}) {
  const list = Array.isArray(outcomes) ? outcomes.slice(-MINI_RECENT_SLOTS) : []
  const pad = Math.max(0, MINI_RECENT_SLOTS - list.length)
  return (
    <span
      role='img'
      aria-label={`近 ${MINI_RECENT_SLOTS} 次测智结果（已有 ${list.length} 次）`}
      className={cn('grid h-1.5 w-full min-w-0 gap-px', className)}
      style={{
        gridTemplateColumns: `repeat(${MINI_RECENT_SLOTS}, minmax(0, 1fr))`,
      }}
    >
      {Array.from({ length: pad }, (_, i) => (
        <i
          key={`pad-${i}`}
          className='block rounded-[1px]'
          style={{ backgroundColor: IQ_BUCKET_BG.none }}
        />
      ))}
      {list.map((st, idx) => (
        <i
          key={`run-${idx}`}
          className='block rounded-[1px]'
          style={{ backgroundColor: IQ_BUCKET_BG[iqOutcomeState(st)] }}
        />
      ))}
    </span>
  )
}

function formatRecentRunTitle(item: GptIqHistoryItem, fromLatest: number) {
  const seqLabel = fromLatest === 1 ? '最近一次' : `倒数第 ${fromLatest} 次`
  const tone = iqStatusTone(item.status, {
    isolated: item.isolated,
    referenceOnly: item.reference_only,
  })
  const parts = [
    seqLabel,
    fmtResetClock(item.at) || fmtExpiresAt(item.at),
    tone.text,
    `${IQ_BENCHMARK_LABELS[item.benchmark]} · ${item.model}`,
    item.duration_ms != null ? fmtDurationSec(item.duration_ms) : null,
    item.trigger === 'manual' ? '手动' : '定时',
    item.reason || item.error || null,
  ].filter(Boolean)
  return parts.join(' · ')
}

/**
 * 24 小时分桶色彩条 + 近 48 次逐次色彩条（均为固定 48 列 CSS Grid，总长度与单格宽度严格一致）。
 */
export function IqDualTimelines({
  buckets,
  history,
  className,
}: {
  buckets?: GptIqBuckets24h | null
  history?: readonly GptIqHistoryItem[] | null
  className?: string
}) {
  const startMs = buckets ? Date.parse(buckets.start) : 0
  const slotMin = buckets?.slot_min ?? 30
  const bucketList = buckets?.buckets ?? []
  const recent = buildRecentIqSlots(history, RECENT_IQ_RUNS)

  return (
    <div className={cn('space-y-2', className)}>
      {bucketList.length > 0 ? (
        <div className='space-y-1'>
          <div className='flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground'>
            <span>近 24h（每 {slotMin}m）</span>
            <span className='font-mono tabular-nums'>
              满血 {fmtNum(buckets?.normal ?? 0)} / 降智{' '}
              <b
                className={cn(
                  (buckets?.degraded ?? 0) > 0 &&
                    'text-[color:var(--status-bad)]'
                )}
              >
                {fmtNum(buckets?.degraded ?? 0)}
              </b>{' '}
              / 异常 {fmtNum(buckets?.error ?? 0)}
            </span>
          </div>
          <div
            className='grid h-3.5 w-full gap-px'
            style={{
              gridTemplateColumns: `repeat(${bucketList.length}, minmax(0, 1fr))`,
            }}
            aria-label='近 24 小时测智时间线'
          >
            {bucketList.map((tuple, idx) => {
              const st = iqBucketState(tuple)
              const [n, d, u, e] = tuple
              const tLabel = startMs
                ? fmtResetClock(
                    new Date(startMs + idx * slotMin * 60_000).toISOString()
                  ) || ''
                : ''
              const countText =
                n + d + u + e > 0
                  ? `满血 ${n} / 降智 ${d} / 未知 ${u} / 异常 ${e}`
                  : IQ_BUCKET_LABEL[st]
              return (
                <span
                  key={idx}
                  className='block h-full rounded-[2px]'
                  style={{ backgroundColor: IQ_BUCKET_BG[st] }}
                  title={`${tLabel} · ${countText}`}
                />
              )
            })}
          </div>
        </div>
      ) : null}

      <div className='space-y-1'>
        <div className='flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground'>
          <span>
            近 {recent.capacity} 次（已有 {fmtNum(recent.total)} 次）
          </span>
          <span className='font-mono tabular-nums'>
            满血 {fmtNum(recent.normal)} / 降智{' '}
            <b
              className={cn(
                recent.degraded > 0 && 'text-[color:var(--status-bad)]'
              )}
            >
              {fmtNum(recent.degraded)}
            </b>{' '}
            / 异常 {fmtNum(recent.error)}
          </span>
        </div>
        <div
          className='grid h-3.5 w-full gap-px'
          style={{
            gridTemplateColumns: `repeat(${recent.capacity}, minmax(0, 1fr))`,
          }}
          aria-label={`近 ${recent.capacity} 次测智结果时间线`}
        >
          {recent.slots.map((slot, idx) => (
            <span
              key={slot.item ? `${slot.item.at}-${idx}` : `empty-${idx}`}
              className='block h-full rounded-[2px]'
              style={{ backgroundColor: IQ_BUCKET_BG[slot.state] }}
              title={
                slot.item && slot.fromLatest != null
                  ? formatRecentRunTitle(slot.item, slot.fromLatest)
                  : IQ_BUCKET_LABEL.none
              }
            />
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * 24-hour + recent-48-runs IQ check section embedded inside the expanded
 * `VmRowDetail -> HealthCard` for GPT (Codex) slots.
 */
export function IqTimeline24h({ vm }: { vm: Vm }) {
  const qc = useQueryClient()
  const [previewOpen, setPreviewOpen] = useState(false)
  const codex = isCodexVm(vm)
  const q = useQuery({
    ...vmIqCheckQueryOptions(vm.id),
    enabled: codex,
  })

  const invalidateAll = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: vmIqCheckQueryOptions(vm.id).queryKey }),
      qc.invalidateQueries({ queryKey: vmsListQueryOptions().queryKey }),
      qc.invalidateQueries({ queryKey: vmQueryOptions(vm.id).queryKey }),
      qc.invalidateQueries({ queryKey: gptIqSlotsQueryOptions().queryKey }),
      qc.invalidateQueries({ queryKey: gptIqConfigQueryOptions().queryKey }),
      qc.invalidateQueries({ queryKey: gptIqEventsQueryOptions().queryKey }),
    ])

  const runNow = useMutation({
    mutationFn: () =>
      api(`/api/panel/vms/${encodeURIComponent(vm.id)}/iq-check/run`, {
        method: 'POST',
      }),
    onSuccess: async () => {
      toast.success(`已发起 ${vm.name || vm.id} 测智任务`)
      await invalidateAll()
    },
    onError: (err) => toast.error(iqErrorText(err)),
  })

  const unisolate = useMutation({
    mutationFn: () =>
      api(`/api/panel/vms/${encodeURIComponent(vm.id)}/iq-check/unisolate`, {
        method: 'POST',
      }),
    onSuccess: async () => {
      toast.success(`已解除 ${vm.name || vm.id} 降智隔离并恢复调度`)
      await invalidateAll()
    },
    onError: (err) => toast.error(iqErrorText(err)),
  })

  if (!codex) return null
  const view = q.data
  if (!view && !vm.iq_check) return null

  const summary = view?.summary ?? vm.iq_check
  if (!summary) return null

  const buckets = view?.state.buckets_24h
  const history = view?.state.history
  const tone = iqStatusTone(summary.status, {
    running: summary.running,
    isolated: summary.isolated,
    referenceOnly: summary.reference_only,
  })

  return (
    <div className='mt-3 border-t pt-2.5'>
      <div className='mb-2 flex flex-wrap items-center justify-between gap-2'>
        <div className='flex items-center gap-1.5 text-[11px] font-medium'>
          <span>测智 · 24h / 近 {RECENT_IQ_RUNS} 次</span>
          <StatusMark tone={tone} variant='pill' />
          <span className='font-mono text-[10.5px] font-normal text-muted-foreground'>
            {IQ_BENCHMARK_LABELS[summary.benchmark]} · {summary.model} · 每{' '}
            {summary.interval_min}m
          </span>
        </div>
        <div className='flex items-center gap-1'>
          {summary.has_artifact ? (
            <Button
              type='button'
              size='sm'
              variant='ghost'
              className='h-6 gap-1 px-1.5 text-[11px]'
              onClick={() => setPreviewOpen(true)}
            >
              <Eye className='size-3' />
              预览
            </Button>
          ) : null}
          {summary.isolated ? (
            <Button
              type='button'
              size='sm'
              variant='outline'
              className='h-6 gap-1 px-1.5 text-[11px]'
              disabled={unisolate.isPending}
              onClick={() => unisolate.mutate()}
            >
              <ShieldCheck className='size-3 text-[color:var(--status-ok)]' />
              解除隔离
            </Button>
          ) : null}
          <Button
            type='button'
            size='sm'
            variant='outline'
            className='h-6 gap-1 px-1.5 text-[11px]'
            disabled={summary.running || runNow.isPending}
            onClick={() => runNow.mutate()}
          >
            {summary.running ? (
              <Loader2 className='size-3 animate-spin' />
            ) : (
              <Play className='size-3' />
            )}
            {summary.running ? '测智中' : '立即测智'}
          </Button>
        </div>
      </div>

      {view ? <IqDualTimelines buckets={buckets} history={history} /> : null}

      <div className='mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground'>
        <span>
          {summary.last_checked_at
            ? `上次 ${fmtAgo(summary.last_checked_at) || fmtExpiresAt(summary.last_checked_at)}`
            : '尚未执行'}
          {view?.skip_reason
            ? ` · ${IQ_SKIP_REASON_LABELS[view.skip_reason] || view.skip_reason}`
            : summary.next_run_at && summary.enabled && !summary.isolated
              ? ` · 下次 ${fmtResetClock(summary.next_run_at) ?? ''}`
              : ''}
        </span>
      </div>

      {summary.reason ? (
        <div
          className='mt-1 truncate text-[11px] text-muted-foreground'
          title={summary.reason}
        >
          {summary.reason}
        </div>
      ) : null}

      {summary.has_artifact ? (
        <IqPreviewDialog
          vmId={vm.id}
          vmName={vm.name || vm.id}
          open={previewOpen}
          onOpenChange={setPreviewOpen}
        />
      ) : null}
    </div>
  )
}

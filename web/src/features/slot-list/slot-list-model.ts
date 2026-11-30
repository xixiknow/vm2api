/**
 * fork：槽位列表改版（2026-11-30）。
 *
 * 上游的 `features/vm/vm-list-table.tsx` 原样保留，只给几个共享函数加了 `export`；
 * `features/vm/vm-table.tsx` 的 `VmTable` 导出改指向本模块的 `SlotListTable`。
 * 合并上游后要看一眼 `vm-list-table.tsx` 的改动：新加的徽标 / 列要手动搬到这里。
 *
 * 版式原则：
 * - 一行一个焦点（名称）；等级是唯一的实心徽标。
 * - 只标例外：默认内核、vm 运行时、本机节点、调度「开」、自动优先级都不写。
 * - 颜色只给状态：健康、额度、受限 / 不可调度、排队。
 * - 主读数在第一行，明细灰色小字在第二行；单行模式只留第一行。
 */
import { useEffect, useState } from 'react'
import type { Vm } from '@/types/panel-vm'
import { credentialRegistrationOf } from '@/lib/cred-type'
import { expiresAtToMs, fmtResetClock } from '@/lib/fable-status'
import { fmtAgo, fmtExpiresAt } from '@/lib/format'
import { isCodexVm } from '@/lib/vm-kind'
import { scheduleStateLabel } from '@/lib/vm-status'
import {
  claudeResetCount,
  clearsText,
  kindName,
  liveState,
  shownCredits,
  type CardKind,
} from '@/features/vm/claude-reset-cards'

const IQ_COL_WIDTH = 118
const RESET_COL_WIDTH = 96

/**
 * 动态网格列模板：
 * 账号 | 调度 | 健康·24h | [测智 (仅含 GPT 槽时显示)] | 5H | 7D | Fable | 重置 |
 * 请求中/执行位 | 今日请求 | 7 天窗口花费 | 累计 | 操作。
 * 多出来的宽度只分给账号和健康两列。
 */
export function gridColsFor({ showIq }: { showIq: boolean }): string {
  return [
    'minmax(296px,1.25fr)',
    '184px',
    'minmax(196px,1.15fr)',
    ...(showIq ? [`${IQ_COL_WIDTH}px`] : []),
    '124px',
    '124px',
    '88px',
    `${RESET_COL_WIDTH}px`,
    '124px',
    '84px',
    '150px',
    '76px',
    '58px',
  ].join(' ')
}

/** 各列最小宽度之和；批量模式再加 34px 勾选列。 */
export function gridMinWidthFor({ showIq }: { showIq: boolean }): number {
  return 1600 + (showIq ? IQ_COL_WIDTH : 0)
}

export const GRID_COLS = gridColsFor({ showIq: false })
export const GRID_MIN_WIDTH = gridMinWidthFor({ showIq: false })

export const SELECT_COL_WIDTH = 34

/** 本机记住的列表开关（与上游列表同一套 localStorage 写法）。 */
export function useStoredFlag(key: string, initial: boolean) {
  const [on, setOn] = useState(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw == null ? initial : raw === '1'
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, on ? '1' : '0')
    } catch {
      /* 隐私模式下写不进去，只影响下次默认值 */
    }
  }, [key, on])
  return [on, setOn] as const
}

/** 倒计时只留两级单位：`6d16h` / `2h50m` / `30m` / `<1m`。 */
export function shortCountdown(leftMs: number): string {
  const totalMin = Math.floor(Math.max(0, leftMs) / 60000)
  if (totalMin < 1) return '<1m'
  const d = Math.floor(totalMin / 1440)
  const h = Math.floor((totalMin % 1440) / 60)
  const m = totalMin % 60
  if (d > 0) return `${d}d${h}h`
  if (h > 0) return `${h}h${m}m`
  return `${m}m`
}

export const OVERDUE = '已过重置'

/** 距窗口重置还有多久；没有重置时间返回 null，已过点返回「已过重置」。 */
export function resetEta(reset: unknown, now: number): string | null {
  const t = expiresAtToMs(reset)
  if (!t) return null
  const left = t - now
  if (left <= 0) return OVERDUE
  return shortCountdown(left)
}

/** 运行时只写例外：普通 vm 不写。 */
export function runtimeExtra(vm: Vm): string | null {
  if (vm.gemini) return '宿主机'
  if (vm.runtime_type === 'kvm') return 'kvm'
  return null
}

/** 节点只写集群远端节点；本机（local / 未落节点）不写。 */
export function nodeExtra(vm: Vm): string | null {
  const node = String(vm.node_name || vm.node_id || '').trim()
  return node && node !== 'local' ? node : null
}

export function credentialText(vm: Vm): string {
  const registration = credentialRegistrationOf(vm)
  return registration === 'none' ? '无凭证' : registration
}

/** 内核只标 crag。默认内核不标；Gemini 固定跑 CRAGAnti，也不重复标。 */
export function showCragFlag(vm: Vm): boolean {
  if (vm.gemini) return false
  return (vm.resolved_dataplane ?? vm.dataplane) === 'crag'
}

/**
 * 整行（调度列除外）淡化：调度关、不可调度。
 * Gemini 沿用上游口径，只有环境停用才淡化。
 */
export function rowDimmed(vm: Vm): boolean {
  if (vm.gemini) return vm.gemini.auth_state === 'disabled'
  const label = scheduleStateLabel(vm)
  return label === '关' || label === '不可调度'
}

/** 累计列的口径：有账号总计用总计，否则只是保留日志之和（下界）。 */
export function totalSourceLabel(vm: Vm): string {
  return vm.lifetime_usage
    ? '账号总计'
    : '保留日志合计（下界，日志被裁剪的部分不在内）'
}

const DAY_MS = 24 * 3600_000
const SOON_EXPIRY_MS = 7 * DAY_MS

const CLAUDE_CARD_SHORT: Record<CardKind, string> = {
  full: '全量',
  weekly: '周卡',
  session: '5h',
  fable: 'Fable',
}

const AUTO_RESET_MODE_LABEL = {
  inherit: '跟随全局',
  enabled: '本槽强制开启',
  disabled: '本槽强制关闭',
} as const

export type SlotResetSummary = {
  kind: 'codex' | 'claude' | 'na'
  /** 可用重置次数；未查 / 不可用 / 不适用为 null。 */
  count: number | null
  /** 排序值：有明确次数时按次数排序，无数据或不可用排在最后。 */
  sortValue: number | null
  /** count 为 null 时的兜底文案（如「未查」「不可用」「—」）。 */
  emptyLabel: string
  /** 最早到期时间 ms。 */
  earliestExpiresMs: number | null
  /** 到期提醒：24h 内 urgent，7 天内 soon。 */
  expiryTone: 'urgent' | 'soon' | null
  /** Claude 所有可用卡均处于冷却中。 */
  coolingDown: boolean
  cooldownUntilMs: number | null
  /** Claude 卡型摘要（如 `全量×1` 或 `冷却 2h10m`）。 */
  cardSummary: string | null
  /** GPT 自动重置状态摘要。 */
  autoReset: NonNullable<Vm['auto_reset']> | null
  /** 悬停明细。 */
  title: string
}

function expiryToneOf(
  earliestMs: number | null,
  now: number
): 'urgent' | 'soon' | null {
  if (!earliestMs) return null
  const left = earliestMs - now
  if (left <= 0) return null
  if (left <= DAY_MS) return 'urgent'
  if (left <= SOON_EXPIRY_MS) return 'soon'
  return null
}

function summarizeClaudeCards(
  cards: ReturnType<typeof shownCredits>
): string | null {
  if (!cards.length) return null
  const byKind = new Map<CardKind, number>()
  for (const card of cards) {
    const k: CardKind = card.kind || 'full'
    const n = Math.max(1, Number(card.resets_left) || 1)
    byKind.set(k, (byKind.get(k) ?? 0) + n)
  }
  const parts: string[] = []
  for (const [kind, qty] of byKind) {
    parts.push(`${CLAUDE_CARD_SHORT[kind] || kind}×${qty}`)
  }
  return parts.join('·')
}

/**
 * 统一汇总槽位可用重置次数与自动重置状态（GPT 重置券 + 自动重置 / Claude 重置卡 / Gemini 不适用）。
 */
export function slotResetSummary(vm: Vm, now: number): SlotResetSummary {
  if (vm.gemini) {
    return {
      kind: 'na',
      count: null,
      sortValue: null,
      emptyLabel: '—',
      earliestExpiresMs: null,
      expiryTone: null,
      coolingDown: false,
      cooldownUntilMs: null,
      cardSummary: null,
      autoReset: null,
      title: 'Gemini 槽位不支持额度重置',
    }
  }

  if (isCodexVm(vm)) {
    const autoReset = vm.auto_reset ?? null
    const snap = vm.reset_credits
    let count: number | null = null
    let earliestExpiresMs: number | null = null

    if (snap) {
      const credits = Array.isArray(snap.credits) ? snap.credits : []
      if (credits.length > 0) {
        let valid = 0
        for (const c of credits) {
          const exp = expiresAtToMs(c?.expires_at)
          if (exp > 0 && exp <= now) continue
          valid += 1
          if (exp > now && (earliestExpiresMs == null || exp < earliestExpiresMs)) {
            earliestExpiresMs = exp
          }
        }
        count = valid
      } else {
        count = Math.max(0, Number(snap.available_count) || 0)
      }
    }

    const expiryTone = count ? expiryToneOf(earliestExpiresMs, now) : null
    const lines: string[] = []
    if (count == null) {
      lines.push(
        vm.has_token
          ? 'GPT 重置券：尚未查询'
          : 'GPT 重置券：无凭证'
      )
    } else {
      let head = `GPT 可用重置券：${count} 次`
      if (earliestExpiresMs) {
        head += `（最早到期 ${fmtResetClock(new Date(earliestExpiresMs).toISOString()) || fmtExpiresAt(earliestExpiresMs)}）`
      }
      lines.push(head)
      if (snap?.fetched_at) {
        lines.push(`最近查询：${fmtAgo(snap.fetched_at, now) || fmtExpiresAt(snap.fetched_at)}`)
      }
    }
    if (autoReset) {
      const stateText = autoReset.auto_paused
        ? `已自动暂停${autoReset.paused_reason ? `（${autoReset.paused_reason}）` : ''}`
        : autoReset.enabled
          ? '已开启'
          : '已关闭'
      const modeText = AUTO_RESET_MODE_LABEL[autoReset.mode] || autoReset.mode
      lines.push(
        `自动重置：${stateText} · ${modeText} · 今日 ${autoReset.daily_count}/${autoReset.max_per_day} 次`
      )
      if (autoReset.should_rescue) {
        lines.push('当前窗口满足自动抢救条件')
      }
      if (autoReset.last_reset_at) {
        lines.push(
          `上次自动重置：${fmtAgo(autoReset.last_reset_at, now) || fmtExpiresAt(autoReset.last_reset_at)}`
        )
      }
    }

    return {
      kind: 'codex',
      count,
      sortValue: count,
      emptyLabel: vm.has_token ? '未查' : '—',
      earliestExpiresMs,
      expiryTone,
      coolingDown: false,
      cooldownUntilMs: null,
      cardSummary: null,
      autoReset,
      title: lines.join('\n'),
    }
  }

  // Claude 槽位
  const snap = vm.claude_reset_credits
  if (!vm.can_claude_reset && !snap) {
    return {
      kind: 'na',
      count: null,
      sortValue: null,
      emptyLabel: '—',
      earliestExpiresMs: null,
      expiryTone: null,
      coolingDown: false,
      cooldownUntilMs: null,
      cardSummary: null,
      autoReset: null,
      title: '当前凭证不支持 Claude 限额重置',
    }
  }
  if (!snap) {
    return {
      kind: 'claude',
      count: null,
      sortValue: null,
      emptyLabel: '未查',
      earliestExpiresMs: null,
      expiryTone: null,
      coolingDown: false,
      cooldownUntilMs: null,
      cardSummary: null,
      autoReset: null,
      title: 'Claude 重置卡：尚未查询',
    }
  }
  if (snap.eligible === false) {
    return {
      kind: 'claude',
      count: null,
      sortValue: null,
      emptyLabel: '不可用',
      earliestExpiresMs: null,
      expiryTone: null,
      coolingDown: false,
      cooldownUntilMs: null,
      cardSummary: null,
      autoReset: null,
      title: '当前账号暂无 Claude 限额重置资格',
    }
  }

  const count = claudeResetCount(snap)
  const cards = shownCredits(snap)
  const coolingDown =
    count > 0 &&
    cards.length > 0 &&
    cards.every((c) => liveState(c, snap, now) === 'cooldown')
  const cooldownUntilMs = coolingDown
    ? expiresAtToMs(snap.cooldown_until) || null
    : null

  let earliestExpiresMs: number | null = null
  for (const c of cards) {
    const exp = expiresAtToMs(c.expires_at)
    if (exp > now && (earliestExpiresMs == null || exp < earliestExpiresMs)) {
      earliestExpiresMs = exp
    }
  }
  const expiryTone = count ? expiryToneOf(earliestExpiresMs, now) : null
  const cardSummary = coolingDown
    ? cooldownUntilMs && cooldownUntilMs > now
      ? `冷却 ${shortCountdown(cooldownUntilMs - now)}`
      : '冷却中'
    : summarizeClaudeCards(cards)

  const lines = [`Claude 可用重置卡：${count} 次`]
  for (const c of cards) {
    const st = liveState(c, snap, now) === 'cooldown' ? '冷却中' : '可用'
    const clears = clearsText(c)
    const exp = c.expires_at ? fmtResetClock(c.expires_at) : null
    lines.push(
      `· ${kindName(c.kind)} ×${c.resets_left ?? 1}（${st}${clears ? ` · ${clears}` : ''}${exp ? ` · 到期 ${exp}` : ''}）`
    )
  }
  if (coolingDown && cooldownUntilMs && cooldownUntilMs > now) {
    lines.push(`冷却解除：${fmtResetClock(snap.cooldown_until) || fmtExpiresAt(cooldownUntilMs)}`)
  }
  if (snap.fetched_at) {
    lines.push(`最近查询：${fmtAgo(snap.fetched_at, now) || fmtExpiresAt(snap.fetched_at)}`)
  }

  return {
    kind: 'claude',
    count,
    sortValue: count,
    emptyLabel: '0',
    earliestExpiresMs,
    expiryTone,
    coolingDown,
    cooldownUntilMs,
    cardSummary,
    autoReset: null,
    title: lines.join('\n'),
  }
}

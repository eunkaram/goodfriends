/**
 * 글 1편의 최악 실행 시간 제한: 전체 데드라인 + LLM 호출 수 상한.
 * LLM(chat·vision) 호출을 감싸서 상한·데드라인을 넘으면 던지고, 남은 시간으로 호출 타임아웃을 줄인다.
 * 단계 코드가 LLM 오류를 삼키더라도(facts는 청크 단위로 건너뜀) budget.aborted가 남으므로 호출부가 확인할 수 있다.
 */
import type { ChatMessage, ChatOptions } from '../llm/llm-client.js';
import type { VisionFn } from './images.js';
import type { WriterLlm } from './write-types.js';

export type AbortReason = 'deadline' | 'llm-limit';

export class RunAborted extends Error {
  constructor(public readonly reason: AbortReason) {
    super(`writer run aborted: ${reason}`);
    this.name = 'RunAborted';
  }
}

const DEFAULT_CALL_TIMEOUT_MS = 30_000;

/**
 * 선택 단계(건너뛰어도 원 문장이 남는 다듬기)가 시간 부족으로 건너뛰어졌음을 알리는 신호.
 * 필수 검증(claim 검사·평가·최종 리뷰어·content-gate)은 이 오류를 받지 않는다 — 시간이 모자라면 RunAborted('deadline').
 */
export class OptionalSkipped extends Error {
  constructor(public readonly reason: string) {
    super(`optional stage skipped: ${reason}`);
    this.name = 'OptionalSkipped';
  }
}

/**
 * 단계 내부 catch가 일반 오류로 삼키면 안 되는 실행 제어 오류인지(RunAborted·OptionalSkipped).
 * LLM 호출 실패를 "원본 유지"로 흡수하는 catch는 모두 이 판정으로 먼저 다시 던진다(재발 방지: budget.test 가드).
 */
export function isRunControl(err: unknown): boolean {
  const name = (err as any)?.name;
  return err instanceof RunAborted || err instanceof OptionalSkipped || name === 'RunAborted' || name === 'OptionalSkipped';
}

/** 시간 부족으로 선택 단계를 건너뛴 기록 문구(표준). kept: 무엇이 유지되는지 */
export function timeSkipReason(reason: string, kept = '원래 결과 유지'): string {
  return `시간 부족으로 선택 단계 건너뜀(${kept}): ${reason}`;
}

/** 단계별 기록: 경과 시간·LLM 호출 수(하위 단계 포함). stage는 "상위 > 하위" 경로. */
export interface StageRecord {
  stage: string;
  /** 중첩 깊이(최상위 0). 합계를 낼 때는 depth 0만, 또는 ownCalls를 쓴다 */
  depth: number;
  ms: number;
  /** 하위 단계 포함 호출 수 */
  calls: number;
  /** 하위 단계를 뺀 자기 호출 수(모든 단계의 ownCalls 합 = 총 호출 수) */
  ownCalls: number;
  /** 선택 단계를 시간 부족으로 건너뛴 사유 */
  skipped?: string;
}

export interface StageOpts {
  /** 건너뛰어도 원 문장이 남는 선택 단계. 남은 시간이 예약분(reserveMs)에 못 미치면 건너뛴다. */
  optional?: boolean;
  /** 선택 단계가 건너뛰어졌을 때(시작 전·진행 중 어느 쪽이든) 한 번 호출 */
  onSkip?: (reason: string) => void;
}

/** 단계 실행기: 시간·호출 수를 기록하고, optional이면 시간 부족 시 OptionalSkipped를 던진다. */
export type StageRunner = <T>(name: string, fn: () => Promise<T>, opts?: StageOpts) => Promise<T>;

export interface BudgetLimits {
  deadlineMs: number;
  maxLlmCalls: number;
  /** 선택 단계가 남겨 둬야 하는 필수 마무리 시간(ms). 0이면 선택 단계 건너뛰기 없음. */
  reserveMs?: number;
  /** 호출 1회에 줄 수 있는 최소 타임아웃(ms). 남은 시간이 이보다 짧으면 호출을 보내지 않는다. 0이면 검사 없음. */
  minCallMs?: number;
}

export class RunBudget {
  aborted: AbortReason | null = null;
  llmCalls = 0;
  /** 끝난 단계 기록(끝난 순서) */
  stages: StageRecord[] = [];
  private readonly startedAt: number;
  private readonly stack: string[] = [];
  private readonly frames: { child: number }[] = [];
  /** 현재 선택 단계 범위의 건너뛰기 사유(범위 안 호출이 시간 부족으로 거절됐을 때) */
  private optionalScope: { name: string; skip?: string } | null = null;

  constructor(
    private readonly limits: BudgetLimits,
    private readonly now: () => number = Date.now
  ) {
    this.startedAt = now();
  }

  private get reserveMs(): number {
    return this.limits.reserveMs ?? 0;
  }

  private get minCallMs(): number {
    return this.limits.minCallMs ?? 0;
  }

  /** 선택 단계가 쓸 수 있는 시간(남은 시간 − 예약분). 음수면 쓸 수 없다. */
  optionalMs(): number {
    return this.remainingMs() - this.reserveMs;
  }

  /** 선택 단계를 지금 시작해도 되는지. 못 하면 사유, 되면 null. */
  optionalShortfall(): string | null {
    if (this.reserveMs <= 0 && this.minCallMs <= 0) return null;
    const left = this.optionalMs();
    if (left >= Math.max(1, this.minCallMs)) return null;
    return `남은 시간 ${Math.max(0, Math.round(this.remainingMs() / 1000))}초가 필수 마무리 예약분 ${Math.round(this.reserveMs / 1000)}초(+호출 최소 ${Math.round(this.minCallMs / 1000)}초)에 못 미침`;
  }

  /** 단계를 실행하며 경과 시간·호출 수를 기록한다. optional이면 시간 부족 시 시작 전에 OptionalSkipped를 던진다. */
  async run<T>(name: string, fn: () => Promise<T>, opts: StageOpts = {}): Promise<T> {
    const path = [...this.stack, name].join(' > ');
    const t0 = this.elapsedMs();
    const c0 = this.llmCalls;
    const prevScope = this.optionalScope;
    let scope: { name: string; skip?: string } | null = null;
    const depth = this.stack.length;
    const parent = this.frames.at(-1);
    const frame = { child: 0 };
    const record = (skipped?: string) => {
      const calls = this.llmCalls - c0;
      if (parent) parent.child += calls;
      // 선택 단계 안에 중첩된 단계가 거절된 경우는 그 단계가 아니라 상위 선택 단계가 건너뛰어진 것이다(필수 생략으로 읽히지 않게 표시)
      const why = skipped && prevScope ? `상위 선택 단계 '${prevScope.name}' 건너뜀: ${skipped}` : skipped;
      this.stages.push({ stage: path, depth, ms: Math.max(0, this.elapsedMs() - t0), calls, ownCalls: calls - frame.child, ...(why ? { skipped: why } : {}) });
    };
    if (opts.optional) {
      const why = this.optionalShortfall();
      if (why) {
        record(why);
        opts.onSkip?.(why);
        throw new OptionalSkipped(why);
      }
      // 이미 선택 단계 안이면 바깥 범위를 그대로 쓴다(하위 단계가 따로 건너뛰어지지 않게)
      if (!prevScope) scope = this.optionalScope = { name: path };
    }
    this.stack.push(name);
    this.frames.push(frame);
    try {
      const out = await fn();
      if (scope?.skip) { record(scope.skip); opts.onSkip?.(scope.skip); } else record();
      return out;
    } catch (err) {
      if (err instanceof OptionalSkipped) { record(err.reason); if (scope) opts.onSkip?.(err.reason); } else record();
      throw err;
    } finally {
      this.frames.pop();
      this.stack.pop();
      if (scope) this.optionalScope = prevScope;
    }
  }

  stageRunner(): StageRunner {
    return (name, fn, opts) => this.run(name, fn, opts);
  }

  elapsedMs(): number {
    return this.now() - this.startedAt;
  }

  /** 남은 LLM 호출 수(선택 단계가 예산을 남겨 두고 건너뛰는 데 쓴다) */
  callsLeft(): number {
    return Math.max(0, this.limits.maxLlmCalls - this.llmCalls);
  }

  remainingMs(): number {
    return this.limits.deadlineMs - this.elapsedMs();
  }

  /** 데드라인을 넘었으면 aborted를 세운다. 이미 aborted면 그 사유를 유지. */
  check(): AbortReason | null {
    if (!this.aborted && this.remainingMs() <= 0) this.aborted = 'deadline';
    return this.aborted;
  }

  abort(reason: AbortReason): void {
    this.aborted ??= reason;
  }

  /** 호출 1회분을 소비한다. 한도·데드라인을 넘었으면 RunAborted. 허용되면 이 호출에 줄 수 있는 최대 타임아웃(ms)을 돌려준다. */
  private spend(requestedTimeoutMs: number | undefined): number {
    if (this.check()) throw new RunAborted(this.aborted!);
    if (this.llmCalls >= this.limits.maxLlmCalls) {
      this.abort('llm-limit');
      throw new RunAborted('llm-limit');
    }
    const requested = requestedTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS;
    if (this.optionalScope) {
      // 선택 단계: 필수 마무리 예약분은 건드리지 않는다. 예약분을 뺀 시간이 호출 최소치보다 짧으면 보내지 않고 단계를 건너뛴다.
      if (this.reserveMs > 0 || this.minCallMs > 0) {
        const room = this.optionalMs();
        if (room < Math.max(1, this.minCallMs)) {
          const why = this.optionalShortfall() ?? '시간 부족';
          this.optionalScope.skip ??= why;
          throw new OptionalSkipped(why);
        }
        this.llmCalls++;
        return Math.max(1, Math.min(requested, room));
      }
    } else if (this.minCallMs > 0 && this.remainingMs() < this.minCallMs) {
      // 필수 단계: 호출 타임아웃이 수 초로 깎여 어차피 실패할 호출은 보내지 않고 즉시 deadline
      this.abort('deadline');
      throw new RunAborted('deadline');
    }
    this.llmCalls++;
    return Math.max(1, Math.min(requested, this.remainingMs()));
  }

  wrapLlm(llm: WriterLlm): WriterLlm {
    return {
      chat: (messages: ChatMessage[], jsonMode?: boolean, options: ChatOptions = {}) => {
        const timeoutMs = this.spend(options.timeoutMs);
        return llm.chat(messages, jsonMode, { ...options, timeoutMs });
      },
    };
  }

  wrapVision(vision: VisionFn): VisionFn {
    return (req) => {
      const timeoutMs = this.spend(req.timeoutMs);
      return vision({ ...req, timeoutMs });
    };
  }

  /** 데드라인에 reject되는 Promise(+정리 함수). 파이프라인과 race시켜 멈춘 호출에 매이지 않게 한다. */
  deadlineGuard(): { promise: Promise<never>; clear: () => void } {
    let timer: NodeJS.Timeout | undefined;
    const promise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        this.abort('deadline');
        reject(new RunAborted('deadline'));
      }, Math.max(0, this.remainingMs()));
    });
    promise.catch(() => {});
    return { promise, clear: () => clearTimeout(timer) };
  }
}

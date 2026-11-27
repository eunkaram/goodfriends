/** ai-social-stage-budget: 단계별 시간·호출 기록, 선택 단계 건너뛰기(필수 마무리 예약분), 호출 타임아웃이 수 초로 깎이면 호출 생략 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../db/database.js';
import { isRunControl, OptionalSkipped, RunAborted, RunBudget, timeSkipReason, type StageRunner } from './budget.js';
import { fixRepeatedTitleFrame } from './title-frame.js';
import { RobotsChecker } from './robots.js';
import { runWriterPipeline, type WriterRunDeps, type WriterSteps } from './run.js';
import { HttpClient } from './sources/http.js';
import type { WriteResult } from './index.js';
import type { Candidate } from './types.js';
import { skipOnTruncation, verifyDraft } from './verify.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';
import { buildCardRefs, renderBody, type Draft } from './write-types.js';

const MIN = 60_000;
const SEC = 1000;

/** 가짜 시계: 테스트가 직접 흘린다 */
function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => { t += ms; } };
}

describe('RunBudget.run: 단계 기록', () => {
  it('단계별 경과 시간·호출 수를 하위 단계 경로와 함께 기록한다', async () => {
    const c = clock();
    const b = new RunBudget({ deadlineMs: 40 * MIN, maxLlmCalls: 50 }, c.now);
    const llm = b.wrapLlm({ chat: async () => { c.advance(10 * SEC); return 'ok'; } });
    await b.run('검증', async () => {
      await b.run('평가', async () => { await llm.chat([]); await llm.chat([]); });
      await b.run('편집자', async () => { await llm.chat([]); });
    });
    expect(b.stages).toEqual([
      { stage: '검증 > 평가', depth: 1, ms: 20 * SEC, calls: 2, ownCalls: 2 },
      { stage: '검증 > 편집자', depth: 1, ms: 10 * SEC, calls: 1, ownCalls: 1 },
      { stage: '검증', depth: 0, ms: 30 * SEC, calls: 3, ownCalls: 0 },
    ]);
  });

  it('선택 단계: 남은 시간이 예약분(+호출 최소치)보다 적으면 시작하지 않고 OptionalSkipped + 기록', async () => {
    const c = clock();
    const b = new RunBudget({ deadlineMs: 40 * MIN, maxLlmCalls: 50, reserveMs: 6 * MIN, minCallMs: 30 * SEC }, c.now);
    c.advance(34 * MIN + 10 * SEC); // 남은 5분 50초 < 예약 6분
    let ran = false;
    const skips: string[] = [];
    await expect(b.run('편집자', async () => { ran = true; }, { optional: true, onSkip: (r) => skips.push(r) })).rejects.toBeInstanceOf(OptionalSkipped);
    expect(ran).toBe(false);
    expect(skips).toHaveLength(1);
    expect(b.stages[0]).toMatchObject({ stage: '편집자', calls: 0, skipped: expect.stringContaining('예약분') });
    // 같은 상황에서 필수 단계는 그대로 실행된다(필수 검증은 생략하지 않는다)
    await b.run('평가', async () => { ran = true; });
    expect(ran).toBe(true);
  });

  it('선택 단계 진행 중 호출: 예약분을 뺀 시간으로 타임아웃을 깎고, 최소치보다 짧으면 보내지 않고 단계를 건너뛴다', async () => {
    const c = clock();
    const b = new RunBudget({ deadlineMs: 40 * MIN, maxLlmCalls: 50, reserveMs: 6 * MIN, minCallMs: 30 * SEC }, c.now);
    const seen: (number | undefined)[] = [];
    const llm = b.wrapLlm({ chat: async (_m, _j, o) => { seen.push(o?.timeoutMs); return 'ok'; } });
    c.advance(30 * MIN); // 남은 10분, 선택 여유 4분
    const skips: string[] = [];
    await b.run('절 편집', async () => { await llm.chat([], false, { timeoutMs: 10 * MIN }); }, { optional: true });
    expect(seen).toEqual([4 * MIN]); // 요청 10분이지만 예약분 6분은 건드리지 않는다
    c.advance(3 * MIN + 45 * SEC); // 선택 여유 15초 < 최소 30초
    await expect(b.run('편집자', async () => { await llm.chat([]); }, { optional: true })).rejects.toBeInstanceOf(OptionalSkipped);
    expect(seen).toHaveLength(1); // 호출을 보내지 않았다
    // 시작은 통과했지만 진행 중 여유가 바닥난 경우: 호출이 거절되고 단계 기록에 skipped가 남는다
    const c2 = clock();
    const b2 = new RunBudget({ deadlineMs: 40 * MIN, maxLlmCalls: 50, reserveMs: 6 * MIN, minCallMs: 30 * SEC }, c2.now);
    const llm2 = b2.wrapLlm({ chat: async () => { c2.advance(3 * MIN + 50 * SEC); return 'ok'; } });
    c2.advance(30 * MIN);
    await expect(b2.run('편집자', async () => { await llm2.chat([]); await llm2.chat([]); }, { optional: true, onSkip: (r) => skips.push(r) })).rejects.toBeInstanceOf(OptionalSkipped);
    expect(b2.llmCalls).toBe(1);
    expect(skips).toHaveLength(1);
    expect(b2.stages.at(-1)).toMatchObject({ stage: '편집자', calls: 1, skipped: expect.any(String) });
    expect(b2.aborted).toBeNull(); // 선택 단계 건너뛰기는 deadline abort가 아니다
  });

  it('선택 단계 안에 중첩된 필수 단계가 거절돼도 기록은 상위 선택 단계 건너뜀으로 표시된다(필수 생략처럼 읽히지 않게)', async () => {
    const c = clock();
    const b = new RunBudget({ deadlineMs: 40 * MIN, maxLlmCalls: 50, reserveMs: 6 * MIN, minCallMs: 30 * SEC }, c.now);
    const llm = b.wrapLlm({ chat: async () => { c.advance(3 * MIN + 50 * SEC); return 'ok'; } });
    c.advance(30 * MIN);
    await expect(b.run('맥락 조각 정리', async () => {
      await llm.chat([]);
      await b.run('문맥 이음', async () => { await llm.chat([]); });
    }, { optional: true })).rejects.toBeInstanceOf(OptionalSkipped);
    const inner = b.stages.find((s) => s.stage === '맥락 조각 정리 > 문맥 이음')!;
    expect(inner.skipped).toContain("상위 선택 단계 '맥락 조각 정리' 건너뜀");
    expect(b.stages.find((s) => s.stage === '맥락 조각 정리')!.skipped).toBeTruthy();
  });

  it('필수 단계: 호출 타임아웃이 최소치보다 짧게 깎이면 호출을 보내지 않고 즉시 deadline', async () => {
    const c = clock();
    const b = new RunBudget({ deadlineMs: 40 * MIN, maxLlmCalls: 50, reserveMs: 6 * MIN, minCallMs: 30 * SEC }, c.now);
    let sent = 0;
    const llm = b.wrapLlm({ chat: async () => { sent++; return 'ok'; } });
    c.advance(40 * MIN - 5 * SEC); // 남은 5초(실측: timed out after 4803ms)
    await expect(b.run('최종 리뷰', async () => { await llm.chat([]); })).rejects.toBeInstanceOf(RunAborted);
    expect(sent).toBe(0);
    expect(b.aborted).toBe('deadline');
  });

  it('예약분·최소치가 0이면 기존 동작(선택 단계 건너뛰기 없음, 타임아웃만 남은 시간으로 깎임)', async () => {
    const c = clock();
    const b = new RunBudget({ deadlineMs: 40 * MIN, maxLlmCalls: 50 }, c.now);
    const seen: (number | undefined)[] = [];
    const llm = b.wrapLlm({ chat: async (_m, _j, o) => { seen.push(o?.timeoutMs); return 'ok'; } });
    c.advance(40 * MIN - 5 * SEC);
    await b.run('x', async () => { await llm.chat([], false, { timeoutMs: 10 * MIN }); }, { optional: true });
    expect(seen).toEqual([5 * SEC]);
  });
});

describe('verifyDraft + RunBudget: 시간 부족 시 선택 단계 생략 후 passed', () => {
  const draft = (): Draft => ({
    title: 'Ollama 새 버전',
    sections: [{ factIds: ['F1', 'F2', 'F3'], paragraphs: [[{ text: '릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.', cardIds: ['F1', 'F3'] }]] }],
  });
  /** 기본 응답기: claim 검사 호출 때 clock을 claimMs만큼 흘려 "검증 후반" 상황을 만든다 */
  function setup(c: ReturnType<typeof clock>, claimMs: number) {
    const b = new RunBudget({ deadlineMs: 40 * MIN, maxLlmCalls: 100, reserveMs: 6 * MIN, minCallMs: 30 * SEC }, c.now);
    const inner = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) { c.advance(claimMs); return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) }); }
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \([^)]*\) \[근거: [^\]]*\] (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[2], verdict: 'supported', cardIds: [], note: 'n' })) });
      }
      if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      return undefined;
    });
    return { b, inner, llm: b.wrapLlm(inner) };
  }
  const editorCalls = (l: ReturnType<typeof mockLlm>) => l.calls.filter((x) => sys(x.messages).includes('마지막으로 읽는 편집자')).length;

  it('시간 충분: 선택 단계(편집자)가 돌고 기록이 채워진다(건너뜀 없음)', async () => {
    const c = clock();
    const { b, inner, llm } = setup(c, 1 * MIN);
    const r = await verifyDraft(makeBundle(), draft(), persona, { llm, stage: b.stageRunner() });
    expect(r.status).toBe('passed');
    expect(editorCalls(inner)).toBe(1);
    expect(r.review.skippedStages).toBeUndefined();
    const claim = b.stages.find((s) => s.stage === 'claim 검사')!;
    expect(claim).toMatchObject({ calls: 1, ms: 1 * MIN });
    expect(b.stages.find((s) => s.stage === '평가')!.calls).toBeGreaterThanOrEqual(1);
    expect(b.stages.find((s) => s.stage === '편집자 패스')!.calls).toBe(1);
  });

  it('남은 시간 < 예약분: 선택 단계를 호출 없이 건너뛰고 review.skippedStages에 기록, 필수 검증(claim·평가)은 그대로 돌아 passed', async () => {
    const c = clock();
    const { b, inner, llm } = setup(c, 35 * MIN); // claim 뒤 남은 5분 < 예약 6분
    const r = await verifyDraft(makeBundle(), draft(), persona, { llm, stage: b.stageRunner() });
    expect(r.status).toBe('passed');
    expect(editorCalls(inner)).toBe(0);
    expect(inner.calls.some((x) => sys(x.messages).includes('팩트체크 리뷰어'))).toBe(true); // 최종 리뷰어 판정은 생략되지 않았다
    const skipped = (r.review.skippedStages ?? []).map((s) => s.stage);
    expect(skipped).toEqual(expect.arrayContaining(['voice 중복 정리', '절 단위 편집', '절 안 재진술 정리', '편집자 패스']));
    expect((r.review.skippedStages ?? []).every((s) => s.reason.includes('시간 부족'))).toBe(true);
    expect(b.aborted).toBeNull();
    expect(r.draft.sections[0].paragraphs[0].map((s) => s.text)).toEqual(['릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.']); // 원 문장 유지
  });

  it('경계: 선택 여유가 호출 최소치(30초) 이상이면 돈다, 미만이면 건너뛴다', async () => {
    const c1 = clock();
    const a = setup(c1, 34 * MIN + 30 * SEC); // 남은 5분 30초 → 선택 여유 -30초 → 건너뜀
    const ra = await verifyDraft(makeBundle(), draft(), persona, { llm: a.llm, stage: a.b.stageRunner() });
    expect(editorCalls(a.inner)).toBe(0);
    expect(ra.status).toBe('passed');
    const c2 = clock();
    const bb = setup(c2, 33 * MIN); // 남은 7분 → 선택 여유 1분 ≥ 30초 → 돈다
    const rb = await verifyDraft(makeBundle(), draft(), persona, { llm: bb.llm, stage: bb.b.stageRunner() });
    expect(editorCalls(bb.inner)).toBe(1);
    expect(rb.review.skippedStages).toBeUndefined();
  });

  it('절 단위 편집 도중 시간이 바닥나 호출이 거절되면(내부 catch가 삼키지 않음) skippedStages에 시간 부족 사유가 남고 원 문장·passed 유지', async () => {
    const c = clock();
    const b = new RunBudget({ deadlineMs: 40 * MIN, maxLlmCalls: 100, reserveMs: 6 * MIN, minCallMs: 30 * SEC }, c.now);
    const s1 = { text: '릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.', cardIds: ['F1'] };
    const s2 = { text: 'GPT-OSS 모델 지원이 추가된 것도 눈에 띈다.', cardIds: ['F2'] };
    const s3 = { text: '논문은 MMLU에서 12% 향상을 보고한다.', cardIds: ['F3'] };
    const s4 = { text: '다만 새 방법의 효과는 논문 수치로만 확인했다.', cardIds: ['F3'] };
    const d: Draft = { title: 'Ollama 새 버전', sections: [
      { factIds: ['F1', 'F2'], paragraphs: [[s1, s2]] },
      { factIds: ['F3'], paragraphs: [[s3, s4]] },
    ] };
    const inner = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) { c.advance(33 * MIN + 20 * SEC); return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) }); }
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \([^)]*\) \[근거: [^\]]*\] (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[2], verdict: 'supported', cardIds: [], note: 'n' })) });
      }
      if (sys(m).includes('절 단위 편집')) { c.advance(20 * SEC); return JSON.stringify({ paragraphs: [[s1.text, s2.text]] }); } // 여유 40초 → 20초로 줄어 다음 절 호출은 거절
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      return undefined;
    });
    const r = await verifyDraft(makeBundle(), d, persona, { llm: b.wrapLlm(inner), stage: b.stageRunner() });
    expect(r.status).toBe('passed');
    const rec = (r.review.skippedStages ?? []).find((s) => s.stage === '절 단위 편집');
    expect(rec?.reason).toContain('시간 부족');
    expect(r.draft.sections.flatMap((s) => s.paragraphs.flat().map((x) => x.text))).toEqual(expect.arrayContaining([s1.text, s2.text, s3.text, s4.text]));
    expect(b.aborted).toBeNull();
  });

  it('필수 단계(평가)에 시간이 없으면(남은 시간 < 호출 최소치) 호출을 보내지 않고 RunAborted(deadline)', async () => {
    const c = clock();
    const { b, inner, llm } = setup(c, 40 * MIN - 4 * SEC); // claim 뒤 남은 4초
    await expect(verifyDraft(makeBundle(), draft(), persona, { llm, stage: b.stageRunner() })).rejects.toBeInstanceOf(RunAborted);
    expect(b.aborted).toBe('deadline');
    expect(inner.calls.some((x) => sys(x.messages).includes('팩트체크 리뷰어'))).toBe(false); // 4초 타임아웃 호출을 보내지 않았다
  });

  it('호출 수 기준 예약분 근거: 이 픽스처의 단계별 호출 수 합 = 총 호출 수', async () => {
    const c = clock();
    const { b, llm } = setup(c, 1 * MIN);
    await verifyDraft(makeBundle(), draft(), persona, { llm, stage: b.stageRunner() });
    // verifyDraft 단독 호출에서는 단계가 최상위(depth 0)라 calls 합 = 총 호출 수. 중첩이 있는 실제 파이프라인은 ownCalls로 합산한다(아래 runWriterPipeline 테스트)
    expect(b.stages.every((s) => s.depth === 0)).toBe(true);
    expect(b.stages.reduce((n, s) => n + s.calls, 0)).toBe(b.llmCalls);
  });
});

describe('runWriterPipeline: 선택 단계(제목 틀·이미지) 건너뛰기와 기록', () => {
  const TOPIC: Candidate = { title: 'Ollama 0.12.3', url: 'https://a.example/post', sourceId: 'github:ollama/ollama', publishedAt: null };
  let dir: string;
  let db: DatabaseSync;
  let deps: WriterRunDeps;
  let t: number;
  const passed = (extra: Partial<WriteResult> = {}): WriteResult => {
    const bundle = makeBundle();
    const d: Draft = { title: 'Ollama 새 버전 정리', sections: [{ factIds: ['F1'], paragraphs: [[{ text: 'Ollama v0.12.3이 나왔다.', cardIds: ['F1'] }]] }] };
    const { body, usedUrls } = renderBody(d, buildCardRefs(bundle));
    return { status: 'passed', title: d.title, body, usedSources: usedUrls.map((url) => ({ url, title: 'x' })), review: { invalidCards: [], sentences: [], fixes: [], rounds: 1 }, reasons: [], outline: null, draft: d, ...extra };
  };
  const steps = (over: Partial<WriterSteps> = {}): Partial<WriterSteps> => ({
    pickTopic: async () => ({ category: 'qna', topic: TOPIC, related: [], rest: [] }),
    buildResearchBundle: async () => ({ bundle: makeBundle() }),
    writePost: async () => passed(),
    attachImages: async (r) => ({ ...r, images: [], imageRejections: [] }),
    reviewTitle: async () => [],
    ...over,
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    t = new Date('2026-11-26T00:00:00Z').getTime();
    vi.setSystemTime(t);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'writer-stage-'));
    db = openDatabase(dir);
    const http = new HttpClient({ fetchImpl: async () => new Response('', { headers: { 'content-type': 'text/html' } }), hostMinGapMs: {} });
    deps = { db, llm: mockLlm(() => '{}'), http, robots: new RobotsChecker(http), steps: steps(), limits: { deadlineMs: 40 * MIN, reserveMs: 6 * MIN, minCallMs: 30 * SEC } };
  });
  afterEach(() => {
    vi.useRealTimers();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const spend = (ms: number) => { t += ms; vi.setSystemTime(t); };

  it('단계 기록: result.stages와 review.stageTimings에 단계별 시간·호출 수가 남는다', async () => {
    deps.steps = steps({ writePost: async (_b, _p, d) => { await d.llm.chat([]); spend(2 * MIN); return passed(); } });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.status).toBe('passed');
    expect(r.stages!.map((s) => s.stage)).toEqual(expect.arrayContaining(['주제 선정', '원문·사실 카드', '작성·검증']));
    expect(r.stages!.find((s) => s.stage === '작성·검증')).toMatchObject({ calls: 1, ms: 2 * MIN });
    expect(r.review!.stageTimings).toEqual(r.stages);
  });

  it('작성·검증이 시간을 거의 다 써도(남은 3분 < 예약 6분) 이미지·제목 틀 선택 단계만 건너뛰고 passed(deadline 폐기 아님)', async () => {
    deps.titleHistory = ['MCP를 읽다가 권한 모델이 눈에 걸린다 - 본문'];
    let imageCalled = false;
    deps.steps = steps({
      writePost: async () => { spend(37 * MIN); return passed({ title: 'Ollama를 읽다가 새 버전이 눈에 걸린다' }); },
      attachImages: async (r) => { imageCalled = true; return { ...r, images: [], imageRejections: [] }; },
    });
    deps.llm = mockLlm(() => { throw new Error('제목 틀 호출은 건너뛰어야 함'); });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.status).toBe('passed');
    expect(imageCalled).toBe(false);
    expect(r.title).toBe('Ollama를 읽다가 새 버전이 눈에 걸린다');
    expect(r.review!.skippedStages!.map((s) => s.stage)).toEqual(['제목 틀 반복 정리', '이미지']);
    expect(r.stages!.filter((s) => s.skipped).map((s) => s.stage)).toEqual(['제목 틀 반복 정리', '이미지']);
  });

  it('시간이 충분하면 이미지 단계가 돈다(건너뛰기 기록 없음)', async () => {
    let imageCalled = false;
    deps.steps = steps({ attachImages: async (r) => { imageCalled = true; return { ...r, images: [], imageRejections: [] }; } });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(imageCalled).toBe(true);
    expect(r.review!.skippedStages).toBeUndefined();
  });

  it('필수 단계(작성·검증 안의 LLM 호출)는 남은 시간이 수 초면 호출 없이 deadline 폐기', async () => {
    let sent = 0;
    deps.llm = mockLlm(() => { sent++; return '{}'; });
    deps.steps = steps({ writePost: async (_b, _p, d) => { spend(40 * MIN - 5 * SEC); await d.llm.chat([]); return passed(); } });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r).toMatchObject({ status: 'discarded', reasons: ['deadline'] });
    expect(sent).toBe(0);
    expect(r.stages!.find((s) => s.stage === '작성·검증')).toBeTruthy();
  });

  it('실제 파이프라인 기준: 중첩 단계의 ownCalls 합 = 총 호출 수, depth 0의 calls 합 = 총 호출 수(이중 집계 없음)', async () => {
    deps.steps = steps({
      writePost: async (_b, _p, d) => {
        await d.stage!('검증', async () => {
          await d.stage!('평가', async () => { await d.llm.chat([]); await d.llm.chat([]); });
          await d.llm.chat([]);
        });
        return passed();
      },
    });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.llmCalls).toBe(3);
    expect(r.stages!.some((s) => s.depth >= 2)).toBe(true);
    expect(r.stages!.reduce((n, s) => n + s.ownCalls, 0)).toBe(3);
    expect(r.stages!.filter((s) => s.depth === 0).reduce((n, s) => n + s.calls, 0)).toBe(3);
    expect(r.stages!.find((s) => s.stage === '작성·검증 > 검증')).toMatchObject({ calls: 3, ownCalls: 1 });
  });

  it('짧은 데드라인에서는 예약분이 데드라인의 25%로 제한된다(전부 건너뛰지 않음)', async () => {
    deps.limits = { deadlineMs: 10_000, reserveMs: 6 * MIN, minCallMs: 30 * SEC };
    let imageCalled = false;
    deps.steps = steps({ attachImages: async (r) => { imageCalled = true; return { ...r, images: [], imageRejections: [] }; } });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.status).toBe('passed');
    expect(imageCalled).toBe(true);
  });
});

describe('실행 제어 오류(RunAborted·OptionalSkipped)는 단계 내부 catch가 삼키지 않는다', () => {
  it('isRunControl: RunAborted·OptionalSkipped만 true(이름만 같은 오류 포함), 일반 오류는 false', () => {
    expect(isRunControl(new RunAborted('deadline'))).toBe(true);
    expect(isRunControl(new OptionalSkipped('x'))).toBe(true);
    expect(isRunControl(Object.assign(new Error('x'), { name: 'RunAborted' }))).toBe(true);
    expect(isRunControl(Object.assign(new Error('x'), { name: 'OptionalSkipped' }))).toBe(true);
    expect(isRunControl(new Error('boom'))).toBe(false);
    expect(isRunControl(undefined)).toBe(false);
  });

  it('가드: writer 소스에서 RunAborted를 이름 비교로 직접 거르는 catch가 남아 있지 않다(공통 isRunControl 사용)', () => {
    const dir = path.dirname(new URL(import.meta.url).pathname);
    const offenders = fs.readdirSync(dir)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'budget.ts')
      .filter((f) => /name\s*===\s*'RunAborted'/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('제목 틀 재생성: 시간 부족(OptionalSkipped)은 "호출 실패" 노트로 삼키지 않고 그대로 던진다', async () => {
    const recent = ['MCP를 읽다가 권한 모델이 눈에 걸린다 - 본문'];
    const llm = mockLlm(() => { throw new OptionalSkipped('시간 부족'); });
    await expect(fixRepeatedTitleFrame('Ollama를 읽다가 새 버전이 눈에 걸린다', '본문', recent, persona, { llm }, async () => [])).rejects.toBeInstanceOf(OptionalSkipped);
  });

  it('skipOnTruncation: 단계가 안에서 삼키고 정상 종료해도 stages[].skipped(onSkip)면 review.skippedStages에 한 번만 남는다', async () => {
    const review: { skippedStages?: { stage: string; reason: string }[] } = {};
    const runner: StageRunner = async (_n, fn, opts) => { const out = await fn(); opts?.onSkip?.('남은 시간 부족(테스트)'); return out; };
    const out = await skipOnTruncation('절 단위 편집', review, { stage: runner }, 'fallback', async () => 'swallowed');
    expect(out).toBe('swallowed');
    expect(review.skippedStages).toEqual([{ stage: '절 단위 편집', reason: timeSkipReason('남은 시간 부족(테스트)') }]);
    // 던지는 경로와 겹쳐도 중복 기록 없음
    const runner2: StageRunner = async (_n, _fn, opts) => { opts?.onSkip?.('r'); throw new OptionalSkipped('r'); };
    const review2: typeof review = {};
    expect(await skipOnTruncation('편집자 패스', review2, { stage: runner2 }, 'fb', async () => 'x')).toBe('fb');
    expect(review2.skippedStages).toHaveLength(1);
  });

  it('파이프라인: 제목 틀 재생성 호출이 시간 부족으로 거절되면 표준 문구가 skippedStages에 남고 원래 제목 유지(titleFrame 노트로 변질 안 됨)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    let t = new Date('2026-11-26T00:00:00Z').getTime();
    vi.setSystemTime(t);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'writer-tf-'));
    const db = openDatabase(dir);
    try {
      const http = new HttpClient({ fetchImpl: async () => new Response('', { headers: { 'content-type': 'text/html' } }), hostMinGapMs: {} });
      const framed = 'Ollama를 읽다가 새 버전이 눈에 걸린다';
      const bundle = makeBundle();
      const d: Draft = { title: framed, sections: [{ factIds: ['F1'], paragraphs: [[{ text: 'Ollama v0.12.3이 나왔다.', cardIds: ['F1'] }]] }] };
      const { body } = renderBody(d, buildCardRefs(bundle));
      // 제목 재생성 호출이 20초 걸려 선택 여유(35초)가 15초로 줄면, 이어지는 reviewTitle 호출은 거절된다
      const llm = mockLlm(() => { t += 20 * SEC; vi.setSystemTime(t); return JSON.stringify({ title: 'Ollama 0.12.3, 무엇이 달라졌나' }); });
      const r = await runWriterPipeline(persona, 'qna', {
        db, llm, http, robots: new RobotsChecker(http),
        titleHistory: ['MCP를 읽다가 권한 모델이 눈에 걸린다 - 본문'],
        limits: { deadlineMs: 40 * MIN, reserveMs: 6 * MIN, minCallMs: 30 * SEC },
        steps: {
          pickTopic: async () => ({ category: 'qna', topic: { title: 'Ollama 0.12.3', url: 'https://a.example/post', sourceId: 'github:ollama/ollama', publishedAt: null } as Candidate, related: [], rest: [] }),
          buildResearchBundle: async () => ({ bundle }),
          // 작성 직후 선택 여유가 35초: 제목 재생성 호출은 시작되지만 그 호출 뒤 reviewTitle 호출은 여유 부족
          writePost: async () => { t += 33 * MIN + 25 * SEC; vi.setSystemTime(t); return { status: 'passed', title: framed, body, usedSources: [], review: { invalidCards: [], sentences: [], fixes: [], rounds: 1 }, reasons: [], outline: null, draft: d } as WriteResult; },
          attachImages: async (x) => ({ ...x, images: [], imageRejections: [] }),
          reviewTitle: async (_b, _d, _t, deps) => { await deps.llm.chat([]); return []; },
        },
      });
      expect(r.status).toBe('passed');
      expect(r.title).toBe(framed);
      const rec = (r.review!.skippedStages ?? []).find((s) => s.stage === '제목 틀 반복 정리');
      expect(rec?.reason).toMatch(/^시간 부족으로 선택 단계 건너뜀/);
      expect(r.review!.titleFrame).toBeUndefined(); // "호출 실패" 노트로 변질되지 않는다
      expect(r.stages!.find((s) => s.stage === '제목 틀 반복 정리')?.skipped).toBeTruthy();
    } finally {
      vi.useRealTimers();
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

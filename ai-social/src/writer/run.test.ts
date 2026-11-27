import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../db/database.js';
import { ReasoningTruncatedError } from '../llm/thinking.js';
import { RobotsChecker } from './robots.js';
import { runWriterPipeline, type WriterRunDeps, type WriterSteps } from './run.js';
import { HttpClient } from './sources/http.js';
import type { WriteResult } from './index.js';
import type { Candidate } from './types.js';
import { makeBundle, mockLlm, persona } from './write-fixtures.js';
import { buildCardRefs, renderBody, type Draft } from './write-types.js';

const TOPIC: Candidate = { title: 'Ollama 0.12.3', url: 'https://a.example/post', sourceId: 'github:ollama/ollama', publishedAt: null };

function passedWrite(extra: Partial<WriteResult> = {}): WriteResult {
  const bundle = makeBundle();
  const draft: Draft = { title: 'Ollama 새 버전 정리', sections: [{ factIds: ['F1'], paragraphs: [[{ text: 'Ollama v0.12.3이 나왔다.', cardIds: ['F1'] }]] }] };
  const { body, usedUrls } = renderBody(draft, buildCardRefs(bundle));
  return {
    status: 'passed', title: draft.title, body, usedSources: usedUrls.map((url) => ({ url, title: 'Ollama release' })),
    review: { invalidCards: [], sentences: [], fixes: [], rounds: 1 }, reasons: [], outline: null, draft, ...extra,
  };
}

/** 실제 네트워크 없이 도는 기본 단계(주제·사실·작성·이미지 모두 스텁). */
function stubSteps(over: Partial<WriterSteps> = {}): Partial<WriterSteps> {
  return {
    pickTopic: async () => ({ category: 'qna', topic: TOPIC, related: [], rest: [] }),
    buildResearchBundle: async () => ({ bundle: makeBundle() }),
    writePost: async () => passedWrite(),
    attachImages: async (r) => ({ ...r, images: [], imageRejections: [] }),
    reviewTitle: async () => [],
    ...over,
  };
}

describe('runWriterPipeline', () => {
  let dir: string;
  let db: DatabaseSync;
  let pages: string[];
  let deps: WriterRunDeps;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'writer-run-'));
    db = openDatabase(dir);
    pages = [];
    const fetchImpl = async (u: string) => {
      if (u.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow: /\n');
      pages.push(u);
      return new Response('<html></html>', { headers: { 'content-type': 'text/html' } });
    };
    const http = new HttpClient({ fetchImpl, hostMinGapMs: {} });
    deps = { db, llm: mockLlm(() => '{}'), http, robots: new RobotsChecker(http), steps: stubSteps() };
  });
  afterEach(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('통과: 주제 → 사실 → 작성 → 이미지 → 최종 게이트를 거쳐 passed + 주제·출처·사실이 결과에 담긴다', async () => {
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.status).toBe('passed');
    expect(r.reasons).toEqual([]);
    expect(r.topic).toEqual({ url: TOPIC.url, title: TOPIC.title });
    expect(r.facts).toHaveLength(3);
    expect(r.sources[0].url).toBe('https://a.example/post');
    expect(r.personaId).toBe('p1');
    expect(r.category).toBe('qna');
  });

  it('제목 틀 반복(soft): 최근 제목과 같은 틀이면 제목만 다시 짓고, 실패해도 폐기하지 않는다 · recentTexts가 비어도(allowRepeat) titleHistory로 동작', async () => {
    const framed = 'Ollama를 읽다가 새 버전이 눈에 걸린다';
    const hist = ['MCP를 읽다가 권한 모델이 눈에 걸린다 - 본문'];
    deps.steps = stubSteps({ writePost: async () => passedWrite({ title: framed }) });
    deps.recentTexts = []; // allowRepeat: 제목 중복 검사용 이력은 비어 있다
    deps.titleHistory = hist;
    deps.llm = mockLlm(() => JSON.stringify({ title: 'Ollama 0.12.3, 무엇이 달라졌나' }));
    const ok = await runWriterPipeline(persona, 'qna', deps);
    expect(ok.status).toBe('passed');
    expect(ok.title).toBe('Ollama 0.12.3, 무엇이 달라졌나');
    expect(ok.review!.titleFrame).toMatchObject({ before: framed, after: 'Ollama 0.12.3, 무엇이 달라졌나' });
    deps.llm = mockLlm(() => 'garbage');
    const kept = await runWriterPipeline(persona, 'qna', deps);
    expect(kept.status).toBe('passed');
    expect(kept.title).toBe(framed);
    expect(kept.review!.titleFrame!.note).toBeTruthy();
    // 틀이 다르면 제목 호출 없음
    deps.steps = stubSteps();
    deps.llm = mockLlm(() => { throw new Error('호출 없음 기대'); });
    expect((await runWriterPipeline(persona, 'qna', deps)).status).toBe('passed');
  });

  it('RobotsChecker가 없으면(타입 우회) 실행 전에 거부한다', async () => {
    // @ts-expect-error robots는 필수 — 생략하면 타입 오류
    const bad: WriterRunDeps = { db, llm: deps.llm, http: deps.http };
    await expect(runWriterPipeline(persona, 'qna', bad)).rejects.toThrow(/RobotsChecker/);
  });

  it('원문은 robots를 거친다: Disallow면 페이지를 가져오지 않고 research-failed로 폐기', async () => {
    deps.steps = { pickTopic: stubSteps().pickTopic }; // 사실 단계는 실제 구현을 쓴다
    deps.collect = async () => [{ ...TOPIC }, { ...TOPIC, url: 'https://b.example/2', title: 'Other thing entirely' }];
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.status).toBe('discarded');
    expect(r.reasons[0]).toMatch(/^research-failed/);
    expect(pages).toEqual([]); // robots.txt만 요청했고 본문 페이지는 한 번도 요청하지 않았다
  });

  it('주제가 없으면 no-topic으로 폐기', async () => {
    deps.steps = stubSteps({ pickTopic: async () => null });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r).toMatchObject({ status: 'discarded', reasons: ['no-topic'], topic: null });
  });

  it('작성 단계가 폐기하면 그 사유와 마지막 초안을 그대로 담는다', async () => {
    deps.steps = stubSteps({ writePost: async () => passedWrite({ status: 'discarded', reasons: ['리뷰어: unsupported'] }) });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.status).toBe('discarded');
    expect(r.reasons).toEqual(['리뷰어: unsupported']);
    expect(r.body).not.toBe('');
  });

  it('최종 게이트: PII가 본문에 있으면 폐기', async () => {
    deps.steps = stubSteps({ writePost: async () => passedWrite({ body: '문의는 010-1234-5678 로 주세요.' }) });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.status).toBe('discarded');
    expect(r.reasons[0]).toMatch(/^final-gate: PII/);
  });

  it('최종 검사: 최근 글과 제목이 겹치면 폐기', async () => {
    deps.recentTexts = ['Ollama 새 버전 정리 - 지난주에 쓴 글'];
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.status).toBe('discarded');
    expect(r.reasons[0]).toMatch(/^repeated-title/);
  });

  it('데드라인 초과: LLM이 멈춰도 abort하고 discarded(deadline), 이후 LLM 호출은 거부된다', async () => {
    const chat = vi.fn(() => new Promise<string>(() => {})); // 영원히 안 끝남
    deps.llm = { chat };
    let lateError: unknown = null;
    deps.steps = stubSteps({
      buildResearchBundle: async (_sel, d) => {
        await d.llm.chat([{ role: 'user', content: 'x' }]);
        return { bundle: makeBundle() };
      },
    });
    deps.limits = { deadlineMs: 60 };
    const t0 = Date.now();
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(r).toMatchObject({ status: 'discarded', reasons: ['deadline'] });
    expect(chat).toHaveBeenCalledTimes(1);
    // 데드라인 이후엔 래퍼가 새 호출을 막는다
    const wrapped = new (await import('./budget.js')).RunBudget({ deadlineMs: 1, maxLlmCalls: 5 });
    await new Promise((res) => setTimeout(res, 5));
    try {
      await wrapped.wrapLlm({ chat }).chat([]);
    } catch (e) {
      lateError = e;
    }
    expect((lateError as Error)?.message).toContain('deadline');
    expect(chat).toHaveBeenCalledTimes(1);
  });

  it('LLM 호출 상한 초과: 단계가 LLM 오류를 삼켜도 discarded(llm-limit), 실제 호출은 상한까지만', async () => {
    const llm = mockLlm(() => '{}');
    deps.llm = llm;
    deps.limits = { maxLlmCalls: 3 };
    deps.steps = stubSteps({
      buildResearchBundle: async (_sel, d) => {
        for (let i = 0; i < 10; i++) {
          try {
            await d.llm.chat([{ role: 'user', content: 'x' }]);
          } catch {
            /* facts.ts처럼 청크 단위로 삼킨다 */
          }
        }
        return { bundle: makeBundle() };
      },
    });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r).toMatchObject({ status: 'discarded', reasons: ['llm-limit'] });
    expect(llm.calls).toHaveLength(3);
    expect(r.llmCalls).toBe(3);
  });

  it('vision 호출도 LLM 상한에 포함된다', async () => {
    deps.limits = { maxLlmCalls: 1 };
    const vision = vi.fn(async () => '{}');
    deps.vision = vision;
    deps.steps = stubSteps({
      attachImages: async (r, _b, d) => {
        await d!.vision!({ system: '', prompt: '', imageDataUrl: '' });
        await d!.vision!({ system: '', prompt: '', imageDataUrl: '' }).catch(() => {});
        return { ...r, images: [], imageRejections: [] };
      },
    });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.reasons).toEqual(['llm-limit']);
    expect(vision).toHaveBeenCalledTimes(1);
  });

  it('LLM 호출 타임아웃은 남은 데드라인보다 길지 않게 줄어든다', async () => {
    const llm = mockLlm(() => '{}');
    deps.llm = llm;
    deps.limits = { deadlineMs: 10_000 };
    deps.timeoutMs = 600_000;
    deps.steps = stubSteps({
      buildResearchBundle: async (_s, d) => {
        await d.llm.chat([], false, { timeoutMs: d.timeoutMs });
        return { bundle: makeBundle() };
      },
    });
    await runWriterPipeline(persona, 'qna', deps);
    expect(llm.calls[0].options.timeoutMs).toBeLessThanOrEqual(10_000);
  });

  it('예상 못 한 오류도 던지지 않고 discarded(pipeline-error)', async () => {
    deps.steps = stubSteps({ pickTopic: async () => { throw new Error('db locked'); } });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.status).toBe('discarded');
    expect(r.reasons[0]).toContain('pipeline-error: db locked');
  });

  it('필수 단계(작성·검수)가 reasoning 잘림으로 끝까지 실패하면 pipeline-error로 폐기(ai-social-truncation-retry)', async () => {
    deps.steps = stubSteps({ writePost: async () => { throw new ReasoningTruncatedError('reasoning 모드 응답이 토큰 상한(length)에서 끊겼다'); } });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.status).toBe('discarded');
    expect(r.reasons[0]).toContain('pipeline-error');
    expect(r.reasons[0]).toContain('토큰 상한');
  });

  it('제목 틀 재생성(회복 가능) 호출이 잘림으로 실패해도 글은 passed, 원래 제목 유지·기록', async () => {
    deps.titleHistory = ['Ollama 새 버전 정리'];
    deps.llm = mockLlm(() => { throw new ReasoningTruncatedError('reasoning 모드 응답이 비었다(thinking 잘림 가능성)'); });
    deps.steps = stubSteps({ writePost: async () => passedWrite() });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.status).toBe('passed');
    expect(r.title).toBe('Ollama 새 버전 정리');
    expect(r.review?.titleFrame?.note).toContain('제목 재생성 호출 실패');
  });

  it('수동 주제 지정: pickTopic을 건너뛰고 seed를 topic으로, registry 후보를 보충(rest)으로 쓰며 minSources=2·topicOptional로 번들을 만든다', async () => {
    const pick = vi.fn();
    let seen: any = null;
    let seenOpts: any = null;
    deps.manual = { topic: '에이전트 구조 정리', urls: ['https://github.com/acme/tool', 'https://b.example/doc'] };
    deps.collect = async () => [{ title: 'Agents guide', url: 'https://n.example/1', sourceId: 'rss:x', publishedAt: null }];
    deps.steps = stubSteps({
      pickTopic: pick,
      buildResearchBundle: async (sel, _d, opts) => {
        seen = sel;
        seenOpts = opts;
        return { bundle: makeBundle() };
      },
    });
    const r = await runWriterPipeline(persona, 'agents', deps);
    expect(pick).not.toHaveBeenCalled();
    expect(seen.topic).toMatchObject({ title: '에이전트 구조 정리', url: 'https://github.com/acme/tool' });
    expect(seen.related.map((c: any) => c.url)).toEqual(['https://b.example/doc']);
    expect(seen.rest.map((c: any) => c.url)).toEqual(['https://n.example/1']);
    expect(seenOpts).toEqual({ minSources: 2, topicOptional: true });
    expect(r.status).toBe('passed');
    expect(r.topic).toEqual({ url: 'https://github.com/acme/tool', title: '에이전트 구조 정리' });
  });

  it('수동 주제 지정 + 실제 사실 단계: GitHub 저장소 seed는 README(API)를 가져온다', async () => {
    const urls: string[] = [];
    const readme = `# Tool\n\n${'Tool is an agent runtime that runs local models and exposes a REST API for developers. '.repeat(5)}`;
    const fetchImpl = async (u: string) => {
      urls.push(u);
      if (/^https:\/\/api\.github\.com\/repos\/acme\/[a-z]+\/readme/.test(u)) return new Response(readme);
      return new Response('', { status: 404 });
    };
    const http = new HttpClient({ fetchImpl: fetchImpl as any, hostMinGapMs: {} });
    const llm = mockLlm((m) => {
      const q = 'Tool is an agent runtime that runs local models and exposes a REST API for developers.';
      return JSON.stringify({ facts: [{ claim: 'Tool은 에이전트 런타임이다', quote: q }] });
    });
    let bundleSources: string[] = [];
    const run = await runWriterPipeline(persona, 'agents', {
      db, llm, http, robots: new RobotsChecker(http), collect: async () => [],
      manual: { topic: 'Tool 구조', urls: ['https://github.com/acme/tool', 'https://github.com/acme/other'] },
      steps: { writePost: async (b) => { bundleSources = b.sources.map((s) => s.url); return passedWrite({ status: 'discarded', reasons: ['stop'] }); }, attachImages: async (r) => r as any },
    });
    expect(urls[0]).toBe('https://api.github.com/repos/acme/tool/readme');
    expect(bundleSources).toEqual(['https://github.com/acme/tool', 'https://github.com/acme/other']);
    expect(run.reasons).toEqual(['stop']);
  });

  it('이미지 요약(imageReport)을 결과에 담는다', async () => {
    const report = { candidates: 0, attached: 0, rejected: 0, sourcesWithImages: 0, sourcesTotal: 2, note: '이미지 후보 0개' };
    deps.steps = stubSteps({ attachImages: async (r) => ({ ...r, images: [], imageRejections: [], imageReport: report }) });
    const r = await runWriterPipeline(persona, 'qna', deps);
    expect(r.imageReport).toEqual(report);
  });
});

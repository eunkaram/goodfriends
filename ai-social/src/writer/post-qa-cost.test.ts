import { describe, it, expect } from 'vitest';
import { writePost } from './index.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ChatMessage } from '../llm/llm-client.js';

const SECTIONS = '=== 1 ===\n릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다. [F1]\n\nGPT-OSS 지원도 붙었다. [F2]\n\n=== 2 ===\n새 방법이 MMLU에서 12% 향상됐다고 한다. [F3]\n\n문서만으로는 다른 모델과의 비교는 모르겠다.\n\n=== 3 ===\n읽어 보니 일단 반가운 소식이다.';
const FIXED_SEC1 = '릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다. [F1]\n\nGPT-OSS 모델 지원도 붙었다. [F2]';
/** 고쳐 쓰기 거절 출력(프롬프트 표지 인용) */
const REJECTED_FIX = '[QA 지적] 해석';

const isQa = (m: ChatMessage[]) => sys(m).includes('QA 검수자');
const isFix = (m: ChatMessage[]) => sys(m).includes('고쳐 쓰는 작가');

function llmWith(qa: (n: number, m: ChatMessage[]) => string, fix: (n: number, m: ChatMessage[]) => string) {
  let qaN = 0;
  let fixN = 0;
  const qaMsgs: ChatMessage[][] = [];
  const llm = mockLlm(
    (m) => { if (!isQa(m)) return undefined; qaMsgs.push(m); return qa(++qaN, m); },
    (m) => (isFix(m) ? fix(++fixN, m) : undefined),
    (m, json) => {
      if (sys(m).includes('개요를 짜는 중')) {
        return JSON.stringify({ title: 'Ollama 새 버전을 읽다가', angle: '릴리스 노트', lengthHint: 'short', sections: [
          { role: 'intro', size: 'short', purpose: '왜 읽었나', factIds: ['F1', 'F2'] },
          { role: 'tradeoff', size: 'long', purpose: '걸리는 점', factIds: ['F3'] },
          { role: 'opinion', size: 'short', purpose: '내 생각', factIds: ['F1', 'F3'] },
        ] });
      }
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), verdict: 'supported', cardIds: [], note: '', noNewClaim: true, ...(l[2].includes('[근거: 없음]') ? { factual: false } : {}) })) });
      }
      if (sys(m).includes('고치는 중')) return JSON.stringify({ action: 'delete' });
      if (sys(m).includes('보강해 쓰는 중')) return '';
      if (!json) return SECTIONS;
      return undefined;
    }
  );
  return Object.assign(llm, { qaCalls: () => qaN, fixCalls: () => fixN, qaMsgs });
}

const issue = (severity: string, section = 1, extra: Record<string, unknown> = {}) =>
  ({ severity, kind: 'missing-info', section, sentences: [1], reason: '설치 절에 명령이 없음', fix: '명령을 쓴다', ...extra });
const issues = (...list: unknown[]) => JSON.stringify({ issues: list });

describe('글 QA 비용 절감(ai-social-qa-cost)', () => {
  it('고쳐 쓰기가 모두 거절돼 글이 그대로면 다음 회차는 QA를 다시 부르지 않고 직전 지적을 재사용한다', async () => {
    const llm = llmWith(() => issues(issue('high')), () => REJECTED_FIX);
    const r = await writePost(makeBundle(), persona, { llm });
    // 이전 동작: QA 3 + 고쳐 쓰기 2. 이제 QA 1 + 고쳐 쓰기 2
    expect(llm.qaCalls()).toBe(1);
    expect(llm.fixCalls()).toBe(2);
    const qa = r.review.postQa!;
    expect(qa.rounds).toHaveLength(3);
    expect(qa.rounds[0].reused).toBeUndefined();
    expect(qa.rounds[1].reused).toBe(true);
    expect(qa.rounds[2].reused).toBe(true);
    expect(qa.rounds[1].issues).toEqual(qa.rounds[0].issues);
    expect(qa.rounds[1].fixes[0].status).toBe('rejected');
    expect(qa.rounds[2].fixes).toEqual([]); // 마지막 회차는 고쳐 쓰지 않는다
    expect(qa.calls).toBe(3); // QA 1 + 고쳐 쓰기 2
    // 회차 상한·보류 판정은 그대로
    expect(qa.outcome).toBe('held');
    expect(r.status).toBe('discarded');
    expect(r.reasons[0]).toMatch(/^qa-held: \[missing-info\] 절 1: 설치 절에 명령이 없음/);
  });

  it('재사용 회차의 고쳐 쓰기에는 지난 거절 이유가 전달된다', async () => {
    const seen: string[] = [];
    const llm = llmWith(() => issues(issue('high')), (_n, m) => { seen.push(usr(m)); return REJECTED_FIX; });
    await writePost(makeBundle(), persona, { llm });
    expect(seen[0]).not.toContain('지난 고쳐 쓰기가 거절된 이유');
    expect(seen[1]).toContain('지난 고쳐 쓰기가 거절된 이유');
  });

  it('글이 바뀌면 재사용하지 않고 QA를 다시 부른다(reused 없음)', async () => {
    const llm = llmWith((n) => (n === 1 ? issues(issue('high')) : issues()), () => FIXED_SEC1);
    const r = await writePost(makeBundle(), persona, { llm });
    expect(llm.qaCalls()).toBe(2);
    expect(r.review.postQa!.rounds.every((x) => !x.reused)).toBe(true);
    expect(r.review.postQa!.outcome).toBe('clean');
  });

  it('재사용 뒤 고쳐 쓰기가 반영되면 그 뒤 QA는 다시 부른다', async () => {
    const llm = llmWith((n) => (n === 1 ? issues(issue('high')) : issues()), (n) => (n === 1 ? REJECTED_FIX : FIXED_SEC1));
    const r = await writePost(makeBundle(), persona, { llm });
    expect(llm.qaCalls()).toBe(2); // 1회차 QA, (2회차 재사용), 3회차 QA
    expect(llm.fixCalls()).toBe(2);
    const rounds = r.review.postQa!.rounds;
    expect(rounds.map((x) => !!x.reused)).toEqual([false, true, false]);
    expect(rounds[1].fixes[0].status).toBe('applied');
    expect(r.review.postQa!.outcome).toBe('clean');
    expect(r.status).toBe('passed');
  });

  it('기계 지적만 있는 거절은 재사용하지 않는다(문장당 1회 규칙 유지: QA를 다시 부른다)', async () => {
    const dangling = '=== 1 ===\n릴리스 노트 보니까 v0.12.3이 나왔다. [F1]\n\n해당 명령을 통해 실행된다. [F2]\n\n=== 2 ===\n새 방법이 MMLU에서 12% 향상됐다고 한다. [F3]\n\n=== 3 ===\n읽어 보니 일단 반가운 소식이다.';
    const base = llmWith(() => issues(), () => REJECTED_FIX);
    const wrapped = { calls: base.calls, chat: async (m: ChatMessage[], json?: boolean, o?: any) => {
      if (!isQa(m) && !isFix(m) && !json && !sys(m).includes('고치는 중') && !sys(m).includes('보강해 쓰는 중') && !sys(m).includes('사실 확인') && !sys(m).includes('팩트체크')) return dangling;
      return base.chat(m, json, o);
    } };
    const r = await writePost(makeBundle(), persona, { llm: wrapped as any });
    const rounds = r.review.postQa!.rounds;
    expect(rounds.some((x) => x.reused)).toBe(false);
    expect(base.fixCalls()).toBeLessThanOrEqual(1);
  });

  it('2회차 QA 입력은 바뀐 절·직전 지적 절의 출처·근거 카드만 넣고 1회차보다 작다, 글 본문은 전체', async () => {
    const llm = llmWith((n) => (n === 1 ? issues(issue('high')) : issues()), () => FIXED_SEC1);
    const r = await writePost(makeBundle(), persona, { llm });
    const [first, second] = llm.qaMsgs.map(usr);
    expect(first).toContain('<원문 S1');
    expect(first).toContain('<원문 S2');
    expect(second).toContain('<원문 S1');
    expect(second).not.toContain('<원문 S2');
    expect(first).not.toContain('[직전 회차 지적과 바뀐 절');
    expect(second).toContain('[직전 회차 지적과 바뀐 절');
    expect(second).toContain('바뀐 절: 1');
    expect(second).toContain('절 1');
    const sourceBlock = (u: string) => u.slice(0, u.indexOf('[글 제목]'));
    expect(sourceBlock(second).length).toBeLessThan(sourceBlock(first).length);
    // 글 본문은 전체(절 2·3 문장 포함)
    expect(second).toContain('MMLU에서 12% 향상됐다고 한다.');
    expect(second).toContain('읽어 보니 일단 반가운 소식이다.');
    expect(r.review.postQa!.rounds[1].narrowed).toMatchObject({ changed: [1] });
    expect(r.review.postQa!.rounds[0].narrowed).toBeUndefined();
  });

  it('현실적인 길이의 출처에서 2회차 QA 사용자 메시지 전체가 1회차보다 길어지지 않고, 직전 지적 블록은 상한을 지킨다', async () => {
    const bundle = makeBundle();
    const pad = ' Additional release context and unrelated details about the project roadmap.'.repeat(40);
    for (const s of bundle.sources) s.text += pad;
    const many = Array.from({ length: 10 }, (_, k) => issue(k < 2 ? 'high' : 'medium', 1, { sentences: [k + 1], reason: `사유 ${k} ${'가'.repeat(200)}` }));
    const llm = llmWith((n) => (n === 1 ? issues(...many) : issues()), () => FIXED_SEC1);
    await writePost(bundle, persona, { llm });
    const [first, second] = llm.qaMsgs.map(usr);
    expect(second).toContain('[직전 회차 지적과 바뀐 절');
    expect(second.length).toBeLessThan(first.length);
    const block = second.slice(second.indexOf('[직전 회차 지적과 바뀐 절'), second.indexOf('\n\n[출처 원문 —'));
    const lines = block.split('\n').filter((l) => l.startsWith('- ('));
    expect(lines).toHaveLength(6);
    expect(lines[0]).toContain('(high/');
    expect(lines[1]).toContain('(high/');
    for (const l of lines) expect(l.length).toBeLessThan(120);
    expect(block).toContain('바뀐 절: 1');
  });

  it('1회차 입력은 그대로(출처·카드 전부, 직전 지적 블록 없음)', async () => {
    const llm = llmWith(() => issues(), () => FIXED_SEC1);
    await writePost(makeBundle(), persona, { llm });
    const u = usr(llm.qaMsgs[0]);
    expect(u).toContain('<원문 S1');
    expect(u).toContain('<원문 S2');
    expect(u).not.toContain('직전 회차 지적');
  });
});

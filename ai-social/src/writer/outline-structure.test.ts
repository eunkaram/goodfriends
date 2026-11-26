import { describe, it, expect } from 'vitest';
import { generateOutline, validateOutline, OutlineError, OutlineStructureError, moveOpinionLast, parseRecoveredSections, STRUCTURE_RECOVER_CALLS } from './outline.js';
import { FRAME_GUIDE, FRAMES, loadBlogStyles, pickFrame, getBlogStyle } from '../personas/blog-styles.js';
import { makeBundle, mockLlm, persona } from './write-fixtures.js';

const ids = new Set(['F1', 'F2', 'F3']);
const isRecover = (m: { content: string }[]) => m[0].content.includes('빠진 섹션만 보충');

const NO_TRADEOFF = {
  title: '읽다가 걸린 Ollama 소식',
  angle: '릴리스 노트를 읽다 든 의문',
  lengthHint: 'short',
  sections: [
    { role: 'intro', size: 'short', purpose: '왜 읽었나', factIds: ['F1', 'F2'] },
    { heading: '읽고 난 내 생각', role: 'opinion', size: 'short', purpose: '내 생각', factIds: ['F1', 'F3'] },
  ],
};
const ADDED = { sections: [{ heading: '아직 걸리는 곳은 이 정도', role: 'tradeoff', size: 'long', purpose: '걸리는 점', factIds: ['F3'] }] };
const BAD_TITLE = 'Ollama 릴리스 노트를 읽고 정리한 메모';

describe('structureViolations → OutlineStructureError', () => {
  it('tradeoff 누락만이면 회복 가능한 구조 오류(개요·누락 role 포함)', () => {
    try {
      validateOutline(NO_TRADEOFF, ids, { requireStructure: true });
      throw new Error('should throw');
    } catch (e: any) {
      expect(e).toBeInstanceOf(OutlineStructureError);
      expect(e.missingRoles).toEqual(['tradeoff']);
      expect(e.outline.sections).toHaveLength(2);
    }
  });
  it('intro가 아니거나 소제목이 없으면(다른 위반 섞임) 회복 대상이 아닌 일반 OutlineError', () => {
    const noIntro = { ...NO_TRADEOFF, sections: [{ heading: 'h', role: 'concept', purpose: 'p', factIds: ['F1', 'F2'] }, NO_TRADEOFF.sections[1]] };
    try { validateOutline(noIntro, ids, { requireStructure: true }); throw new Error('should throw'); } catch (e: any) {
      expect(e).toBeInstanceOf(OutlineError);
      expect(e).not.toBeInstanceOf(OutlineStructureError);
    }
  });
});

describe('generateOutline 구조 회복', () => {
  it('tradeoff 누락만 남으면 재시도 없이 누락 섹션만 추가해 통과(총 2호출)', async () => {
    const logs: string[] = [];
    const llm = mockLlm((m) => (isRecover(m) ? JSON.stringify(ADDED) : JSON.stringify(NO_TRADEOFF)));
    const o = await generateOutline(makeBundle(), persona, { llm, log: (x) => logs.push(x) });
    expect(llm.calls).toHaveLength(1 + STRUCTURE_RECOVER_CALLS);
    expect(o.sections.map((s) => s.role)).toEqual(['intro', 'tradeoff', 'opinion']);
    expect(o.sections[1].heading).toBe('아직 걸리는 곳은 이 정도');
    expect(logs.some((l) => l.includes('[outline] 시도 1 실패') && l.includes('tradeoff'))).toBe(true);
    expect(logs.some((l) => l.includes('구조 회복'))).toBe(true);
    // 회복 프롬프트: 기존 섹션·카드·누락 role
    const u = llm.calls[1].messages[1].content;
    expect(u).toContain('[보충할 role]');
    expect(u).toContain('왜 읽었나');
    expect(u).toContain('F3');
  });
  it('회복 프롬프트에 원문 제약·주의 문장 후보를 준다', async () => {
    const b = makeBundle();
    b.sources[0].text += ' Note: this build does not support Windows ARM and cannot run without a GPU.';
    const llm = mockLlm((m) => (isRecover(m) ? JSON.stringify(ADDED) : JSON.stringify(NO_TRADEOFF)));
    await generateOutline(b, persona, { llm });
    expect(llm.calls[1].messages[1].content).toContain('제약·주의 문장 후보');
  });
  it('추가 섹션도 위반(role 없음·유효하지 않은 factIds)이면 outline-failed 계열 OutlineError', async () => {
    const llm1 = mockLlm((m) => (isRecover(m) ? JSON.stringify({ sections: [] }) : JSON.stringify(NO_TRADEOFF)));
    await expect(generateOutline(makeBundle(), persona, { llm: llm1 })).rejects.toThrow(/회복 응답 불량|회복 후에도/);
    expect(llm1.calls).toHaveLength(2);
    const llm2 = mockLlm((m) => (isRecover(m) ? JSON.stringify({ sections: [{ ...ADDED.sections[0], factIds: ['F99'] }] }) : JSON.stringify(NO_TRADEOFF)));
    await expect(generateOutline(makeBundle(), persona, { llm: llm2 })).rejects.toThrow(/구조 회복 후에도/);
    expect(llm2.calls).toHaveLength(2);
  });
  it('opinion이 마지막이 아니면 LLM 없이 기계로 끝에 옮긴다(1호출)', async () => {
    const wrong = { ...NO_TRADEOFF, sections: [NO_TRADEOFF.sections[0], NO_TRADEOFF.sections[1], { heading: '걸리는 점', role: 'tradeoff', size: 'long', purpose: 'p', factIds: ['F3'] }] };
    // opinion이 F1,F3를 쓰면 tradeoff는 F3를 못 받으니 opinion 카드를 줄인다
    wrong.sections[1] = { ...wrong.sections[1], factIds: ['F1'] };
    const llm = mockLlm(() => JSON.stringify(wrong));
    const o = await generateOutline(makeBundle(), persona, { llm });
    expect(llm.calls).toHaveLength(1);
    expect(o.sections.map((s) => s.role)).toEqual(['intro', 'tradeoff', 'opinion']);
  });
  it('moveOpinionLast: 순서 유지, opinion만 끝으로', () => {
    const s = [{ role: 'opinion', purpose: 'a', factIds: [] }, { role: 'how', purpose: 'b', factIds: [] }, { role: 'tradeoff', purpose: 'c', factIds: [] }];
    expect(moveOpinionLast(s).map((x) => x.role)).toEqual(['how', 'tradeoff', 'opinion']);
  });
  it('이전 시도가 다른 위반이었어도 구조 위반뿐인 시도가 나오면 바로 회복한다(3호출)', async () => {
    let n = 0;
    const llm = mockLlm((m) => (isRecover(m) ? JSON.stringify(ADDED) : n++ === 0 ? 'not json' : JSON.stringify(NO_TRADEOFF)));
    const o = await generateOutline(makeBundle(), persona, { llm });
    expect(llm.calls).toHaveLength(3);
    expect(o.sections.some((s) => s.role === 'tradeoff')).toBe(true);
  });
  it('제목도 위반이면 회복 뒤 제목만 재생성한다(총 3호출)', async () => {
    const llm = mockLlm((m) => {
      if (isRecover(m)) return JSON.stringify(ADDED);
      if (m[0].content.includes('제목만 다시 짓는')) return JSON.stringify({ title: '새 버전에서 달라진 메모리 설정' });
      return JSON.stringify({ ...NO_TRADEOFF, title: BAD_TITLE });
    });
    const o = await generateOutline(makeBundle(), persona, { llm });
    expect(llm.calls).toHaveLength(3);
    expect(o.title).toBe('새 버전에서 달라진 메모리 설정');
    expect(o.sections.some((s) => s.role === 'tradeoff')).toBe(true);
  });
  it('호출 예산이 없으면 회복하지 않고 구조 위반으로 실패', async () => {
    const llm = mockLlm(() => JSON.stringify(NO_TRADEOFF));
    await expect(generateOutline(makeBundle(), persona, { llm, callsLeft: () => 0 })).rejects.toThrow(/블로그 구조 위반/);
    expect(llm.calls).toHaveLength(1);
  });
  it('구조 외 위반(소제목 없음)이면 기존대로 3회 재시도 후 실패', async () => {
    const llm = mockLlm(() => JSON.stringify({ ...NO_TRADEOFF, sections: [{ ...NO_TRADEOFF.sections[0], role: 'concept' }, NO_TRADEOFF.sections[1]] }));
    await expect(generateOutline(makeBundle(), persona, { llm })).rejects.toThrow(OutlineError);
    expect(llm.calls).toHaveLength(3);
  });
  it('기존 3섹션이 전부 long이고 tradeoff만 누락이어도 보충 후 long·short가 섞여 통과한다', async () => {
    const b = makeBundle();
    b.facts.push({ claim: '추가 카드', quote: 'The paper reports a 12% improvement on MMLU with the new method.', url: 'https://b.example/paper', sourceTitle: 'Paper', publishedAt: '2026-10-01' });
    const allLong = { title: '읽다가 걸린 Ollama 소식', angle: 'a', lengthHint: 'long', sections: [
      { role: 'intro', size: 'long', purpose: '왜', factIds: ['F1'] },
      { heading: '동작 방식', role: 'how', size: 'long', purpose: 'p', factIds: ['F2', 'F3'] },
      { heading: '내 생각', role: 'opinion', size: 'long', purpose: 'o', factIds: ['F1'] },
    ] };
    const llm = mockLlm((m) => (isRecover(m) ? JSON.stringify({ sections: [{ heading: '걸리는 곳', role: 'tradeoff', size: 'long', purpose: 't', factIds: ['F4'] }] }) : JSON.stringify(allLong)));
    const o = await generateOutline(b, persona, { llm });
    expect(llm.calls).toHaveLength(2);
    expect(o.sections).toHaveLength(4);
    expect(new Set(o.sections.map((s) => s.size))).toEqual(new Set(['long', 'short']));
  });
  it('parseRecoveredSections: 배열·단일 객체·누락 role 제외', () => {
    expect(parseRecoveredSections(JSON.stringify(ADDED.sections), ['tradeoff'])).toHaveLength(1);
    expect(parseRecoveredSections(JSON.stringify(ADDED.sections[0]), ['tradeoff'])).toHaveLength(1);
    expect(parseRecoveredSections(JSON.stringify(ADDED), ['opinion'])).toHaveLength(0);
    expect(parseRecoveredSections('x', ['opinion'])).toHaveLength(0);
  });
});

describe('전개 틀 문구와 구조 규칙', () => {
  it('모든 틀이 intro·tradeoff·opinion을 요구하고 opinion을 마지막에 둔다(tradeoff를 다른 섹션에 "녹인다"는 문구 없음)', () => {
    for (const f of FRAMES) {
      const g = FRAME_GUIDE[f];
      expect(g, f).toContain('intro');
      expect(g, f).toContain('tradeoff');
      expect(g, f).toContain('opinion');
      expect(g, f).not.toMatch(/녹인다|녹여/);
      expect(g.indexOf('tradeoff'), f).toBeLessThan(g.indexOf('opinion')); // 첫 등장끼리 비교
      expect(g.lastIndexOf('opinion'), f).toBeGreaterThan(g.lastIndexOf('tradeoff')); // 마지막 언급도 opinion이 뒤
    }
  });
  it('모든 페르소나 프로필의 틀이 위 검사를 받는다', () => {
    for (const st of Object.values(loadBlogStyles())) for (const f of st.frames) expect(FRAME_GUIDE[f]).toContain('tradeoff');
  });
  it('llama.cpp 수동 주제(첫 seed URL)는 gf-local의 steps 틀을 받고, steps 문구도 tradeoff·opinion을 요구한다', () => {
    const f = pickFrame(getBlogStyle('gf-local'), 'https://github.com/ggml-org/llama.cpp/releases/tag/v1.0.0');
    expect(f).toBe('steps');
    expect(FRAME_GUIDE[f]).toMatch(/tradeoff/);
    expect(FRAME_GUIDE[f]).toMatch(/opinion/);
  });
});

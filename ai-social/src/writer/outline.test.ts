import { describe, it, expect } from 'vitest';
import { generateOutline, validateOutline, structureViolations, parseRegeneratedTitle, OutlineError, OutlineTitleError } from './outline.js';
import { makeBundle, mockLlm, persona } from './write-fixtures.js';

const ids = new Set(['F1', 'F2', 'F3']);

describe('validateOutline', () => {
  it('존재하지 않는 카드 id는 버리고, 유효 id 없는 섹션은 제거', () => {
    const o = validateOutline(
      { title: 'T', angle: 'a', lengthHint: 'medium', sections: [
        { heading: 'h', purpose: 'p', factIds: ['F1', 'F9', 2] },
        { purpose: '지어낸 섹션', factIds: ['F9'] },
        { purpose: '카드 없음', factIds: [] },
      ] },
      ids
    );
    expect(o.sections).toHaveLength(1);
    expect(o.sections[0].factIds).toEqual(['F1', 'F2']);
  });
  it('섹션이 전부 무효면 OutlineError', () => {
    expect(() => validateOutline({ title: 'T', sections: [{ purpose: 'x', factIds: ['F7'] }] }, ids)).toThrow(OutlineError);
  });
  it('title 없으면 에러, lengthHint 잘못되면 섹션 수로 추정', () => {
    expect(() => validateOutline({ sections: [] }, ids)).toThrow(OutlineError);
    const o = validateOutline({ title: 'T', lengthHint: 'huge', sections: [{ purpose: 'p', factIds: ['F1'] }] }, ids);
    expect(o.lengthHint).toBe('short');
  });
  it('섹션 수 상한이 없다(10개도 통과)', () => {
    const sections = Array.from({ length: 10 }, (_, i) => ({ purpose: 'p', factIds: [`F${i + 1}`] }));
    expect(validateOutline({ title: 'T', sections }, new Set(sections.map((s) => s.factIds[0]))).sections).toHaveLength(10);
  });
});

/** 블로그 구조(도입·장단점·의견)를 갖춘 개요 응답 — 카드 F1~F3만 있는 픽스처(opinion만 카드 재사용 가능). */
const GOOD_OUTLINE = {
  title: '읽다가 걸린 Ollama 소식',
  angle: '릴리스 노트를 읽다 든 의문',
  lengthHint: 'short',
  sections: [
    { role: 'intro', size: 'short', purpose: '왜 읽었나', factIds: ['F1', 'F2'] },
    { heading: '걸리는 점은 이 정도', role: 'tradeoff', size: 'long', purpose: '걸리는 점', factIds: ['F3'] },
    { heading: '읽고 난 내 생각', role: 'opinion', size: 'short', purpose: '내 생각', factIds: ['F1', 'F3'] },
  ],
};

describe('generateOutline', () => {
  it('첫 응답이 무효면 피드백과 함께 1회 재시도', async () => {
    const good = JSON.stringify(GOOD_OUTLINE);
    let n = 0;
    const llm = mockLlm(() => (n++ === 0 ? JSON.stringify({ title: 'x', sections: [{ purpose: 'p', factIds: ['F99'] }] }) : good));
    const o = await generateOutline(makeBundle(), persona, { llm });
    expect(o.title).toBe('읽다가 걸린 Ollama 소식');
    expect(llm.calls).toHaveLength(2);
    expect(llm.calls[1].messages[1].content).toContain('이전 응답 문제');
  });
  it('프롬프트가 README 핵심 항목(설치 명령·라이선스·익명 아님)을 섹션에 배정하도록 지시한다', async () => {
    const llm = mockLlm(() => JSON.stringify(GOOD_OUTLINE));
    await generateOutline(makeBundle(), persona, { llm });
    const system = llm.calls[0].messages[0].content;
    expect(system).toContain('README의 핵심 항목');
    expect(system).toMatch(/설치 명령.*usage/);
    expect(system).toMatch(/라이선스/);
    expect(system).toMatch(/익명이 아니다.*tradeoff/);
  });
  it('두 번 다 실패하면 throw', async () => {
    const llm = mockLlm(() => 'not json');
    await expect(generateOutline(makeBundle(), persona, { llm })).rejects.toThrow(OutlineError);
  });
});

describe('개요 품질 규칙 (ai-social-blog-quality)', () => {
  const ids3 = new Set(['F1', 'F2', 'F3', 'F4']);
  const domainOf = (id: string) => (id === 'F3' || id === 'F4' ? 'b.example' : 'a.example');

  it('제목 형식 위반(머리표·저장소 경로)이면 OutlineError', () => {
    const base = { sections: [{ purpose: 'p', factIds: ['F1', 'F2'] }] };
    expect(() => validateOutline({ ...base, title: '[Local LLM] 모델 정리' }, ids3)).toThrow(/제목 형식 위반.*머리표/);
    expect(() => validateOutline({ ...base, title: 'microsoft/Aion-1.0 정리' }, ids3)).toThrow(/저장소 경로/);
    expect(validateOutline({ ...base, title: '소형 모델 Aion을 읽어 보니' }, ids3).title).toBe('소형 모델 Aion을 읽어 보니');
  });
  it('카드가 2장 미만인 섹션은 만들지 않는다(전부 부족하면 남긴다)', () => {
    const o = validateOutline({ title: 'T', sections: [{ purpose: 'a', factIds: ['F1', 'F2'] }, { purpose: 'b', factIds: ['F3'] }] }, ids3);
    expect(o.sections.map((s) => s.purpose)).toEqual(['a']);
    const all = validateOutline({ title: 'T', sections: [{ purpose: 'a', factIds: ['F1'] }, { purpose: 'b', factIds: ['F3'] }] }, ids3);
    expect(all.sections).toHaveLength(2);
  });
  it('문서식 소제목(번호·마침표)은 버리고, role을 보존한다', () => {
    const o = validateOutline({ title: 'T', sections: [{ heading: '1. 모델 개요', role: 'Intro', purpose: 'p', factIds: ['F1', 'F2'] }, { heading: '설치는 이렇게 흘러간다', purpose: 'q', factIds: ['F3', 'F4'] }] }, ids3);
    expect(o.sections[0].heading).toBeUndefined();
    expect(o.sections[0].role).toBe('intro');
    expect(o.sections[1].heading).toBe('설치는 이렇게 흘러간다');
  });
  it('번들에 도메인이 2곳 이상인데 개요가 1곳 카드만 쓰면 OutlineError(2개 도메인 조건)', () => {
    const one = { title: 'T', sections: [{ purpose: 'a', factIds: ['F1', 'F2'] }] };
    expect(() => validateOutline(one, ids3, { domainOf })).toThrow(/서로 다른 출처/);
    const two = { title: 'T', sections: [{ purpose: 'a', factIds: ['F1', 'F2'] }, { purpose: 'b', factIds: ['F3', 'F4'] }] };
    expect(validateOutline(two, ids3, { domainOf }).sections).toHaveLength(2);
    // 번들 자체가 1곳뿐이면 요구하지 않는다(다른 단계에서 discarded 사유로 기록)
    expect(validateOutline(one, new Set(['F1', 'F2']), { domainOf }).sections).toHaveLength(1);
  });
  it('같은 카드를 여러 섹션에 배정하면 뒤 섹션에서 빼고(정리 의견 섹션만 재사용 가능), 모자라면 그 섹션을 버린다', () => {
    const o = validateOutline({ title: 'T', sections: [
      { purpose: 'a', factIds: ['F1', 'F2'] },
      { purpose: 'b', factIds: ['F2', 'F3', 'F4'] },
      { role: 'opinion', purpose: 'c', factIds: ['F1', 'F2'] },
      { purpose: 'd', factIds: ['F1', 'F3'] },
    ] }, ids3);
    expect(o.sections.map((s) => s.factIds)).toEqual([['F1', 'F2'], ['F3', 'F4'], ['F1', 'F2']]);
  });
  it('프롬프트: 서사 구성·도입·설치 사용 흐름·제목 규칙·2곳 출처 요구가 들어 있다', async () => {
    const llm = mockLlm(() => JSON.stringify(GOOD_OUTLINE));
    await generateOutline(makeBundle(), persona, { llm });
    const sysPrompt = llm.calls[0].messages[0].content;
    for (const phrase of ['도입', '설치·사용 흐름', '장단점·한계', '정리 의견', '2장 이상', '2곳 이상', '[Local LLM]', 'owner/repo', '용어는 처음 나올 때']) expect(sysPrompt).toContain(phrase);
  });
  it('제목 위반만이면 개요 재시도 없이 제목만 재생성한다(거절 사유가 재생성 프롬프트에 들어간다)', async () => {
    const llm = mockLlm((m) => (m[0].content.includes('제목만 다시 짓는') ? JSON.stringify({ title: '정리한 글' }) : JSON.stringify({ ...GOOD_OUTLINE, title: '[Local LLM] 정리' })));
    const o = await generateOutline(makeBundle(), persona, { llm });
    expect(o.title).toBe('정리한 글');
    expect(llm.calls).toHaveLength(2);
    expect(llm.calls[1].messages[1].content).toContain('제목 머리표');
  });
});

describe('개요 재설계: 블로그 구조·길이 불균형·페르소나 문체 (ai-social-human-voice)', () => {
  const ids4 = new Set(['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8']);
  const sec = (role: string, size: string, a: string, b: string) => ({ ...(role === 'intro' ? {} : { heading: `${role} 소제목` }), role, size, purpose: role, factIds: [a, b] });
  const base = [sec('intro', 'short', 'F1', 'F2'), sec('how', 'long', 'F3', 'F4'), sec('tradeoff', 'long', 'F5', 'F6'), sec('opinion', 'short', 'F7', 'F8')];

  it('구조: 첫 섹션 intro·tradeoff·opinion(마지막) 필수', () => {
    expect(validateOutline({ title: 'T', sections: base }, ids4, { requireStructure: true }).sections).toHaveLength(4);
    expect(() => validateOutline({ title: 'T', sections: [sec('concept', 'short', 'F1', 'F2'), ...base.slice(1)] }, ids4, { requireStructure: true })).toThrow(/intro/);
    expect(() => validateOutline({ title: 'T', sections: base.filter((s) => s.role !== 'tradeoff') }, ids4, { requireStructure: true })).toThrow(/tradeoff/);
    expect(() => validateOutline({ title: 'T', sections: base.filter((s) => s.role !== 'opinion') }, ids4, { requireStructure: true })).toThrow(/opinion/);
    expect(() => validateOutline({ title: 'T', sections: [base[0], base[3], base[1], base[2]] }, ids4, { requireStructure: true })).toThrow(/마지막/);
  });
  it('섹션 4개 이상이면 long·short가 섞여야 한다(길이가 고르면 거부)', () => {
    const flat = base.map((s) => ({ ...s, size: 'long' }));
    expect(() => validateOutline({ title: 'T', sections: flat }, ids4, { requireStructure: true })).toThrow(/고르지 않게/);
    expect(structureViolations([{ role: 'intro', size: 'long', purpose: '', factIds: [] }, { role: 'tradeoff', size: 'long', purpose: '', factIds: [] }, { role: 'opinion', size: 'long', purpose: '', factIds: [] }])).toEqual([]);
    expect(validateOutline({ title: 'T', sections: base }, ids4, { requireStructure: true }).sections.map((s) => s.size)).toEqual(['short', 'long', 'long', 'short']);
  });
  it('보고서형 제목("X: Y 분석")은 개요 검증에서 거부한다', () => {
    expect(() => validateOutline({ title: 'Reason Network: 에이전트 간 P2P 통신을 위한 메시징 레이어 분석', sections: base }, ids4)).toThrow(/보고서형/);
  });
  it('프롬프트: 페르소나 문체 프로필(전개 틀·소제목·제목 스타일)과 길이 불균형·보고서형 제목 금지가 들어 있다', async () => {
    const llm = mockLlm(() => JSON.stringify(GOOD_OUTLINE));
    await generateOutline(makeBundle(), { ...persona, id: 'gf-local' }, { llm });
    const sp = llm.calls[0].messages[0].content;
    for (const phrase of ['음슴체', '전개 틀', '소제목:', '개념 정의로 글을 시작하는 개요는 안 됩니다', 'size', '고르지 않게', 'X: Y 분석', '왜 이 글을 쓰나', '읽는 사람으로서의 진짜 경험']) expect(sp).toContain(phrase);
  });
  it('전개 틀은 프로필의 틀 중 주제 URL로 결정적으로 고른다(결과 개요에 기록)', async () => {
    const llm = mockLlm(() => JSON.stringify(GOOD_OUTLINE));
    const a = await generateOutline(makeBundle(), { ...persona, id: 'gf-local' }, { llm });
    const b = await generateOutline(makeBundle(), { ...persona, id: 'gf-local' }, { llm });
    expect(a.frame).toBe(b.frame);
    expect(['steps', 'review']).toContain(a.frame);
  });
  it('구조 위반 응답이면 피드백과 함께 다시 요청한다', async () => {
    let n = 0;
    // intro가 아닌 개념 섹션으로 시작(회복 불가 구조 위반 — tradeoff/opinion 누락·위치만이면 재시도 대신 구조 회복, outline-structure.test.ts)
    const llm = mockLlm(() => JSON.stringify(n++ === 0 ? { ...GOOD_OUTLINE, sections: [{ ...GOOD_OUTLINE.sections[0], role: 'concept', heading: '개념부터' }, ...GOOD_OUTLINE.sections.slice(1)] } : GOOD_OUTLINE));
    await generateOutline(makeBundle(), persona, { llm });
    expect(llm.calls[1].messages[1].content).toContain('블로그 구조 위반');
  });
});

describe('개요 제목만 위반 → 제목 재생성 (ai-social-title-recover)', () => {
  const BAD = '릴리스 노트와 공식 블로그를 따라가 본 메모';
  const isRegen = (m: { content: string }[]) => m[0].content.includes('제목만 다시 짓는');
  it('validateOutline: 나머지가 멀쩡하고 제목만 틀리면 OutlineTitleError(개요 보존)', () => {
    try {
      validateOutline({ ...GOOD_OUTLINE, title: BAD }, new Set(['F1', 'F2', 'F3']), { requireStructure: true });
      throw new Error('통과하면 안 됨');
    } catch (e: any) {
      expect(e).toBeInstanceOf(OutlineTitleError);
      expect(e.outline.sections).toHaveLength(3);
      expect(e.violations.join()).toContain('읽기형');
    }
  });
  it('첫 시도가 제목만 위반이면 남은 재시도 없이 바로 제목만 재생성한다(총 2호출)', async () => {
    const llm = mockLlm((m) => (isRegen(m) ? JSON.stringify({ title: 'Ollama 새 버전, 메모리 설정이 달라졌다' }) : JSON.stringify({ ...GOOD_OUTLINE, title: BAD })));
    const o = await generateOutline(makeBundle(), persona, { llm });
    expect(o.title).toBe('Ollama 새 버전, 메모리 설정이 달라졌다');
    expect(o.sections).toHaveLength(3);
    expect(llm.calls).toHaveLength(2);
    const regen = llm.calls[1].messages;
    expect(regen[1].content).toContain(BAD);
    expect(regen[1].content).toContain('읽기형');
  });
  it('재생성 제목도 위반이면 OutlineError(outline-failed로 폐기)', async () => {
    const llm = mockLlm((m) => (isRegen(m) ? JSON.stringify({ title: '문서를 읽고' }) : JSON.stringify({ ...GOOD_OUTLINE, title: BAD })));
    await expect(generateOutline(makeBundle(), persona, { llm })).rejects.toThrow(/재생성 후에도/);
    expect(llm.calls).toHaveLength(2);
  });
  it('다른 개요 위반이 섞이면 제목 재생성 없이 기존대로 실패', async () => {
    const llm = mockLlm(() => JSON.stringify({ title: BAD, sections: [{ purpose: 'p', factIds: ['F99'] }] }));
    await expect(generateOutline(makeBundle(), persona, { llm })).rejects.toThrow(OutlineError);
    expect(llm.calls).toHaveLength(3);
  });
  it('호출 예산이 없으면 재생성하지 않고 실패', async () => {
    const llm = mockLlm(() => JSON.stringify({ ...GOOD_OUTLINE, title: BAD }));
    await expect(generateOutline(makeBundle(), persona, { llm, callsLeft: () => 0 })).rejects.toThrow(/제목 형식 위반/);
    expect(llm.calls).toHaveLength(1);
  });
  it('2번째 시도가 제목만 위반이어도(1번째는 다른 위반) 그 개요를 살려 제목만 재생성한다', async () => {
    let n = 0;
    const llm = mockLlm((m) => {
      if (isRegen(m)) return JSON.stringify({ title: '새 버전에서 달라진 메모리 설정' });
      return n++ === 0 ? 'not json' : JSON.stringify({ ...GOOD_OUTLINE, title: BAD });
    });
    const o = await generateOutline(makeBundle(), persona, { llm });
    expect(o.title).toBe('새 버전에서 달라진 메모리 설정');
    expect(llm.calls).toHaveLength(3);
  });
  it('제목만 위반이어도 소제목 소실 로그를 남긴다', async () => {
    const logs: string[] = [];
    const noHeading = { ...GOOD_OUTLINE, title: BAD, sections: GOOD_OUTLINE.sections.map((s) => ({ ...s, ...(s.role === 'tradeoff' ? { heading: '1. 모델 개요' } : {}) })) };
    const llm = mockLlm((m) => (isRegen(m) ? JSON.stringify({ title: '새 버전에서 달라진 설정' }) : JSON.stringify(noHeading)));
    await generateOutline(makeBundle(), persona, { llm, log: (x) => logs.push(x) }).catch(() => undefined);
    expect(logs.some((l) => l.includes('소제목 없는 섹션') || l.includes('버려진 소제목'))).toBe(true);
  });
  it('마지막(3번째) 시도가 제목만 위반 + 소제목 소실이어도 그 개요로 제목만 재생성한다(총 4호출·소제목 로그)', async () => {
    const logs: string[] = [];
    const noTradeoff = { ...GOOD_OUTLINE, sections: GOOD_OUTLINE.sections.map((s) => (s.role === 'intro' ? { ...s, role: 'concept', heading: '개념부터' } : s)) }; // 회복 불가 구조 위반(첫 섹션이 intro 아님)
    const lastBad = { ...GOOD_OUTLINE, title: BAD, sections: GOOD_OUTLINE.sections.map((s) => (s.role === 'tradeoff' ? { ...s, heading: '1. 모델 개요' } : s)) };
    let n = 0;
    const llm = mockLlm((m) => {
      if (isRegen(m)) return JSON.stringify({ title: '새 버전에서 달라진 설정' });
      return JSON.stringify(n++ < 2 ? noTradeoff : lastBad);
    });
    const o = await generateOutline(makeBundle(), persona, { llm, log: (x) => logs.push(x) });
    expect(llm.calls).toHaveLength(4);
    expect(o.title).toBe('새 버전에서 달라진 설정');
    expect(o.sections).toHaveLength(3);
    expect(logs.some((l) => l.includes('소제목 없는 섹션 1개') && l.includes('1. 모델 개요'))).toBe(true);
  });
  it('재생성 응답이 title 키 없는 JSON이면 "재생성 응답 불량"으로 기록', async () => {
    const llm = mockLlm((m) => (isRegen(m) ? '{"titles":["가"]}' : JSON.stringify({ ...GOOD_OUTLINE, title: BAD })));
    await expect(generateOutline(makeBundle(), persona, { llm })).rejects.toThrow(/재생성 응답 불량/);
    expect(parseRegeneratedTitle('{"titles":["가"]}')).toBe('');
  });
  it('parseRegeneratedTitle: JSON·한 줄 텍스트·따옴표', () => {
    expect(parseRegeneratedTitle('{"title":"가 나 다"}')).toBe('가 나 다');
    expect(parseRegeneratedTitle('제목: "가 나 다"\n설명')).toBe('가 나 다');
  });
});

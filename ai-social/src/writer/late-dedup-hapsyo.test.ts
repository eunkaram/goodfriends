/** ai-social-late-dedup-hapsyo: 늦은 재진술 판정 적용·소제목 소실 원인 기록·읽기형 제목·병합 응답 파싱·절 예고 메타·음슴체 금지(합니다체 교정) */
import { describe, it, expect } from 'vitest';
import { anchoredRestatement, isReadingMetaTitle, titleViolations } from './quality.js';
import { mergedTextCollisions, cleanMergeText, headingGapsOf, isSectionAnnounceMeta, readMergedSentence, sectionRestatementCandidates, stripDanglingListLeads, verifyDraft } from './verify.js';
import { validateOutline, generateOutline } from './outline.js';
import { findRegisterMismatches, fixRegister, toHapsyo } from './register-fix.js';
import { parseSectionText, type Draft, type DraftSentence } from './write-types.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';

const S = (text: string, srcIds: string[] = [], cardIds: string[] = []): DraftSentence => ({ text, cardIds, ...(srcIds.length ? { srcIds } : {}) });

// ── (3) 읽기형 메타 제목 ──────────────────────────────────────────────
describe('(3) 출처를 읽은·따라간 행위를 내세운 메타 제목', () => {
  it('실측 제목은 거절하고, 출처 낱말 + 읽기 동사 + 메모/정리/후기/기록 꼴을 넓게 잡는다', () => {
    const real = 'llama.cpp v1.0.0 릴리스 노트와 공식 블로그를 따라가 본 메모';
    expect(isReadingMetaTitle(real)).toBe(true);
    expect(titleViolations(real).some((r) => r.includes('출처 읽기형'))).toBe(true);
    for (const t of ['릴리스 노트 훑어본 정리', 'README를 살펴본 후기', '공식 문서를 읽어 본 기록', '공식 블로그 글을 보고 정리한 노트 정리', '기사를 읽은 메모']) expect(isReadingMetaTitle(t), t).toBe(true);
  });
  it('정상 내용 제목·출처 낱말 없는 기록형 제목은 통과', () => {
    for (const t of ['MoE 캐시를 따라가 본 기록', 'llama.cpp v1.0.0, 시맨틱 버저닝과 MoE 캐시가 바꾸는 것', '릴리스 노트에서 달라진 점 메모', '로컬 LLM으로 노트 정리', 'llama.cpp v1.0.0을 읽다가 눈에 걸린 점']) {
      expect(isReadingMetaTitle(t), t).toBe(false);
      expect(titleViolations(t).some((r) => r.includes('출처 읽기형')), t).toBe(false);
    }
  });
});

// ── (1) 늦은 재진술 판정 적용 ──────────────────────────────────────────
describe('(1) 앵커 재진술 후보: 숫자 집합이 포함 관계이고 식별자를 2개 이상 되풀이하는 쌍', () => {
  const FULL = 'llama.cpp v1.0.0 릴리스 노트에 따르면, 이미지 및 오디오 코드가 mtmd 단일 컴포넌트로 통합되었고, llama.h에서 llama_set_warmup, 35개의 더 이상 사용되지 않는 함수, defrag_thold 및 --defrag-thold가 제거됨.';
  const SHORT = 'llama.h에서 llama_set_warmup과 35개의 지원 중단된 함수가 제거되어, 기존 애플리케이션은 수정이 필요함.';
  it('실측 "35개 함수 제거" 쌍은 후보(기존 2-gram·숫자 일치 기준으론 빠졌음)', () => {
    expect(anchoredRestatement(FULL, SHORT).candidate).toBe(true);
    const d: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S(FULL, ['S1']), S('다른 이야기를 하는 충분히 긴 문장입니다 여기에는 겹침이 없습니다.')], [S(SHORT)]] }] };
    const c = sectionRestatementCandidates(d);
    expect(c.some((x) => x.earlier.p === 0 && x.earlier.q === 0 && x.later.p === 1)).toBe(true);
  });
  it('숫자가 다르거나 식별자가 겹치지 않거나 부정 표지가 맞서면 후보가 아니다', () => {
    expect(anchoredRestatement(FULL, 'llama.h에서 llama_set_warmup과 36개의 지원 중단된 함수가 제거됨.').candidate).toBe(false);
    expect(anchoredRestatement('MoE 모델은 35개 함수를 지원함.', 'MoE 캐시는 35개 옵션을 설정함').candidate).toBe(false);
    expect(anchoredRestatement(FULL, 'llama.h에서 llama_set_warmup 함수가 제거되지 않았음, 35개의 함수가 남음.').candidate).toBe(false);
  });
});

const README = [
  '# Reason Network',
  '',
  'Every coding agent session shows up on the dashboard of every teammate.',
  '',
  'Performance of the cache offload depends on hardware and settings. The release notes publish no overall benchmark data.',
].join('\n');
const URL1 = 'https://github.com/example/reason-network';
function bundle(): ResearchBundle {
  return {
    category: 'local',
    topic: { title: 'Reason Network', url: URL1, sourceId: 'github:example/reason-network', publishedAt: null },
    sources: [
      { url: URL1, title: 'Reason Network README', text: README, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'github:example/reason-network' },
      { url: 'https://blog.example/agents', title: 'Agents blog', text: 'Setup takes one line in a terminal.', images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'rss:blog' },
    ],
    facts: [
      { claim: '세션이 보인다', quote: 'Every coding agent session shows up on the dashboard of every teammate.', url: URL1, sourceTitle: 'Reason Network README', publishedAt: null },
      { claim: '성능은 하드웨어에 의존', quote: 'Performance of the cache offload depends on hardware and settings.', url: URL1, sourceTitle: 'Reason Network README', publishedAt: null },
      { claim: '설치는 한 줄', quote: 'Setup takes one line in a terminal.', url: 'https://blog.example/agents', sourceTitle: 'Agents blog', publishedAt: null },
    ],
  };
}
const DEF = '모든 팀원의 코딩 에이전트 세션이 대시보드에 보입니다.';
const A = '캐시 오프로드 성능은 하드웨어와 설정에 의존합니다.';
const B = '캐시 오프로드 성능은 하드웨어와 설정에 따라 결과가 달라질 수 있습니다.';
const MERGED = '캐시 오프로드 성능은 하드웨어와 설정에 의존하며 결과가 달라질 수 있습니다.';
const UNRELATED = '설치는 터미널 한 줄이면 됩니다.';
const OPINION = '솔직히 이 의존 구조는 직접 확인해 봐야겠다는 생각이 듭니다.';
const OPINION2 = '제 생각엔 팀에서 써 볼 만한지는 직접 확인한 뒤에 판단해야 합니다.';
const QUOTES: Record<string, { quote: string; sourceId: string }> = {
  [DEF]: { quote: 'Every coding agent session shows up on the dashboard of every teammate.', sourceId: 'S1' },
  [A]: { quote: 'Performance of the cache offload depends on hardware and settings.', sourceId: 'S1' },
  [B]: { quote: 'Performance of the cache offload depends on hardware and settings.', sourceId: 'S1' },
  [MERGED]: { quote: 'Performance of the cache offload depends on hardware and settings.', sourceId: 'S1' },
  [UNRELATED]: { quote: 'Setup takes one line in a terminal.', sourceId: 'S2' },
};
function lateDraft(): Draft {
  return {
    title: 'Reason Network를 읽다가',
    sections: [
      { role: 'intro', factIds: ['F1'], paragraphs: [[S(DEF, ['S1'])]] },
      { role: 'concept', heading: '캐시 오프로드와 하드웨어', factIds: ['F2'], paragraphs: [[S(A, ['S1']), S(UNRELATED, ['S2'])], [S(B, ['S1'])]] },
      { role: 'tradeoff', heading: '걸리는 점', factIds: ['F1'], paragraphs: [[S(OPINION)]] },
      { role: 'opinion', heading: '내 생각', factIds: ['F1'], paragraphs: [[S(OPINION2)]] },
    ],
  };
}
function llmFor(o: { judge: (m: any) => string; merger?: (m: any) => string; flagWhenMerged?: string[] }) {
  return mockLlm((m) => {
    if (sys(m).includes('있는지 확인하고 없으면 쓰는 중')) return JSON.stringify({ hasDefinition: true });
    if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
      const body = usr(m);
      return JSON.stringify({ reviews: lines.map((l) => {
        const text = l[4].trim();
        // 병합문이 들어 있는 재평가에서만 flagWhenMerged 문장을 distorted로 판정(병합과 무관한 기존 문장의 리뷰어 흔들림 흉내)
        const flag = body.includes(MERGED) && (o.flagWhenMerged ?? []).includes(text);
        return { i: Number(l[1]), sentence: text, verdict: flag ? 'distorted' : 'supported', noNewClaim: true, factual: l[3] !== '없음', cardIds: [], note: flag ? '흔들림' : 'n', ...(QUOTES[text] ?? {}) };
      }) });
    }
    if (sys(m).includes('하나로 병합하는 중')) return (o.merger ?? (() => 'nope'))(m);
    if (sys(m).includes('이어 쓰는 중')) return JSON.stringify({ action: 'rewrite', text: '' });
    if (sys(m).includes('절 단위 편집')) {
      const paras = usr(m).split('<문단목록>\n')[1].split('\n</문단목록>')[0].split(/^문단\d+:\n/m).filter((x) => x.trim());
      return JSON.stringify({ paragraphs: paras.map((p) => p.split('\n').filter(Boolean).map((l) => l.replace(/^\d+\. /, ''))) });
    }
    if (sys(m).includes('재진술 검수자')) return o.judge(m);
    if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
    return undefined;
  });
}
const judgeB = (action: string) => (m: any) => {
  const lines = [...usr(m).matchAll(/^(\d+)\.\nA: (.*)\nB: (.*)$/gm)];
  return JSON.stringify({ results: lines.map((l) => ({ id: Number(l[1]), action: l[3].startsWith('캐시 오프로드 성능은 하드웨어와 설정에 따라') ? action : 'keep' })) });
};
const flat = (d: Draft) => d.sections.flatMap((s) => s.paragraphs.flat().map((x) => x.text));
const run = (d: Draft, l: ReturnType<typeof llmFor>) => verifyDraft(bundle(), d, persona, { llm: l, style: null });

describe('(1) 재진술 판정 결과가 본문에 반영되고 기록에 outcome이 남는다', () => {
  it('delete→병합 전환(내용어 손실) 뒤 병합문이 통과하면 두 문장이 하나로 합쳐진다. 병합과 무관한 기존 문장의 위반은 되돌림 사유가 아니다', async () => {
    const l = llmFor({ judge: judgeB('delete'), merger: () => JSON.stringify({ action: 'rewrite', text: `${MERGED} [S1]` }), flagWhenMerged: [UNRELATED] });
    const r = await run(lateDraft(), l);
    expect(r.status).toBe('passed');
    const out = flat(r.draft);
    expect(out).toContain(MERGED);
    expect(out).not.toContain(A);
    expect(out).not.toContain(B);
    const j = r.review.dedupTrace!.restate!.judged!.find((x) => x.later === B)!;
    expect(j.verdict).toBe('delete');
    expect(j.outcome).toBe('merged');
    expect(j.why).toContain('삭제→병합'); // 왜 삭제가 병합으로 바뀌었는지 기록
    expect(r.review.dedupTrace!.merges.some((x) => x.stage === 'section' && x.result === 'reverted')).toBe(false);
  });
  it('병합문 자체가 재평가 위반이면 되돌리고, 기록에 outcome=reverted와 위반 사유(문장·사유)가 남는다', async () => {
    const l = llmFor({ judge: judgeB('merge'), merger: () => JSON.stringify({ action: 'rewrite', text: `${MERGED} [S1]` }), flagWhenMerged: [MERGED] });
    const r = await run(lateDraft(), l);
    const out = flat(r.draft);
    expect(out).toEqual(expect.arrayContaining([A, B]));
    expect(out).not.toContain(MERGED);
    const j = r.review.dedupTrace!.restate!.judged!.find((x) => x.later === B)!;
    expect(j.outcome).toBe('reverted');
    expect(j.why).toContain('distorted');
    expect(j.why).toContain('캐시 오프로드');
    expect(r.review.dedupTrace!.merges.find((x) => x.result === 'reverted')?.reason).toContain('distorted');
  });
  it('병합 응답을 받지 못하면 outcome=merge-rejected이고 원 문장을 유지한다', async () => {
    const rej = await run(lateDraft(), llmFor({ judge: judgeB('merge'), merger: () => 'nope' }));
    const j = rej.review.dedupTrace!.restate!.judged!.find((x) => x.later === B)!;
    expect(j.outcome).toBe('merge-rejected');
    expect(flat(rej.draft)).toEqual(expect.arrayContaining([A, B]));
  });
  it('keep 판정은 outcome=none', async () => {
    const r = await run(lateDraft(), llmFor({ judge: judgeB('keep') }));
    expect(r.review.dedupTrace!.restate!.judged!.find((x) => x.later === B)!.outcome).toBe('none');
  });
});

// ── (2) 소제목 소실 ───────────────────────────────────────────────────
describe('(2) 소제목: 도입 외 절은 소제목이 있어야 하고 사라지면 원인이 기록된다', () => {
  const ids = new Set(['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8']);
  const sec = (role: string, size: string, a: string, b: string, heading?: string) => ({ ...(heading ? { heading } : {}), role, size, purpose: role, factIds: [a, b] });
  const withHeadings = [sec('intro', 'short', 'F1', 'F2'), sec('concept', 'long', 'F3', 'F4', '1단계: 버전 규칙과 API 안정성'), sec('tradeoff', 'long', 'F5', 'F6', '걸리는 점은 이 정도'), sec('opinion', 'short', 'F7', 'F8', '읽고 난 내 생각')];
  it('N단계 접두는 떼되 소제목 자체는 남긴다(개요 단계)', () => {
    const o = validateOutline({ title: 'T', sections: withHeadings }, ids, { requireStructure: true });
    expect(o.sections.map((s) => s.heading)).toEqual([undefined, '버전 규칙과 API 안정성', '걸리는 점은 이 정도', '읽고 난 내 생각']);
  });
  it('소제목이 하나도 없는 개요는 구조 위반으로 거절하고, 버려진 소제목의 사유를 오류 메시지에 담는다', () => {
    const none = withHeadings.map((s) => ({ ...s, heading: undefined }));
    expect(() => validateOutline({ title: 'T', sections: none }, ids, { requireStructure: true })).toThrow(/모든 섹션에 heading/);
    const dropped = withHeadings.map((s, i) => (i === 2 ? { ...s, heading: '정리' } : s)); // 틀 이름 소제목은 버려진다
    expect(() => validateOutline({ title: 'T', sections: dropped }, ids, { requireStructure: true })).toThrow(/버려진 소제목: "정리"/);
  });
  it('마지막 시도(allowMissingHeadings)는 소제목 없이도 통과하고, 버려진 소제목이 outline.headingDrops에 남는다', () => {
    const dropped = withHeadings.map((s, i) => (i === 2 ? { ...s, heading: '결론' } : s));
    const o = validateOutline({ title: 'T', sections: dropped }, ids, { requireStructure: true, allowMissingHeadings: true });
    expect(o.sections[2].heading).toBeUndefined();
    expect(o.headingDrops).toEqual([{ text: '결론', reason: expect.stringContaining('역할·틀 이름') }]);
  });
  it('generateOutline: 소제목 없는 응답은 피드백과 함께 다시 요청하고, 3번째 시도에는 허용하며 원인을 로그로 남긴다', async () => {
    const none = JSON.stringify({ title: '읽다가 걸린 소식', angle: 'a', lengthHint: 'short', sections: [
      { role: 'intro', size: 'short', purpose: 'p', factIds: ['F1', 'F2'] },
      { role: 'tradeoff', size: 'long', purpose: 'p', factIds: ['F3'] },
      { role: 'opinion', size: 'short', purpose: 'p', factIds: ['F1', 'F3'] },
    ] });
    const llm = mockLlm(() => none);
    const logs: string[] = [];
    const o = await generateOutline(makeBundle(), persona, { llm, log: (x: string) => logs.push(x) } as any);
    expect(llm.calls).toHaveLength(3);
    expect(llm.calls[1].messages[1].content).toContain('heading(소제목)');
    expect(o.sections.every((s) => !s.heading)).toBe(true);
    expect(logs.some((x) => x.includes('소제목 없는 섹션 2개'))).toBe(true);
  });
  it('개요 프롬프트는 도입 외 섹션의 heading을 필수로 지시한다(스키마 예시도 "(선택)"이 아님)', async () => {
    const llm = mockLlm(() => 'bad');
    await generateOutline(makeBundle(), persona, { llm }).catch(() => undefined);
    const sp = llm.calls[0].messages[0].content;
    expect(sp).toContain('heading을 반드시 씁니다');
    expect(sp).not.toContain('"heading":"(선택)"');
  });
  it('headingGapsOf: 입력 초안부터 없었는지 / 검증에서 지워졌는지 구분해 기록', () => {
    const mk = (hs: (string | undefined)[]): Draft => ({ title: 't', sections: [{ role: 'intro', factIds: [], paragraphs: [[S('a')]] }, ...hs.map((h) => ({ role: 'concept', ...(h ? { heading: h } : {}), factIds: [], paragraphs: [[S('b')]] }))] });
    expect(headingGapsOf(mk([undefined, undefined]), mk([undefined, undefined]))[0]).toContain('입력 초안에 소제목이 이미 없었음');
    expect(headingGapsOf(mk(['가', '나']), mk(['가', undefined]))[0]).toContain('검증 단계에서 소제목 1개 삭제');
    expect(headingGapsOf(mk(['가', '나']), mk(['가', '나']))).toEqual([]);
  });
  it('verifyDraft: 입력 초안에 소제목이 없으면 review.headingGaps에 원인이 남고, 소제목이 있으면 그대로 유지된다', async () => {
    const bare = lateDraft();
    for (const s of bare.sections) delete (s as any).heading;
    const r = await run(bare, llmFor({ judge: judgeB('keep') }));
    expect(r.review.headingGaps?.[0]).toContain('입력 초안에 소제목이 이미 없었음');
    const ok = await run(lateDraft(), llmFor({ judge: judgeB('keep') }));
    expect(ok.review.headingGaps).toBeUndefined();
    expect(ok.draft.sections.filter((s) => s.heading).map((s) => s.heading)).toEqual(['캐시 오프로드와 하드웨어', '걸리는 점', '내 생각']);
  });
});

// ── (4) 병합 응답 파싱 ────────────────────────────────────────────────
describe('(4) 편집자 병합 응답 파싱: 따옴표·번호·코드펜스·두 문장', () => {
  const T = 'Hugging Face 액세스 토큰은 기본적으로 huggingface.co로만 전송되며 임의의 모델 다운로드 주소로는 자동 전송되지 않음';
  const parse = (t: string) => parseSectionText(t, new Set(['F31']), { allowedSources: new Set(['S1']) }).flat();
  it('cleanMergeText: 코드펜스·감싼 따옴표·번호·머리말을 벗긴다', () => {
    expect(cleanMergeText('```\n' + T + ' [F31]\n```')).toBe(T + ' [F31]');
    expect(cleanMergeText(`"${T} [F31]"`)).toBe(T + ' [F31]');
    expect(cleanMergeText(`“${T} [F31]”`)).toBe(T + ' [F31]');
    expect(cleanMergeText(`1. ${T} [F31]`)).toBe(T + ' [F31]');
    expect(cleanMergeText(`- ${T} [F31]`)).toBe(T + ' [F31]');
    expect(cleanMergeText(`병합문: ${T} [F31]`)).toBe(T + ' [F31]');
  });
  it('변형 응답도 한 문장으로 읽는다', () => {
    for (const raw of [`"${T}. [F31]"`, `1. ${T}. [F31]`, '```\n' + T + '. [F31]\n```']) {
      const r = readMergedSentence(raw, parse, ['F31']);
      expect(r.sentence?.text, raw).toContain('Hugging Face 액세스 토큰');
      expect(r.sentence?.cardIds).toEqual(['F31']);
      expect(r.multi).toBe(false);
    }
  });
  it('두 문장으로 답하면 첫 문장이 표식 합집합을 가질 때만 첫 문장을 채택, 아니면 multi=true(재요청 신호)', () => {
    const two = `${T}. [F31] 액세스 토큰은 huggingface.co로만 전송됨. [F31]`;
    const ok = readMergedSentence(two, parse, ['F31']);
    expect(ok.sentence?.text).toContain('Hugging Face');
    expect(ok.adoptedFirst).toBe(true);
    const lacking = readMergedSentence(`${T}. 다른 주소는 수동으로 설정해야 함. [F31]`, parse, ['F31']);
    expect(lacking.sentence).toBeNull();
    expect(lacking.multi).toBe(true);
    expect(readMergedSentence('', parse, []).sentence).toBeNull();
  });
});

describe('(1) 회차 3: 병합문이 병합 대상이 아닌 기존 문장과 같은 텍스트면 중복 생성', () => {
  it('mergedTextCollisions: 대상 아닌 기존 문장과 같으면 걸리고, 대상(keeper) 문장과 같거나 새 텍스트면 안 걸린다', () => {
    const d: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S(A, ['S1']), S(B, ['S1']), S(UNRELATED, ['S2'])]] }] };
    expect(mergedTextCollisions(d, [{ members: [A, B], merged: `${UNRELATED} [S1]` }])).toEqual([UNRELATED]);
    expect(mergedTextCollisions(d, [{ members: [A, B], merged: `${MERGED} [S1]` }])).toEqual([]);
    expect(mergedTextCollisions(d, [{ members: [A, B], merged: `${A} [S1]` }])).toEqual([]); // 대상 자신과 같은 것은 별도 검사(위반 되돌림)
  });
});

describe('(4) 회차 2: 2문장 병합 응답의 내용 소실 방지', () => {
  const parse = (t: string) => parseSectionText(t, new Set(['F1']), { allowedSources: new Set(['S1']) }).flat();
  it('표식이 없어 requiredMarks가 비어도 둘째 문장의 내용어가 첫 문장에 없으면 채택하지 않는다(multi)', () => {
    const reply = '자주 쓰는 전문가는 우선 GPU 메모리에 올립니다. 나머지 전문가는 시스템 메모리로 넘깁니다.';
    const r = readMergedSentence(reply, parse, []);
    expect(r.sentence).toBeNull();
    expect(r.multi).toBe(true);
  });
  it('둘째 문장의 내용어가 첫 문장에 모두 있으면(표식도 충족) 첫 문장 채택', () => {
    const r = readMergedSentence('자주 쓰는 전문가는 GPU 메모리에 올립니다. 전문가는 GPU 메모리에 올립니다.', parse, []);
    expect(r.adoptedFirst).toBe(true);
  });
});

// ── (5) 절 예고 메타 ──────────────────────────────────────────────────
describe('(5) 절 예고 메타("~를 짚어봄") 기계 판정·삭제', () => {
  it('실측 문장과 변형은 메타, 사실을 담은 문장은 아니다', () => {
    for (const t of ['llama-server의 보안 강화 및 새로운 기능 사용법을 짚어봄.', 'llama-server의 보안 강화 및 새로운 기능 사용법을 짚어봅니다.', '서버 설정을 알아봄.', '캐시 구조를 살펴봄.', '변경 사항을 정리함.', '변경 사항을 정리합니다.']) expect(isSectionAnnounceMeta(t), t).toBe(true);
    for (const t of [
      'llama-server가 35개 옵션을 짚어봄.', // 숫자
      '보안 강화로 추가된 옵션 사용법을 정리함.', // 관형절
      '서버는 옵션을 정리함.', // 주어-서술
      '이 옵션은 필요 없다는 점을 짚어봄.', // 절
      '옵션을 짚어보고 설치했습니다.',
      '`--flag`를 알아봄.', // 코드
      'MoE 캐시는 CPU로 넘길 수 있음.',
    ]) expect(isSectionAnnounceMeta(t), t).toBe(false);
  });
  const mk = (): Draft => ({ title: 't', sections: [
    { role: 'concept', factIds: [], paragraphs: [[S('llama-server의 보안 강화 및 새로운 기능 사용법을 짚어봄.'), S('API 키 없이 접근 가능한 서버에서 도구를 실행하려면 명시적 옵트인이 필요합니다.', ['S1'])]] },
    { role: 'opinion', factIds: [], paragraphs: [[S('제 생각엔 한 번 확인해 봐야 합니다.')]] },
  ] });
  it('stripDanglingListLeads: 예고 메타 문장만 지우고 내용 문장은 유지한다', () => {
    const d = mk();
    const removed = stripDanglingListLeads(d);
    expect(removed).toEqual(['llama-server의 보안 강화 및 새로운 기능 사용법을 짚어봄.']);
    expect(d.sections[0].paragraphs[0].map((x) => x.text)).toEqual(['API 키 없이 접근 가능한 서버에서 도구를 실행하려면 명시적 옵트인이 필요합니다.']);
    expect(d.sections[0].paragraphs[0][0].orphaned).toBe(true);
  });
  it('바로 뒤가 명령 줄이면 유지, 근거 표식이 있는 문장·절이 비는 경우·tradeoff의 마지막 voice 문장도 유지(역할 보호)', () => {
    const d: Draft = { title: 't', sections: [{ role: 'usage', factIds: [], paragraphs: [[S('서버 설치 방법을 짚어봄.'), { text: '$ brew install foo', cardIds: [], code: true }]] }] };
    expect(stripDanglingListLeads(d)).toEqual([]);
    const marked: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S('서버 사용법을 짚어봄.', ['S1']), S('다른 문장입니다.')]] }] };
    expect(stripDanglingListLeads(marked)).toEqual([]);
    const only: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S('서버 사용법을 짚어봄.')]] }] };
    expect(stripDanglingListLeads(only)).toEqual([]);
    const lastVoice: Draft = { title: 't', sections: [{ role: 'tradeoff', factIds: [], paragraphs: [[S('서버 한계를 짚어봄.'), S('수치가 있는 사실입니다.', ['S1'])]] }] };
    expect(stripDanglingListLeads(lastVoice)).toEqual([]);
  });
});

// ── (6) 음슴체 금지·합니다체 교정 ──────────────────────────────────────
describe('(6) 합니다체 기준 말투 교정', () => {
  it.each([
    ['공식 호환성 계약을 제공함.', '공식 호환성 계약을 제공합니다.'],
    ['이 라이브러리는 C/C++ 기반임.', '이 라이브러리는 C/C++ 기반입니다.'],
    ['제약이 있음.', '제약이 있습니다.'],
    ['인증이 없음.', '인증이 없습니다.'],
    ['호출은 취소됨.', '호출은 취소됩니다.'],
    ['함수가 제거됐음.', '함수가 제거됐습니다.'],
    ['v1.0.0을 릴리스했음.', 'v1.0.0을 릴리스했습니다.'],
    ['수정이 필요함.', '수정이 필요합니다.'],
    ['속도 향상이 보장되는 건 아닌 듯함.', '속도 향상이 보장되는 건 아닌 듯합니다.'],
    ['이 점이 아쉬움.', '이 점이 아쉽습니다.'],
    ['이전과 같음.', '이전과 같습니다.'],
    ['함수가 제거된다.', '함수가 제거됩니다.'],
    ['옵션을 제공한다.', '옵션을 제공합니다.'],
    ['제약이 있다.', '제약이 있습니다.'],
    ['이렇게 설정해야 함.', '이렇게 설정해야 합니다.'],
    ['인증이 필요하지 않음.', '인증이 필요하지 않습니다.'],
  ])('toHapsyo %s', (a, b) => expect(toHapsyo(a)).toBe(b));
  it('명사로 끝난 문장·어간 판별이 필요한 형태·허용 목록 밖은 변환하지 않는다(→ LLM 경로)', () => {
    for (const t of ['지원 대상은 모든 게임', '기본값은 포함', '개선된 프레임', '이것저것 봄.', '길이가 늘어남', '인 듯', '이 모델은 오픈소스다.', '받은편지함.', '새 메일함', '서랍함.', '기본 저장함']) expect(toHapsyo(t), t).toBeNull();
  });
  const doc = (): Draft => ({ title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[
    S('릴리스 노트에 따르면 함수가 제거됨.', [], ['F1']),
    S('이 라이브러리는 C/C++ 기반입니다.'),
    S('수정이 필요함.'),
    S('호출은 취소된다.'),
    { text: '$ some-tool --help', cardIds: [], code: true },
    S('옵션이 더 있을까요?'),
  ]] }] });
  it('합니다체 페르소나 글: ~함/~임/~다 끝맺음을 LLM 없이 합니다체로(표식 불변), 합니다체·질문·명령 줄은 그대로', async () => {
    const d = doc();
    const noLlm = { llm: { chat: async () => { throw new Error('호출되면 안 됨'); } } } as any;
    expect(findRegisterMismatches(d, 'hapsyo').map((t) => t.text)).toEqual(['릴리스 노트에 따르면 함수가 제거됨.', '수정이 필요함.', '호출은 취소된다.']);
    const r = await fixRegister(d, 'hapsyo', noLlm);
    expect(r.calls).toBe(0);
    expect(r.fixed.map((f) => f.how)).toEqual(['machine', 'machine', 'machine']);
    expect(d.sections[0].paragraphs[0].map((x) => x.text)).toEqual([
      '릴리스 노트에 따르면 함수가 제거됩니다.', '이 라이브러리는 C/C++ 기반입니다.', '수정이 필요합니다.', '호출은 취소됩니다.', '$ some-tool --help', '옵션이 더 있을까요?',
    ]);
    expect(d.sections[0].paragraphs[0][0].cardIds).toEqual(['F1']);
  });
  it('기계 변환이 안 되는 음슴체 문장은 LLM 1회로 끝맺음만 고치고, 다른 부분이 바뀌면 거절한다', async () => {
    const d: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S('이것저것 봄.'), S('길이가 늘어난다.')]] }] };
    const llm = { chat: async () => JSON.stringify({ fixes: [{ n: 1, text: '이것저것 봅니다.' }, { n: 2, text: '길이가 크게 늘어납니다.' }] }) };
    const r = await fixRegister(d, 'hapsyo', { llm } as any);
    expect(r.calls).toBe(1);
    expect(d.sections[0].paragraphs[0].map((x) => x.text)).toEqual(['이것저것 봅니다.', '길이가 늘어난다.']);
    expect(r.kept[0].reason).toContain('검사 실패');
  });
});

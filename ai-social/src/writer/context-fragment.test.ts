/** ai-social-context-fragment: 산문 속 명령 조각 · 전제 잃은 대조 문장 · 지시 대상 잃은 문장 (vllm 0.34 실측 문장 그대로) */
import { describe, it, expect } from 'vitest';
import { commandFragmentOf, findLostReferents, findPremiseLost, referentUnresolved, splitCommandFragments } from './context-fragment.js';
import { ReasoningTruncatedError } from '../llm/thinking.js';
import { REFERENT_REPAIR_NOTE, repairContextLost, repairOrphans, verifyDraft } from './verify.js';
import { buildCardRefs, type Draft, type DraftSentence } from './write-types.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';

const S = (text: string, cardIds: string[] = [], srcIds: string[] = [], code = false): DraftSentence => ({ text, cardIds, ...(srcIds.length ? { srcIds } : {}), ...(code ? { code: true } : {}) });

// ── 실측 문장 ──
const INSTALL = 'vLLM 0.34.0은 Apache 2.0 라이선스로 PyPI에서 제공됩니다.';
const FRAG = 'pip install -U vllm.';
const PIN_LEAD = '특정 버전 고정 시에는 아래 명령을 사용합니다.';
const PIN_CMD = '$ python -m pip install "vllm==0.34.0"';
const DEDICATED = '전용 추론 GPU에서는 데스크톱 그래픽 카드가 데스크톱을 구동할 때 발생하는 메모리 가변성을 피할 수 있습니다.';
const PREV1 = 'vLLM에서 --gpu-memory-utilization 0.92를 명시적으로 설정하면 예산이 92%로 제한된 상태에서 측정된 그래프 메모리를 차감합니다.';
const PREV2 = '그 결과 캐시 크기가 이전보다 0.6%에서 3.7% 더 작아질 수 있으며, 시작 단계에서 경고 메시지가 출력됩니다.';
const B2 = '--block-size 기본값이 16에서 64로 변경되었습니다.';
const B3 = '16 토큰 블록 크기에서는 같은 프롬프트에서 32 토큰을 재사용할 수 있습니다.';
const P1 = '특히 64 토큰 기본 블록 사이즈에서는 40 토큰 시스템 프롬프트처럼 짧은 공유 접두어가 재사용되지 않는 문제가 있습니다.';

describe('commandFragmentOf', () => {
  it('실측 조각과 명령 문장을 명령 문자열로 돌려준다', () => {
    expect(commandFragmentOf(FRAG)).toBe('pip install -U vllm');
    expect(commandFragmentOf('pip install -U vllm [S1]')).toBe('pip install -U vllm');
    expect(commandFragmentOf('python -m pip install "vllm==0.34.0".')).toBe('python -m pip install "vllm==0.34.0"');
    expect(commandFragmentOf('docker pull vllm/vllm-openai:v0.34.0')).toBe('docker pull vllm/vllm-openai:v0.34.0');
  });
  it('정상 문장은 명령 조각이 아니다(한국어 서술·영어 산문·명령어 이름만 나온 문장)', () => {
    expect(commandFragmentOf(INSTALL)).toBeNull();
    expect(commandFragmentOf('pip install -U vllm으로 설치합니다.')).toBeNull();
    expect(commandFragmentOf('pip로 설치할 수 있습니다.')).toBeNull();
    expect(commandFragmentOf('docker is great for deployment')).toBeNull();
    expect(commandFragmentOf('Docker 이미지 pull 명령은 이렇습니다.')).toBeNull();
    expect(commandFragmentOf(PREV1)).toBeNull();
  });
});

describe('splitCommandFragments', () => {
  const draft = (extra: DraftSentence[] = []): Draft => ({
    title: 't',
    sections: [{ role: 'concept', heading: '설치', factIds: ['F1'], paragraphs: [[S(INSTALL, [], ['S1']), S(FRAG, [], ['S1']), S(PIN_LEAD)], [S(PIN_CMD, [], ['S1'], true)], ...extra.map((x) => [x])] }],
  });
  it('근거 원문의 명령과 같으면 `$ ` 코드 줄로 분리한다(앞뒤 산문은 다른 문단)', () => {
    const d = draft();
    d.sections[0].paragraphs[1] = [S('$ docker pull x', [], ['S1'], true)];
    const fx = splitCommandFragments(d, () => true);
    expect(fx).toEqual([{ before: FRAG, action: 'code', after: '$ pip install -U vllm', reason: expect.any(String) }]);
    const flat = d.sections[0].paragraphs.map((p) => p.map((x) => `${x.code ? '[code]' : ''}${x.text}`));
    expect(flat).toEqual([[INSTALL], ['[code]$ pip install -U vllm'], [PIN_LEAD], ['[code]$ docker pull x']]);
    expect(d.sections[0].paragraphs[1][0].srcIds).toEqual(['S1']);
  });
  it('같은 명령이 이미 코드 줄이면 삭제한다(더 긴 명령에 포함돼도)', () => {
    const d = draft();
    d.sections[0].paragraphs[1] = [S('$ python -m pip install -U vllm', [], ['S1'], true)];
    const fx = splitCommandFragments(d, () => true);
    expect(fx).toEqual([{ before: FRAG, action: 'removed', reason: '같은 명령이 이미 코드 줄로 있음' }]);
    expect(d.sections[0].paragraphs.flat().map((x) => x.text)).toEqual([INSTALL, PIN_LEAD, '$ python -m pip install -U vllm']);
  });
  it('실측: 근거 원문에 없는 명령 조각은 코드 줄로 만들지 않고 삭제한다(앞뒤 문장·기존 코드 줄은 그대로)', () => {
    const d = draft();
    const fx = splitCommandFragments(d, () => false);
    expect(fx.map((x) => x.action)).toEqual(['removed']);
    expect(d.sections[0].paragraphs.flat().map((x) => x.text)).toEqual([INSTALL, PIN_LEAD, PIN_CMD]);
  });
  it('정상 글(명령 조각 없음)은 아무것도 바꾸지 않는다', () => {
    const d = draft();
    d.sections[0].paragraphs[0].splice(1, 1);
    const before = JSON.stringify(d);
    expect(splitCommandFragments(d, () => true)).toEqual([]);
    expect(JSON.stringify(d)).toBe(before);
  });
  it('절에 산문이 그 조각 하나뿐이어도 처리한다: 근거 있으면 코드 줄만 남는 절, 없으면 빈 절(호출부가 걷음)', () => {
    const mk = (): Draft => ({ title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S(FRAG)]] }] });
    const a = mk();
    expect(splitCommandFragments(a, () => true).map((x) => x.action)).toEqual(['code']);
    expect(a.sections[0].paragraphs).toEqual([[{ text: '$ pip install -U vllm', cardIds: [], code: true }]]);
    const b = mk();
    expect(splitCommandFragments(b, () => false).map((x) => x.action)).toEqual(['removed']);
    expect(b.sections[0].paragraphs).toEqual([]);
  });
  it('#4 영어 산문은 명령 조각이 아니다(git clone the repository into …), 명령은 그대로 통과', () => {
    expect(commandFragmentOf('git clone the repository into the target directory')).toBeNull();
    expect(commandFragmentOf('docker run the image to start the server')).toBeNull();
    expect(commandFragmentOf('git clone https://github.com/vllm-project/vllm.git')).toBe('git clone https://github.com/vllm-project/vllm.git');
    expect(commandFragmentOf('docker run --rm -it ubuntu bash -c "echo a to b"')).toBe('docker run --rm -it ubuntu bash -c "echo a to b"');
  });
});

describe('findPremiseLost', () => {
  const sec = (sents: string[]): Draft => ({ title: 't', sections: [{ role: 'concept', heading: '문제 1', factIds: ['F1'], paragraphs: [sents.map((t) => S(t))] }] });
  it('실측: 전제(데스크톱을 구동하는 GPU) 없이 남은 "전용 추론 GPU에서는 …를 피할 수 있습니다"를 찾는다', () => {
    const f = findPremiseLost(sec([PREV1, PREV2, DEDICATED]));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ s: 0, p: 0, q: 2 });
    expect(findPremiseLost(sec([PREV1, PREV2, '전용 추론 GPU에서는 이러한 변동성을 피할 수 있습니다.'])).length).toBe(1);
  });
  it('앞 문장이 전제를 말하면 걸리지 않는다', () => {
    expect(findPremiseLost(sec([PREV1, '데스크톱을 구동하는 GPU는 워밍업 중 가용 메모리가 줄어들어 캐시가 작아질 수 있습니다.', DEDICATED]))).toEqual([]);
    expect(findPremiseLost(sec(['메모리 변동성이 커질 수 있습니다.', '전용 추론 GPU에서는 이러한 변동성을 피할 수 있습니다.']))).toEqual([]);
  });
  it('#5 전제가 앞 절(바로 앞 절 포함)에 있으면 후보가 아니다', () => {
    const d: Draft = { title: 't', sections: [
      { role: 'concept', heading: '문제 1', factIds: [], paragraphs: [[S('데스크톱을 실행하는 GPU는 워밍업 중 가용 메모리가 줄어들어 캐시가 작아질 수 있습니다.')]] },
      { role: 'concept', heading: '문제 2', factIds: [], paragraphs: [[S(DEDICATED)]] },
    ] };
    expect(findPremiseLost(d)).toEqual([]);
    d.sections[0].paragraphs = [[S(PREV1)]];
    expect(findPremiseLost(d)).toHaveLength(1);
  });
  it('정상 문장은 영향 없음: 대조 꼴이 아닌 문장', () => {
    expect(findPremiseLost(sec([PREV1, PREV2, '전용 GPU를 사용하는 배포에서는 레거시 메모리 제한을 제거해야 합니다.']))).toEqual([]);
    expect(findPremiseLost(sec([PREV1, '전용 서버에서는 설정을 따로 둘 수 있습니다.']))).toEqual([]);
  });
});

describe('findLostReferents / referentUnresolved', () => {
  const before: Draft = { title: 't', sections: [
    { role: 'concept', heading: '문제 1', factIds: [], paragraphs: [[S('앞 절 문장입니다.')]] },
    { role: 'concept', heading: '문제 2: Block Size 변경과 Prefix Caching', factIds: [], paragraphs: [[S(B2), S(P1), S(B3)]] },
  ] };
  const after = (kept: string[]): Draft => ({ title: 't', sections: [
    { role: 'concept', heading: '문제 1', factIds: [], paragraphs: [[S('앞 절 문장입니다.'), S('vLLM 0.34.0에서는 기본 --block-size가 16에서 64 토큰으로 증가했으며, 40-token 시스템 프롬프트처럼 짧은 공유 접두어는 재사용되지 않습니다.')]] },
    { role: 'concept', heading: '문제 2: Block Size 변경과 Prefix Caching', factIds: [], paragraphs: [kept.map((t) => S(t))] },
  ] });
  it('#2 예시가 앞 절로 병합·이동돼 글 앞부분에 남아 있으면 잃음이 아니다(기존 문장 유지)', () => {
    expect(findLostReferents(before, after([B2, B3]))).toEqual([]);
  });
  it('실측: 40 토큰 예시 문장이 글에서 아예 사라지면 "같은 프롬프트에서"가 지시 대상을 잃은 것으로 찾는다', () => {
    const gone: Draft = { title: 't', sections: [
      { role: 'concept', heading: '문제 1', factIds: [], paragraphs: [[S('앞 절 문장입니다.')]] },
      { role: 'concept', heading: '문제 2: Block Size 변경과 Prefix Caching', factIds: [], paragraphs: [[S(B2), S(B3)]] },
    ] };
    const f = findLostReferents(before, gone);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ s: 1, p: 0, q: 1, noun: '프롬프트' });
    expect(f[0].antecedent).toContain('40 토큰 시스템 프롬프트');
  });
  it('예시가 절에 그대로 남아 있으면 걸리지 않는다(정상 영향 없음)', () => {
    expect(findLostReferents(before, after([B2, P1, B3]))).toEqual([]);
  });
  it('입력 초안에도 앞 예시가 없던 "같은 X" 일반 문장은 걸리지 않는다', () => {
    const b: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S('같은 요청이 반복되면 캐시가 쓰입니다.')]] }] };
    expect(findLostReferents(b, b)).toEqual([]);
  });
  it('referentUnresolved: 이어 쓴 문단에서 앞에 대상을 밝히면 통과, 안 밝히면 실패', () => {
    expect(referentUnresolved([B3], '--block-size 기본값이 16에서 64로 변경되었습니다.')).toBe(true);
    expect(referentUnresolved(['40 토큰 시스템 프롬프트는 64 토큰 블록에서 재사용되지 않습니다.', B3], '')).toBe(false);
  });
});

// ── 통합(모킹 LLM) ──
const QUOTE = 'A GPU that also drives the desktop may expose less free memory during warmup, producing a smaller cache than earlier releases.';
const SRC = `${QUOTE} Dedicated inference GPUs avoid that source of variability. A 16-token block size can reuse 32 tokens from the same prompt. Version 0.34.0 raises the default --block-size from 16 tokens to 64. Prefix caching reuses only complete blocks, so a shared 40-token system prompt yields no reusable block at size 64.`;
const URL1 = 'https://alphasignal.example/vllm';
const bundle = (): ResearchBundle => ({
  category: 'local',
  topic: { title: 'vllm', url: URL1, sourceId: 'rss:x', publishedAt: null },
  sources: [{ url: URL1, title: 'Alpha', text: SRC, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'rss:x' }],
  facts: [
    { claim: '데스크톱을 구동하는 GPU는 워밍업 중 가용 메모리가 줄어들어 캐시 크기가 이전 릴리스보다 작을 수 있다.', quote: QUOTE, url: URL1, sourceTitle: 'Alpha', publishedAt: null },
    { claim: '16 토큰 블록은 같은 프롬프트에서 32 토큰을 재사용할 수 있다.', quote: 'A 16-token block size can reuse 32 tokens from the same prompt.', url: URL1, sourceTitle: 'Alpha', publishedAt: null },
    { claim: '접두어 캐싱은 전체 블록만 재사용한다.', quote: 'Prefix caching reuses only complete blocks, so a shared 40-token system prompt yields no reusable block at size 64.', url: URL1, sourceTitle: 'Alpha', publishedAt: null },
  ],
});
const REVIEW = (m: Parameters<typeof usr>[0]) => {
  const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
  return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: 'supported', noNewClaim: true, factual: x[3] !== '없음', cardIds: [], note: 'n', quote: /32 토큰/.test(x[4]) ? 'A 16-token block size can reuse 32 tokens from the same prompt.' : /40 토큰|--block-size/.test(x[4]) ? 'Prefix caching reuses only complete blocks, so a shared 40-token system prompt yields no reusable block at size 64.' : QUOTE, sourceId: 'S1' })) });
};
const SUPPLEMENTED = '데스크톱을 실행하는 GPU는 워밍업 중 가용 메모리가 줄어들어 캐시가 작아질 수 있습니다. 전용 추론 GPU에서는 데스크톱 그래픽 카드가 데스크톱을 구동할 때 발생하는 메모리 가변성을 피할 수 있습니다.';

describe('repairContextLost (실측 "전용 추론 GPU" 문장)', () => {
  const draft = (): Draft => ({ title: 't', sections: [
    { role: 'intro', factIds: ['F1'], paragraphs: [[S('vLLM 0.34.0 릴리스를 읽었습니다.')]] },
    { role: 'concept', heading: '문제 1: 메모리 플래그 충돌', factIds: ['F1'], paragraphs: [[S(PREV1), S(PREV2), S(DEDICATED)]] },
  ] });
  const cards = () => buildCardRefs(bundle());

  it('같은 카드(F1)로 전제를 앞에 보충한 한두 문장으로 바꾼다(LLM 보충 1 + 재평가 리뷰어 1회)', async () => {
    const l = mockLlm((m) => {
      if (sys(m).includes('전제를 먼저 밝히는')) return JSON.stringify({ action: 'rewrite', text: SUPPLEMENTED.replace('수 있습니다. 전용', '수 있습니다. [F1] 전용').replace(/습니다\.$/, '습니다. [F1]') });
      if (sys(m).includes('팩트체크 리뷰어')) return REVIEW(m);
      return undefined;
    });
    const r = await repairContextLost(draft(), cards(), persona, { llm: l }, undefined, { sources: bundle().sources });
    const texts = r.draft.sections[1].paragraphs.flat().map((x) => x.text);
    expect(texts).toEqual([PREV1, PREV2, '데스크톱을 실행하는 GPU는 워밍업 중 가용 메모리가 줄어들어 캐시가 작아질 수 있습니다.', DEDICATED]);
    expect(findPremiseLost(r.draft)).toEqual([]);
    expect(r.records).toHaveLength(1);
    expect(r.records[0].after).toHaveLength(2);
    expect(l.calls.length).toBe(2);
  });
  it('보충문이 전제를 못 밝히거나(원 문장 그대로) 정보를 잃으면 그 문장만 삭제하고 자리를 orphan으로 표시한다', async () => {
    const l = mockLlm((m) => {
      if (sys(m).includes('전제를 먼저 밝히는')) return JSON.stringify({ action: 'rewrite', text: `${DEDICATED} [F1]` });
      if (sys(m).includes('팩트체크 리뷰어')) return REVIEW(m);
      return undefined;
    });
    const r = await repairContextLost(draft(), cards(), persona, { llm: l }, undefined, { sources: bundle().sources });
    expect(r.draft.sections[1].paragraphs.flat().map((x) => x.text)).toEqual([PREV1, PREV2]);
    expect(r.records[0].after).toBeNull();
    expect(l.calls.length).toBe(1); // 기계 검사에서 걸려 재평가 호출 없음
  });
  it('보충문 재평가(리뷰어)가 reasoning 잘림으로 실패하면 throw 없이 보충문 미채택 → 그 문장만 삭제(ai-social-truncation-retry)', async () => {
    let truncated = 0;
    const l = mockLlm((m) => {
      if (sys(m).includes('전제를 먼저 밝히는')) return JSON.stringify({ action: 'rewrite', text: SUPPLEMENTED.replace('수 있습니다. 전용', '수 있습니다. [F1] 전용').replace(/습니다\.$/, '습니다. [F1]') });
      if (sys(m).includes('팩트체크 리뷰어')) { truncated++; throw new ReasoningTruncatedError('reasoning 모드 응답이 토큰 상한(length)에서 끊겼다'); }
      return undefined;
    });
    const r = await repairContextLost(draft(), cards(), persona, { llm: l }, undefined, { sources: bundle().sources });
    expect(truncated).toBe(1); // 잘림 분기가 실제로 실행됐다(되돌리면 throw)
    expect(r.draft.sections[1].paragraphs.flat().map((x) => x.text)).toEqual([PREV1, PREV2]);
    expect(r.records[0].after).toBeNull();
  });
  it('LLM이 delete를 내면 삭제', async () => {
    const l = mockLlm((m) => (sys(m).includes('전제를 먼저 밝히는') ? JSON.stringify({ action: 'delete' }) : undefined));
    const r = await repairContextLost(draft(), cards(), persona, { llm: l }, undefined, { sources: bundle().sources });
    expect(r.draft.sections[1].paragraphs.flat().map((x) => x.text)).toEqual([PREV1, PREV2]);
  });
  it('카드가 없으면 LLM 호출 없이 삭제', async () => {
    const d = draft();
    d.sections[1].factIds = [];
    const l = mockLlm(() => undefined);
    const r = await repairContextLost(d, cards(), persona, { llm: l }, undefined, { sources: bundle().sources });
    expect(l.calls.length).toBe(0);
    expect(r.draft.sections[1].paragraphs.flat().map((x) => x.text)).toEqual([PREV1, PREV2]);
  });
  it('정상 글(후보 없음)은 호출 0·변경 없음', async () => {
    const d = draft();
    d.sections[1].paragraphs = [[S(PREV1), S('데스크톱을 구동하는 GPU는 워밍업 중 가용 메모리가 줄어들어 캐시가 작아질 수 있습니다.'), S(DEDICATED)]];
    const l = mockLlm(() => undefined);
    const r = await repairContextLost(d, cards(), persona, { llm: l }, undefined, { sources: bundle().sources });
    expect(l.calls.length).toBe(0);
    expect(r.records).toEqual([]);
    expect(JSON.stringify(r.draft)).toBe(JSON.stringify(d));
  });
});

describe('repairOrphans — lostReferent 경로(실측 "같은 프롬프트에서 32 토큰")', () => {
  const draft = (): Draft => {
    const d: Draft = { title: 't', sections: [
      { role: 'intro', factIds: ['F1'], paragraphs: [[S('vLLM 0.34.0 릴리스를 읽었습니다.')]] },
      { role: 'concept', heading: '문제 2: Block Size 변경과 Prefix Caching', factIds: ['F2', 'F3'], paragraphs: [[S(B2), S(B3, ['F2'])]] },
    ] };
    d.sections[1].paragraphs[0][1].lostReferent = { noun: '프롬프트', antecedent: P1 };
    return d;
  };
  const llm = (rewrite: string) => mockLlm((m) => {
    if (sys(m).includes('이어 쓰는 중')) {
      expect(usr(m)).toContain('같은 프롬프트');
      return JSON.stringify({ action: 'rewrite', text: rewrite });
    }
    if (sys(m).includes('팩트체크 리뷰어')) return REVIEW(m);
    return undefined;
  });
  it('이음 문단이 예시(40 토큰 시스템 프롬프트)를 다시 밝히면 채택', async () => {
    const fixed = '--block-size 기본값이 16에서 64로 변경되었습니다. 40 토큰 시스템 프롬프트는 64 토큰 블록에서 재사용되지 않지만 16 토큰 블록 크기에서는 같은 프롬프트에서 32 토큰을 재사용할 수 있습니다. [F2]';
    const r = await repairOrphans(draft(), buildCardRefs(bundle()), persona, { llm: llm(fixed) }, undefined, { sources: bundle().sources });
    expect(r.repairs).toHaveLength(1);
    expect(r.repairs[0].reason).toContain('같은 프롬프트');
    expect(r.draft.sections[1].paragraphs.flat().map((x) => x.text).join(' ')).toContain('40 토큰 시스템 프롬프트는');
    expect(JSON.stringify(r.draft)).not.toContain('lostReferent');
  });
  it('이음이 여전히 대상을 못 밝히면 그 문장만 삭제하고 문단의 나머지는 둔다', async () => {
    const r = await repairOrphans(draft(), buildCardRefs(bundle()), persona, { llm: llm(`${B2} ${B3} [F2]`) }, undefined, { sources: bundle().sources });
    expect(r.removedParagraphs).toBe(0);
    expect(r.draft.sections[1].paragraphs.flat().map((x) => x.text)).toEqual([B2]);
  });
  it('표식이 없으면(정상 글) repairOrphans는 호출 0', async () => {
    const d = draft();
    delete d.sections[1].paragraphs[0][1].lostReferent;
    const l = mockLlm(() => undefined);
    const r = await repairOrphans(d, buildCardRefs(bundle()), persona, { llm: l }, undefined, { sources: bundle().sources });
    expect(l.calls.length).toBe(0);
    expect(r.repairs).toEqual([]);
  });
});

describe('#1 전제 보충 실패 삭제는 문단 전체 삭제로 번지지 않는다', () => {
  it('삭제 뒤 지시어로 시작하는 다음 문단 첫 문장의 이음이 실패하면 그 문장만 지우고 나머지 문장·문단은 둔다', async () => {
    const d: Draft = { title: 't', sections: [
      { role: 'intro', factIds: ['F1'], paragraphs: [[S('vLLM 0.34.0 릴리스를 읽었습니다.')]] },
      { role: 'concept', heading: '문제 1', factIds: ['F1'], paragraphs: [[S(PREV1), S(PREV2), S(DEDICATED)], [S('이러한 설정은 시작 단계에서 경고를 냅니다.'), S('다른 설정은 영향이 없습니다.')]] },
    ] };
    const l = mockLlm((m) => (sys(m).includes('전제를 먼저 밝히는') ? JSON.stringify({ action: 'delete' }) : sys(m).includes('이어 쓰는 중') ? JSON.stringify({ action: 'delete' }) : undefined));
    const deps = { llm: l };
    const ctx = { sources: bundle().sources };
    const lost = await repairContextLost(d, buildCardRefs(bundle()), persona, deps, undefined, ctx);
    expect(lost.draft.sections[1].paragraphs[1][0].orphanSoft).toBe(true);
    const r = await repairOrphans(lost.draft, buildCardRefs(bundle()), persona, deps, undefined, ctx);
    expect(r.draft.sections[1].paragraphs.flat().map((x) => x.text)).toEqual([PREV1, PREV2, '다른 설정은 영향이 없습니다.']);
    expect(r.draft.sections[1].paragraphs).toHaveLength(2);
    expect(r.removedParagraphs).toBe(0);
  });
});

describe('#7 지시 대상 잃음 이음 프롬프트', () => {
  it('lostReferent 문단은 전용 지시(대상을 짧게 밝힘)를 쓰고 "되살리지 마세요"를 쓰지 않으며, 일반 orphan은 기존 지시 그대로', async () => {
    const systems: string[] = [];
    const l = mockLlm((m) => { if (sys(m).includes('이어 쓰는 중')) { systems.push(sys(m)); return JSON.stringify({ action: 'delete' }); } return undefined; });
    const d: Draft = { title: 't', sections: [
      { role: 'intro', factIds: ['F1'], paragraphs: [[S('릴리스를 읽었습니다.')]] },
      { role: 'concept', heading: 'a', factIds: ['F2'], paragraphs: [[S(B2), S(B3, ['F2'])]] },
      { role: 'concept', heading: 'b', factIds: ['F2'], paragraphs: [[S('이러한 값은 바뀌었습니다.', ['F2'])]] },
    ] };
    d.sections[1].paragraphs[0][1].lostReferent = { noun: '프롬프트', antecedent: P1 };
    d.sections[2].paragraphs[0][0].orphaned = true;
    await repairOrphans(d, buildCardRefs(bundle()), persona, { llm: l }, undefined, { sources: bundle().sources });
    expect(systems).toHaveLength(2);
    expect(systems[0]).toContain(REFERENT_REPAIR_NOTE);
    expect(systems[0]).not.toContain('되살리지 마세요');
    expect(systems[1]).toContain('삭제된 문장 내용을 되살리지 마세요');
    expect(systems[1]).not.toContain(REFERENT_REPAIR_NOTE);
  });
});

// ── #6 verifyDraft 수준 통합(기존 setting-repeat 모킹 방식) ──
const SRC6 = `${SRC} vLLM 0.34.0 is released under the Apache 2.0 license.\ndocker pull vllm/vllm-openai:v0.34.0\npython -m pip install "vllm==0.34.0"\nWith --gpu-memory-utilization 0.92 the budget is limited to 92%, graph memory is subtracted and the cache can shrink by 0.6% to 3.7%, with a warning at startup.`;
const bundle6 = (): ResearchBundle => {
  const b = bundle();
  b.sources[0].text = SRC6;
  b.sources.push({ url: 'https://blog.example/a', title: 'Blog', text: 'Setup takes one line in a terminal.', images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'rss:blog' });
  return b;
};
const DOCKER = 'docker pull vllm/vllm-openai:v0.34.0';
const PIP_PIN = 'python -m pip install "vllm==0.34.0"';
const SETUP6 = '설치는 터미널 한 줄이면 됩니다.';
const LICENSE = 'vLLM 0.34.0은 Apache 2.0 라이선스로 제공됩니다.';
const OP1 = '솔직히 이 변경이 직접 확인해 봐야 할 부분이라는 생각이 듭니다.';
const OP2 = '제 생각엔 팀에서 써 볼 만한지는 직접 확인한 뒤에 판단해야 합니다.';
const pipelineLlm = (extra: (m: Parameters<typeof usr>[0]) => string | undefined, opts: { unsupported?: string[] } = {}) => mockLlm((m) => {
  const e = extra(m);
  if (e !== undefined) return e;
  if (sys(m).includes('있는지 확인하고 없으면 쓰는 중')) return JSON.stringify({ hasDefinition: true });
  if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
  if (sys(m).includes('팩트체크 리뷰어')) {
    const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
    return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: (opts.unsupported ?? []).includes(x[4].trim()) ? 'unsupported' : 'supported', noNewClaim: true, factual: x[3] !== '없음', cardIds: [], note: 'n', quote: /터미널/.test(x[4]) ? 'Setup takes one line in a terminal.' : /Apache/.test(x[4]) ? 'vLLM 0.34.0 is released under the Apache 2.0 license.' : /docker/.test(x[4]) ? DOCKER : /0\.92/.test(x[4]) ? 'With --gpu-memory-utilization 0.92 the budget is limited to 92%, graph memory is subtracted and the cache can shrink by 0.6% to 3.7%, with a warning at startup.' : QUOTE, sourceId: /터미널/.test(x[4]) ? 'S2' : 'S1' })) });
  }
  if (sys(m).includes('절 단위 편집')) {
    const paras = usr(m).split('<문단목록>\n')[1].split('\n</문단목록>')[0].split(/^문단\d+:\n/m).filter((x) => x.trim());
    return JSON.stringify({ paragraphs: paras.map((p) => p.split('\n').filter(Boolean).map((x) => x.replace(/^\d+\. /, ''))) });
  }
  if (sys(m).includes('재진술 검수자')) return JSON.stringify({ results: [] });
  if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
  if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
  return undefined;
});
const texts6 = (d: Draft) => d.sections.flatMap((s) => s.paragraphs.flat().map((x) => (x.code ? `[code]${x.text}` : x.text)));
const tail = (a: Draft['sections']): Draft['sections'] => [
  ...a,
  { role: 'tradeoff', heading: '걸리는 점', factIds: ['F1'], paragraphs: [[S(OP1)]] },
  { role: 'opinion', heading: '내 생각', factIds: ['F1'], paragraphs: [[S(OP2)]] },
];

describe('verifyDraft 통합: 명령 조각', () => {
  const mk = (frag: string): Draft => ({ title: 'vLLM 0.34.0 기본값 정리', sections: tail([
    { role: 'intro', factIds: ['F1'], paragraphs: [[S('vLLM 0.34.0 릴리스에서 바뀐 기본값을 정리했습니다.', [], ['S1']), S(SETUP6, [], ['S2'])]] },
    { role: 'concept', heading: '설치', factIds: ['F1'], paragraphs: [[S(LICENSE, [], ['S1']), S(frag, [], ['S1']), S('특정 버전 고정 시에는 아래 명령을 사용합니다.')], [S(`$ ${PIP_PIN}`, [], ['S1'], true)]] },
  ]) });
  it('근거 원문에 있는 명령 조각은 `$ ` 코드 줄로 분리된다(lateFixes 배선)', async () => {
    const r = await verifyDraft(bundle6(), mk(DOCKER), persona, { llm: pipelineLlm(() => undefined), style: null });
    expect(r.reasons).toEqual([]);
    expect(r.status).toBe('passed');
    expect(texts6(r.draft)).toContain(`[code]$ ${DOCKER}`);
    expect(texts6(r.draft)).not.toContain(DOCKER);
    expect(r.review.commandFragments?.map((x) => x.action)).toEqual(['code']);
  });
  it('#2 검수 위반 수정문이 `$` 없는 명령이어도 근거 원문과 글자 그대로 같으면 코드 줄로 승격된다', async () => {
    const l = pipelineLlm((m) => (sys(m).includes('검수에서 지적된 문장 하나를 고치는 중') ? JSON.stringify({ action: 'rewrite', text: `${DOCKER} [S1]` }) : undefined), { unsupported: [DOCKER, `${DOCKER}.`] });
    const r = await verifyDraft(bundle6(), mk(DOCKER), persona, { llm: l, style: null });
    expect(texts6(r.draft)).toContain(`[code]$ ${DOCKER}`);
    expect(texts6(r.draft)).not.toContain(DOCKER);
    // #7 승격이 applyFixes에서 일어났다는 증거: lateFixes의 조각 분리 안전망은 일하지 않았다
    expect(r.review.commandFragments).toBeUndefined();
  });
  it('근거 원문에 없는 명령 조각(산문 pip 명령)은 산문으로도 코드 줄로도 남지 않고 삭제된다', async () => {
    const l = pipelineLlm((m) => (sys(m).includes('검수에서 지적된 문장 하나를 고치는 중') ? JSON.stringify({ action: 'rewrite', text: 'pip install -U vllm [S1]' }) : undefined));
    const r = await verifyDraft(bundle6(), mk('pip install -U vllm.'), persona, { llm: l, style: null });
    expect(texts6(r.draft).join('\n')).not.toContain('pip install -U vllm');
    expect(texts6(r.draft)).toContain(LICENSE);
    expect(texts6(r.draft)).toContain('특정 버전 고정 시에는 아래 명령을 사용합니다.');
  });
});

describe('verifyDraft 통합: 전제 잃은 대조 문장', () => {
  const mk = (): Draft => ({ title: 'vLLM 0.34.0 기본값 정리', sections: tail([
    { role: 'intro', factIds: ['F1'], paragraphs: [[S('vLLM 0.34.0 릴리스에서 바뀐 기본값을 정리했습니다.', [], ['S1']), S(SETUP6, [], ['S2'])]] },
    { role: 'concept', heading: '메모리 플래그 충돌', factIds: ['F1'], paragraphs: [[S(PREV1, [], ['S1']), S(PREV2, [], ['S1']), S(DEDICATED, ['F1'])]] },
  ]) });
  const supp = '데스크톱을 실행하는 GPU는 워밍업 중 가용 메모리가 줄어들어 캐시가 작아질 수 있습니다. [F1] 전용 추론 GPU에서는 데스크톱 그래픽 카드가 데스크톱을 구동할 때 발생하는 메모리 가변성을 피할 수 있습니다. [F1]';
  it('같은 카드로 전제를 앞에 보충한 문장이 본문에 들어간다(finish 배선)', async () => {
    const l = pipelineLlm((m) => (sys(m).includes('전제를 먼저 밝히는') ? JSON.stringify({ action: 'rewrite', text: supp }) : undefined));
    const r = await verifyDraft(bundle6(), mk(), persona, { llm: l, style: null });
    const t = texts6(r.draft);
    const i = t.indexOf('데스크톱을 실행하는 GPU는 워밍업 중 가용 메모리가 줄어들어 캐시가 작아질 수 있습니다.');
    expect(i).toBeGreaterThan(0);
    expect(t[i + 1]).toBe(DEDICATED);
    expect(r.review.contextRepairs?.[0].after).toHaveLength(2);
  });
  it('보충이 안 되면(delete) 그 문장만 삭제되고 절의 나머지는 남는다', async () => {
    const l = pipelineLlm((m) => (sys(m).includes('전제를 먼저 밝히는') ? JSON.stringify({ action: 'delete' }) : undefined));
    const r = await verifyDraft(bundle6(), mk(), persona, { llm: l, style: null });
    const t = texts6(r.draft);
    expect(t).not.toContain(DEDICATED);
    expect(t).toContain(PREV1);
    expect(t).toContain(PREV2);
    expect(r.review.contextRepairs?.[0].after).toBeNull();
  });
  it('정상 글(앞에 전제가 있음)은 보충 호출 없이 그대로', async () => {
    const d = mk();
    d.sections[1].paragraphs[0].splice(2, 0, S('데스크톱을 실행하는 GPU는 워밍업 중 가용 메모리가 줄어들어 캐시가 작아질 수 있습니다.', ['F1']));
    const l = pipelineLlm(() => undefined);
    const r = await verifyDraft(bundle6(), d, persona, { llm: l, style: null });
    expect(l.calls.some((c) => sys(c.messages).includes('전제를 먼저 밝히는'))).toBe(false);
    expect(texts6(r.draft)).toContain(DEDICATED);
  });
  it('#1 절에 그 문장뿐이어도 보충 실패 시 삭제하고 기록을 남긴다(빈 절은 걷는다)', async () => {
    const d: Draft = { title: 't', sections: [
      { role: 'intro', factIds: ['F1'], paragraphs: [[S('vLLM 0.34.0 릴리스를 읽었습니다.')]] },
      { role: 'concept', heading: '메모리', factIds: ['F1'], paragraphs: [[S(DEDICATED, ['F1'])]] },
    ] };
    const l = mockLlm((m) => (sys(m).includes('전제를 먼저 밝히는') ? JSON.stringify({ action: 'delete' }) : undefined));
    const r = await repairContextLost(d, buildCardRefs(bundle()), persona, { llm: l }, undefined, { sources: bundle().sources });
    expect(r.records).toHaveLength(1);
    expect(r.records[0].after).toBeNull();
    expect(r.draft.sections).toHaveLength(1);
  });
});

describe('verifyDraft 통합: 지시 대상 잃은 문장(실측 "같은 프롬프트에서 32 토큰")', () => {
  const FIXED = `${B2} 40 토큰 시스템 프롬프트는 64 토큰 블록에서 재사용되지 않지만 16 토큰 블록 크기에서는 같은 프롬프트에서 32 토큰을 재사용할 수 있습니다. [F2]`;
  const mk = (): Draft => ({ title: 'vLLM 0.34.0 기본값 정리', sections: tail([
    { role: 'intro', factIds: ['F1'], paragraphs: [[S('vLLM 0.34.0 릴리스에서 바뀐 기본값을 정리했습니다.', [], ['S1']), S(SETUP6, [], ['S2'])]] },
    { role: 'concept', heading: 'Block Size 변경', factIds: ['F2', 'F3'], paragraphs: [[S(B2, [], ['S1']), S(P1, [], ['S1']), S(B3, ['F2'])]] },
  ]) });
  it('예시 문장(40 토큰 시스템 프롬프트)이 검수에서 지워져 글에서 사라지면 finish가 표식을 달아 이음으로 예시를 다시 밝힌다', async () => {
    const l = pipelineLlm((m) => (sys(m).includes('이어 쓰는 중') ? JSON.stringify({ action: 'rewrite', text: FIXED }) : sys(m).includes('검수에서 지적된 문장 하나를 고치는 중') ? '{}' : undefined), { unsupported: [P1] });
    const r = await verifyDraft(bundle6(), mk(), persona, { llm: l, style: null });
    const t = texts6(r.draft).join('\n');
    expect(t).not.toContain(P1);
    expect(t).toContain('40 토큰 시스템 프롬프트는 64 토큰 블록에서');
    expect(r.review.repairs?.some((x) => x.reason.includes('같은 프롬프트'))).toBe(true);
  });
  it('이음이 대상을 못 밝히면 그 문장만 삭제하고 절의 나머지는 남는다', async () => {
    const l = pipelineLlm((m) => (sys(m).includes('이어 쓰는 중') ? JSON.stringify({ action: 'delete' }) : sys(m).includes('검수에서 지적된 문장 하나를 고치는 중') ? '{}' : undefined), { unsupported: [P1] });
    const r = await verifyDraft(bundle6(), mk(), persona, { llm: l, style: null });
    const t = texts6(r.draft);
    expect(t).not.toContain(B3);
    expect(t).toContain(B2);
  });
});

describe('verifyDraft 통합: 조각 삭제 → 빈 절 → 섹션 수 하한 폐기', () => {
  it('근거 원문의 한 줄과 글자 그대로 같지 않은 명령 조각만 있는 절이 비면 걷히고, 남은 섹션이 2개 미만이면 폐기된다', async () => {
    const d: Draft = { title: 'vLLM 0.34.0 기본값 정리', sections: [
      { role: 'intro', factIds: ['F1'], paragraphs: [[S('vLLM 0.34.0 릴리스에서 바뀐 기본값을 정리했습니다.', [], ['S1']), S(SETUP6, [], ['S2'])]] },
      { role: 'concept', heading: '설치', factIds: ['F1'], paragraphs: [[S('docker pull vllm/vllm-openai', [], ['S1'])]] },
    ] };
    const r = await verifyDraft(bundle6(), d, persona, { llm: pipelineLlm((m) => (sys(m).includes('다시 보강해 쓰는 중') ? '직접 확인해 봐야 한다는 점이 걸립니다.' : undefined)), style: null });
    expect(r.status).toBe('discarded');
    expect(r.reasons.join(' ')).toContain('남은 섹션');
    expect(r.review.commandFragments?.map((x) => x.action)).toEqual(['removed']);
  });
});

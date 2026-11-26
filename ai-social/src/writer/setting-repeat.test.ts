/** ai-social-setting-repeat: 같은 설정의 값 변경 쌍(--block-size 16→64, ROCm 7.2→10.0)이 절 간 재진술 후보가 되고 주제 절에 모인다 (vllm 0.34 실측 문장 그대로) */
import { describe, it, expect } from 'vitest';
import { crossAnchoredRestatement, settingAnchorShared } from './quality.js';
import { attachEnvQualifier, contentWordsLost, crossSectionRestatementCandidates, verifyDraft } from './verify.js';
import type { Draft, DraftSentence } from './write-types.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';

const S = (text: string, srcIds: string[] = [], cardIds: string[] = []): DraftSentence => ({ text, cardIds, ...(srcIds.length ? { srcIds } : {}) });

// ── 실측 문장 ──
const B1 = 'vLLM 0.34.0에서는 기본 --block-size가 16에서 64 토큰으로 증가했으며, Prefix Caching은 전체 블록만 재사용하므로 40-token 시스템 프롬프트처럼 짧은 공유 접두어는 64 토큰 블록에서 재사용되지 않습니다.';
const B2 = '--block-size 기본값이 16에서 64로 변경되었습니다.';
const B3 = '16 토큰 블록 크기에서는 같은 프롬프트에서 32 토큰을 재사용할 수 있습니다.';
const R1 = 'ROCm 7.2 이미지는 제거되었으므로 ROCm 10.0 아티팩트로 이동해야 합니다.';
const R2 = 'ROCm 7.2 이미지 제거로 AMD 환경에서는 ROCm 10.0으로 업그레이드가 필수입니다.';
// 무관 쌍: 수치(16·64)만 같다
const U1 = '--max-num-seqs 기본값은 16이고 최대 64까지 늘릴 수 있습니다.';
const U2 = '--block-size 기본값이 16에서 64로 변경되었습니다.';

const at = (d: Draft, u: { s: number; p: number; q: number }) => d.sections[u.s].paragraphs[u.p][u.q].text;

describe('settingAnchorShared / crossAnchoredRestatement', () => {
  it('block-size 쌍: 같은 플래그 + 수치 16·64 공유 → 후보, 키는 blocksize', () => {
    const st = settingAnchorShared(B1, B2);
    expect(st.shared).toBeGreaterThanOrEqual(2);
    expect(st.keys).toContain('blocksize');
    expect(crossAnchoredRestatement(B1, B2, { settings: true }).candidate).toBe(true);
    // 옵션 없이는 기존 동작(restatesAnyOf·planFactMoves 등 다른 호출부) 그대로: 후보 아님
    expect(crossAnchoredRestatement(B1, B2).candidate).toBe(false);
    expect(crossAnchoredRestatement(R1, R2).candidate).toBe(false);
    expect(crossAnchoredRestatement('--max-num-seqs는 16과 64 사이에서 조정합니다.', '--max-num-seqs 기본값은 16이고 64까지 늘릴 수 있습니다.').candidate).toBe(false);
    expect(crossAnchoredRestatement('Python 3.11과 PyTorch 2.1 조합을 권장합니다.', 'Python 3.11과 PyTorch 2.1에서 확인된 버그입니다.').candidate).toBe(false);
  });
  it('ROCm 쌍: "ROCm 7.2"·"ROCm 10.0" 두 버전 공유 → 후보, 키는 rocm', () => {
    expect(settingAnchorShared(R1, R2).keys).toContain('rocm');
    expect(crossAnchoredRestatement(R1, R2, { settings: true }).candidate).toBe(true);
  });
  it('오탐 없음: 수치만 같고 플래그가 다르면 후보가 아니다', () => {
    expect(settingAnchorShared(U1, U2).shared).toBe(0);
    expect(crossAnchoredRestatement(U1, U2).candidate).toBe(false);
    // 플래그만 같고 수치가 하나뿐이어도 아니다
    expect(crossAnchoredRestatement('--block-size 기본값은 16입니다.', '--block-size는 vLLM 시작 옵션입니다.').candidate).toBe(false);
    // 같은 이름의 버전이 하나만 겹치면 아니다
    expect(crossAnchoredRestatement('ROCm 7.2 이미지는 제거되었습니다.', 'ROCm 7.2에서는 AMD GPU를 쓸 수 있습니다.').candidate).toBe(false);
  });
  it('방향이 맞서면(추가↔제거) 후보가 아니다', () => {
    expect(crossAnchoredRestatement('ROCm 7.2 이미지가 추가되고 ROCm 10.0이 제공됩니다.', 'ROCm 7.2 이미지가 제거되고 ROCm 10.0이 필수입니다.').candidate).toBe(false);
  });
});

describe('crossSectionRestatementCandidates — 주제 절 우선', () => {
  const draft = (): Draft => ({
    title: 't',
    sections: [
      { role: 'intro', factIds: [], paragraphs: [[S('vLLM 0.34.0 릴리스를 읽었습니다.')]] },
      { role: 'concept', heading: '문제 1: 메모리 플래그 충돌', factIds: [], paragraphs: [[S(B1, ['S1'])]] },
      { role: 'concept', heading: '문제 2: Block Size 변경과 Prefix Caching', factIds: [], paragraphs: [[S(B2, ['S1']), S(B3, ['S1'])]] },
      { role: 'tradeoff', heading: '설치', factIds: [], paragraphs: [[S(R1, ['S1'])]] },
      { role: 'concept', heading: '문제 3: 제거된 기능', factIds: [], paragraphs: [[S(R2, ['S1'])]] },
    ],
  });
  it('block-size 쌍은 소제목에 Block Size가 있는 뒤 절 문장을 남길 쪽(earlier)으로 뒤집는다', () => {
    const d = draft();
    const c = crossSectionRestatementCandidates(d).find((x) => [at(d, x.earlier), at(d, x.later)].includes(B2))!;
    expect(c).toBeTruthy();
    expect(at(d, c.earlier)).toBe(B2);
    expect(at(d, c.later)).toBe(B1);
    expect(c.swapped).toBe(true);
  });
  it('ROCm 쌍은 어느 소제목에도 없으므로 기본 방향(앞 절 유지, 뒤 절 정리)', () => {
    const d = draft();
    const c = crossSectionRestatementCandidates(d).find((x) => at(d, x.later) === R2)!;
    expect(c).toBeTruthy();
    expect(at(d, c.earlier)).toBe(R1);
  });
  it('수치만 같은 무관 쌍은 후보가 아니다', () => {
    const d: Draft = { title: 't', sections: [
      { role: 'concept', heading: 'a', factIds: [], paragraphs: [[S(U1)]] },
      { role: 'concept', heading: 'b', factIds: [], paragraphs: [[S(U2)]] },
    ] };
    expect(crossSectionRestatementCandidates(d)).toEqual([]);
  });
});

// ── 통합: 후보 판정 → 주제 절 자리에 병합, 고유 정보 보존 ──
const SRC = 'vLLM 0.34.0 changed the default --block-size from 16 to 64. Prefix Caching only reuses full blocks, so a 40-token system prompt is not reused with 64 token blocks. ROCm 7.2 images were removed; move to ROCm 10.0 artifacts. A 16 token block can reuse 32 tokens. Setup takes one line in a terminal.';
const URL1 = 'https://github.com/example/vllm/releases/tag/v0.34.0';
function bundle(): ResearchBundle {
  return {
    category: 'local',
    topic: { title: 'vllm', url: URL1, sourceId: 'github:example/vllm', publishedAt: null },
    sources: [
      { url: URL1, title: 'Release notes', text: SRC, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'github:example/vllm' },
      { url: 'https://blog.example/a', title: 'Blog', text: 'Setup takes one line in a terminal.', images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'rss:blog' },
    ],
    facts: [
      { claim: '블록', quote: 'vLLM 0.34.0 changed the default --block-size from 16 to 64.', url: URL1, sourceTitle: 'Release notes', publishedAt: null },
      { claim: 'ROCm', quote: 'ROCm 7.2 images were removed; move to ROCm 10.0 artifacts.', url: URL1, sourceTitle: 'Release notes', publishedAt: null },
      { claim: '설치', quote: 'Setup takes one line in a terminal.', url: 'https://blog.example/a', sourceTitle: 'Blog', publishedAt: null },
    ],
  };
}
const DEF = 'vLLM 0.34.0 릴리스에서 바뀐 기본값을 정리했습니다.';
const SETUP = '설치는 터미널 한 줄이면 됩니다.';
const OPINION = '솔직히 이 변경이 직접 확인해 봐야 할 부분이라는 생각이 듭니다.';
const OPINION2 = '제 생각엔 팀에서 써 볼 만한지는 직접 확인한 뒤에 판단해야 합니다.';
const MERGED_B = 'vLLM 0.34.0에서는 --block-size 기본값이 16에서 64 토큰으로 변경되었고, Prefix Caching은 전체 블록만 재사용하므로 40-token 시스템 프롬프트처럼 짧은 공유 접두어는 64 토큰 블록에서 재사용되지 않습니다.';

const draft0 = (): Draft => ({
  title: 'vLLM 기본값이 바뀐 자리',
  sections: [
    { role: 'intro', factIds: ['F1'], paragraphs: [[S(DEF, ['S1'])]] },
    { role: 'concept', heading: '메모리 플래그 충돌', factIds: ['F1'], paragraphs: [[S(B1, ['S1']), S(SETUP, ['S2'])]] },
    { role: 'concept', heading: 'Block Size 변경과 Prefix Caching', factIds: ['F1'], paragraphs: [[S(B2, ['S1']), S(B3, ['S1'])]] },
    { role: 'tradeoff', heading: '걸리는 점', factIds: ['F2'], paragraphs: [[S(OPINION)]] },
    { role: 'opinion', heading: '내 생각', factIds: ['F1'], paragraphs: [[S(OPINION2)]] },
  ],
});
const QUOTES: Record<string, { quote: string; sourceId: string }> = {
  [SETUP]: { quote: 'Setup takes one line in a terminal.', sourceId: 'S2' },
};
const flat = (d: Draft) => d.sections.flatMap((s) => s.paragraphs.flat().map((x) => x.text));

describe('block-size 쌍 통합', () => {
  it('판정 merge → 주제 절(문제 2)에 병합문, 문제 1의 문장은 사라지고 고유 정보(40-token·Prefix Caching)는 보존', async () => {
    const l = mockLlm((m) => {
      if (sys(m).includes('있는지 확인하고 없으면 쓰는 중')) return JSON.stringify({ hasDefinition: true });
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: 'supported', noNewClaim: true, factual: x[3] !== '없음', cardIds: [], note: 'n', ...(QUOTES[x[4].trim()] ?? { quote: x[4].includes('16 토큰 블록') ? 'A 16 token block can reuse 32 tokens.' : x[4].includes('Prefix') || x[4].includes('40-token') ? 'Prefix Caching only reuses full blocks, so a 40-token system prompt is not reused with 64 token blocks.' : 'vLLM 0.34.0 changed the default --block-size from 16 to 64.', sourceId: 'S1' }) })) });
      }
      if (sys(m).includes('하나로 병합하는 중')) {
        // 병합 묶음의 첫 문장(남길 문장)은 주제 절의 문장이어야 한다
        expect(usr(m)).toMatch(/\[병합할 문장들\]\n1\. --block-size 기본값이 16에서 64로 변경되었습니다\./);
        return JSON.stringify({ action: 'rewrite', text: `${MERGED_B} [S1]` });
      }
      if (sys(m).includes('재진술 검수자')) {
        const lines = [...usr(m).matchAll(/^(\d+)\.\nA: (.*)\nB: (.*)$/gm)];
        return JSON.stringify({ results: lines.map((x) => ({ id: Number(x[1]), action: x[2].startsWith('--block-size') && x[3].startsWith('vLLM 0.34.0에서는') ? 'merge' : 'keep' })) });
      }
      if (sys(m).includes('이어 쓰는 중')) return JSON.stringify({ action: 'rewrite', text: '' });
      if (sys(m).includes('절 단위 편집')) {
        const paras = usr(m).split('<문단목록>\n')[1].split('\n</문단목록>')[0].split(/^문단\d+:\n/m).filter((x) => x.trim());
        return JSON.stringify({ paragraphs: paras.map((p) => p.split('\n').filter(Boolean).map((x) => x.replace(/^\d+\. /, ''))) });
      }
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      return undefined;
    });
    const r = await verifyDraft(bundle(), draft0(), persona, { llm: l, style: null });
    const out = flat(r.draft);
    expect(out.filter((t) => t.includes('--block-size')).length).toBe(1);
    expect(out.filter((t) => t.includes('16에서 64')).length).toBe(1);
    expect(out).toContain(MERGED_B);
    expect(out).not.toContain(B1);
    expect(out).not.toContain(B2);
    // 병합문이 주제 절(문제 2)에 있다
    const sec2 = r.draft.sections.find((s) => (s.heading ?? '').includes('Block Size'))!;
    expect(sec2.paragraphs.flat().map((x) => x.text)).toContain(MERGED_B);
    // 다른 문장(16 토큰 블록 재사용 32 토큰)은 그대로
    expect(out).toContain(B3);
    expect(r.review.dedupTrace!.restate!.judged!.some((j) => j.outcome === 'merged')).toBe(true);
  });
});

describe('병합으로 새로 생긴 문장의 재비교(실측 restateLate 경로)', () => {
  const P1 = '특히 64 토큰 기본 블록 사이즈에서는 40 토큰 시스템 프롬프트처럼 짧은 공유 접두어가 재사용되지 않는 문제가 있습니다.';
  const P2 = 'Prefix Caching은 전체 블록만 재사용하므로, 40-token 시스템 프롬프트처럼 짧은 공유 프롬프트는 64 토큰 블록에서 재사용되지 않습니다.';
  const MERGED_P = 'vLLM 0.34.0에서는 기본 --block-size가 16에서 64 토큰으로 증가했으며, Prefix Caching은 전체 블록만 재사용하므로 40-token 시스템 프롬프트처럼 짧은 공유 접두어는 64 토큰 블록에서 재사용되지 않습니다.';
  it('절 안 병합문이 뒤 절의 같은 설정 문장과 겹치면 같은 단계에서 1회 더 비교해 주제 절에 모은다', async () => {
    const d: Draft = {
      title: 'vLLM 기본값이 바뀐 자리',
      sections: [
        { role: 'intro', factIds: ['F1'], paragraphs: [[S(DEF, ['S1'])]] },
        { role: 'concept', heading: '메모리 플래그 충돌', factIds: ['F1'], paragraphs: [[S(P2, ['S1']), S(SETUP, ['S2'])]] },
        { role: 'concept', heading: 'Block Size 변경과 Prefix Caching', factIds: ['F1'], paragraphs: [[S(B2, ['S1']), S(B3, ['S1'])]] },
        { role: 'tradeoff', heading: '걸리는 점', factIds: ['F2'], paragraphs: [[S(P1, ['S1']), S(OPINION)]] },
        { role: 'opinion', heading: '내 생각', factIds: ['F1'], paragraphs: [[S(OPINION2)]] },
      ],
    };
    const l = mockLlm((m) => {
      if (sys(m).includes('있는지 확인하고 없으면 쓰는 중')) return JSON.stringify({ hasDefinition: true });
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: 'supported', noNewClaim: true, factual: x[3] !== '없음', cardIds: [], note: 'n', quote: x[4].includes('16 토큰 블록') ? 'A 16 token block can reuse 32 tokens.' : /Prefix|40|블록/.test(x[4]) && !x[4].startsWith('--block-size') ? 'Prefix Caching only reuses full blocks, so a 40-token system prompt is not reused with 64 token blocks.' : 'vLLM 0.34.0 changed the default --block-size from 16 to 64.', sourceId: 'S1' })) });
      }
      if (sys(m).includes('하나로 병합하는 중')) {
        if (usr(m).includes('[병합할 문장들]\n1. Prefix Caching')) return JSON.stringify({ action: 'rewrite', text: `${MERGED_P} [S1]` });
        return JSON.stringify({ action: 'rewrite', text: `${MERGED_B} [S1]` });
      }
      if (sys(m).includes('재진술 검수자')) {
        const lines = [...usr(m).matchAll(/^(\d+)\.\nA: (.*)\nB: (.*)$/gm)];
        return JSON.stringify({ results: lines.map((x) => ({ id: Number(x[1]), action: x[3].startsWith('특히 64') || x[2].startsWith('--block-size') ? 'merge' : 'keep' })) });
      }
      if (sys(m).includes('다시 보강해 쓰는 중')) return '직접 확인해 봐야 한다는 점이 걸립니다.';
      if (sys(m).includes('이어 쓰는 중')) return JSON.stringify({ action: 'rewrite', text: '' });
      if (sys(m).includes('절 단위 편집')) {
        const paras = usr(m).split('<문단목록>\n')[1].split('\n</문단목록>')[0].split(/^문단\d+:\n/m).filter((x) => x.trim());
        return JSON.stringify({ paragraphs: paras.map((p) => p.split('\n').filter(Boolean).map((x) => x.replace(/^\d+\. /, ''))) });
      }
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      return undefined;
    });
    const r = await verifyDraft(bundle(), d, persona, { llm: l, style: null });
    const out = flat(r.draft);
    expect((r.review.dedupTrace!.restate!.judged ?? []).some((j) => (j.why ?? '').includes('병합문 재비교') && j.outcome === 'merged')).toBe(true);
    expect(out.filter((t) => t.includes('--block-size')).length).toBe(1);
    expect(out.filter((t) => t.includes('16에서 64')).length).toBe(1);
    expect(out).toContain(MERGED_B); // 40-token·Prefix Caching 보존
    expect(out).toContain(B3);
    const sec = r.draft.sections.find((s) => (s.heading ?? '').includes('Block Size'))!;
    expect(sec.paragraphs.flat().map((x) => x.text)).toContain(MERGED_B);
  });
});

describe('ROCm 쌍 통합(실측 R1/R2): LLM 병합이 AMD를 담으면 1개로, 기계 부착은 정보 손실이 없을 때만', () => {
  const GOOD = 'ROCm 7.2 이미지가 제거되어 AMD 환경에서는 ROCm 10.0 아티팩트로 업그레이드해야 합니다.';
  const LOSSY = 'ROCm 7.2 이미지가 제거되어 배포는 ROCm 10.0 아티팩트로 이동해야 합니다.'; // 실측: AMD 누락
  const ROCM_SRC = 'ROCm 7.2 images were removed; move to ROCm 10.0 artifacts. AMD environments must upgrade to ROCm 10.0.';
  const drafts = (): Draft => ({
    title: 'vLLM 기본값이 바뀐 자리',
    sections: [
      { role: 'intro', factIds: ['F1'], paragraphs: [[S(DEF, ['S1'])]] },
      { role: 'concept', heading: '설치와 이미지', factIds: ['F2'], paragraphs: [[S(R1, ['S1']), S(SETUP, ['S2'])]] },
      { role: 'concept', heading: '제거된 기능과 호환성', factIds: ['F2'], paragraphs: [[S(R2, ['S1']), S(B3, ['S1'])]] },
      { role: 'tradeoff', heading: '걸리는 점', factIds: ['F2'], paragraphs: [[S(OPINION)]] },
      { role: 'opinion', heading: '내 생각', factIds: ['F1'], paragraphs: [[S(OPINION2)]] },
    ],
  });
  const bundleR = (): ResearchBundle => {
    const b = bundle();
    b.sources[0].text = `${SRC} ${ROCM_SRC}`;
    return b;
  };
  const llm = (merger: () => string, judgeAction: 'merge' | 'delete') => mockLlm((m) => {
    if (sys(m).includes('있는지 확인하고 없으면 쓰는 중')) return JSON.stringify({ hasDefinition: true });
    if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: 'supported', noNewClaim: true, factual: x[3] !== '없음', cardIds: [], note: 'n', ...(QUOTES[x[4].trim()] ?? { quote: x[4].includes('ROCm') ? (x[4].includes('AMD') ? 'AMD environments must upgrade to ROCm 10.0.' : 'ROCm 7.2 images were removed; move to ROCm 10.0 artifacts.') : 'A 16 token block can reuse 32 tokens.', sourceId: 'S1' }) })) });
    }
    if (sys(m).includes('하나로 병합하는 중')) return merger();
    if (sys(m).includes('뒤 문장에서 앞 문장에 이미 있는 내용만')) return JSON.stringify({ action: 'delete' });
    if (sys(m).includes('재진술 검수자')) {
      const lines = [...usr(m).matchAll(/^(\d+)\.\nA: (.*)\nB: (.*)$/gm)];
      return JSON.stringify({ results: lines.map((x) => ({ id: Number(x[1]), action: x[3].startsWith('ROCm 7.2 이미지 제거로') ? judgeAction : 'keep' })) });
    }
    if (sys(m).includes('이어 쓰는 중')) return JSON.stringify({ action: 'rewrite', text: '' });
    if (sys(m).includes('절 단위 편집')) {
      const paras = usr(m).split('<문단목록>\n')[1].split('\n</문단목록>')[0].split(/^문단\d+:\n/m).filter((x) => x.trim());
      return JSON.stringify({ paragraphs: paras.map((p) => p.split('\n').filter(Boolean).map((x) => x.replace(/^\d+\. /, ''))) });
    }
    if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
    if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
    return undefined;
  });
  const rocm = (d: Draft) => flat(d).filter((t) => t.includes('ROCm 7.2'));

  it('판정 merge + 병합문이 AMD를 담으면: ROCm 7.2 문장 1개, AMD 환경·업그레이드 보존', async () => {
    const r = await verifyDraft(bundleR(), drafts(), persona, { llm: llm(() => JSON.stringify({ action: 'rewrite', text: `${GOOD} [S1]` }), 'merge'), style: null });
    expect(rocm(r.draft)).toEqual([GOOD]);
  });
  it('판정 delete → 뒤 문장 고유 정보(AMD) 때문에 병합으로 전환되어도 1개만 남는다', async () => {
    const r = await verifyDraft(bundleR(), drafts(), persona, { llm: llm(() => JSON.stringify({ action: 'rewrite', text: `${GOOD} [S1]` }), 'delete'), style: null });
    expect(rocm(r.draft)).toEqual([GOOD]);
  });
  it('실측 쌍에서 병합·재병합·축약이 모두 AMD를 빠뜨리면: 뒤 문장의 "업그레이드·필수"를 잃게 되므로 한정어를 붙이지 않고 원문 2개를 유지한다(정보 보존 우선)', async () => {
    const l = llm(() => JSON.stringify({ action: 'rewrite', text: `${LOSSY} [S1]` }), 'merge');
    const r = await verifyDraft(bundleR(), drafts(), persona, { llm: l, style: null });
    expect(rocm(r.draft)).toEqual([R1, R2]);
    expect(JSON.stringify(r.review.dedupTrace!.merges)).not.toContain('한정어를 기계로 붙여');
  });
  it('attachEnvQualifier: 뒤 문장이 "X 환경에서는"만 더하고 남길 문장에 주제 조사가 없으면 한정어만 붙인다(표식 합집합)', () => {
    const K = 'ROCm 7.2 이미지가 제거되어 ROCm 10.0 아티팩트로 이동해야 합니다.';
    expect(attachEnvQualifier(S(K, ['S1']), S(`AMD 환경에서는 ${K}`, ['S2']), ['이름 "AMD"'])).toBe(`AMD 환경에서는 ${K} [S1] [S2]`);
  });
  it('attachEnvQualifier: 실측 R1/R2(업그레이드·필수 손실, 주제 조사 "이미지는")는 null — 원문 유지', () => {
    expect(attachEnvQualifier(S(R1, ['S1']), S(R2, ['S1']), ['이름 "AMD"'])).toBeNull();
  });
  it('attachEnvQualifier: 남길 문장에 주제 조사가 있으면 범위를 좁히므로 null, 손실이 한정어 하나가 아니면 null', () => {
    const K = 'ROCm 7.2 이미지는 제거되어 ROCm 10.0 아티팩트로 이동해야 합니다.';
    expect(attachEnvQualifier(S(K), S(`AMD 환경에서는 ${K}`), ['이름 "AMD"'])).toBeNull();
    expect(attachEnvQualifier(S('ROCm 7.2 이미지가 제거되어 ROCm 10.0 아티팩트로 이동해야 합니다.'), S('AMD 환경에서는 ROCm 7.2 이미지가 제거되어 ROCm 10.0 아티팩트로 이동해야 합니다.'), ['이름 "AMD"', '버전 "9.9"'])).toBeNull();
  });
  it('attachEnvQualifier QA 재현: 뒤 문장의 권고("꺼야")를 버려 반대 주장이 되는 부착은 거절', () => {
    expect(attachEnvQualifier(S('이 옵션이 기본으로 켜져 있습니다.'), S('AMD 환경에서는 이 옵션을 꺼야 합니다.'), ['이름 "AMD"'])).toBeNull();
  });
  it('QA 재현: 뒤 문장의 권고("꺼야")를 버려 반대 주장이 되는 부착문은 contentWordsLost로 거절된다', () => {
    const later = 'AMD 환경에서는 이 옵션을 꺼야 합니다.';
    expect(contentWordsLost(later, 'AMD 환경에서는 이 옵션은 기본으로 켜져 있습니다.').length).toBeGreaterThan(0);
  });
  it('손실이 한정어 하나가 아니거나(수치 등) 뒤 문장이 "X 환경"이 아니면 기계 부착 없이 원문 유지', async () => {
    const lossy2 = 'ROCm 7.2 이미지가 제거되어 ROCm 10.0 아티팩트로 이동해야 합니다.'; // AMD 누락(위와 동일 사유)
    const d = drafts();
    d.sections[2].paragraphs[0][0] = S('ROCm 7.2 이미지 제거로 AMD GPU에서는 ROCm 10.0으로 업그레이드가 필수입니다.', ['S1']); // "AMD GPU" — "AMD 환경" 아님
    const r = await verifyDraft(bundleR(), d, persona, { llm: llm(() => JSON.stringify({ action: 'rewrite', text: `${lossy2} [S1]` }), 'merge'), style: null });
    expect(rocm(r.draft).length).toBe(2);
  });
});

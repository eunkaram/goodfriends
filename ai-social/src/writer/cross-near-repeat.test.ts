/** ai-social-cross-near-repeat: 고유명+수치단위(GPT-OSS 20B·12GB) 공유 쌍, 대기열≡큐잉 조건-결과 쌍이 재진술 후보가 된다 (LM Studio 0.4 pqTydHVCmRc 실측 문장 그대로) */
import { describe, it, expect } from 'vitest';
import { conditionResultPairs, normalizeSynonyms, rareTokens, sharesConditionResult } from './quality.js';
import { contentWordsLost, crossSectionRestatementCandidates, sectionRestatementCandidates, verifyDraft } from './verify.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';
import type { Draft, DraftSentence } from './write-types.js';

const S = (text: string, srcIds: string[] = []): DraftSentence => ({ text, cardIds: [], ...(srcIds.length ? { srcIds } : {}) });
const at = (d: Draft, u: { s: number; p: number; q: number }) => d.sections[u.s].paragraphs[u.p][u.q].text;

// ── 실측 ──
const A1 = 'GPT-OSS 20B 모델은 VRAM 사용량이 12GB를 초과하여 병렬 확장이 제한될 수 있습니다.';
const A2 = '특히 GPT-OSS 20B 모델이 VRAM 12GB 이상을 요구하는 점을 고려하면, 메모리 여유가 부족한 환경에서는 병렬 처리 확장이 제한될 가능성이 높습니다.';
const B1 = '병렬 요청은 llama.cpp의 연속 배치 처리 구현을 기반으로 하며, 설정된 동시 요청 수를 넘어서면 대기열에 들어갑니다.';
const B2 = '요청 한계를 넘으면 큐잉되므로, 하드웨어 용량과 모델 크기를 고려한 병렬도 설정이 필수적입니다.';
const INTRO = '기존 큐잉 방식 대신 continuous batching을 통해 같은 모델에 대한 병렬 요청을 지원합니다.';

describe('동의어 정규화·수치단위', () => {
  it('대기열/큐잉/큐/queue가 같은 낱말로 정규화된다(한글 낱말 안의 큐는 그대로)', () => {
    expect(normalizeSynonyms('요청이 큐잉됩니다')).toContain('대기열');
    expect(normalizeSynonyms('요청이 큐에 쌓입니다')).toContain('대기열에');
    expect(normalizeSynonyms('request queue가 찹니다')).toContain('대기열');
    expect(normalizeSynonyms('큐브와 큐레이션')).toBe('큐브와 큐레이션');
  });
  it('활용형은 낱말 단위로 정규화되어 비낱말 조각이 손실 항목에 나오지 않는다(QA #3)', () => {
    expect(normalizeSynonyms('큐잉되므로, 설정이 필요합니다')).toBe('대기열, 설정이 필요합니다');
    expect(normalizeSynonyms('큐잉하면')).toBe('대기열');
    const lost = contentWordsLost(B2, B1);
    expect(lost.filter((w) => w.includes('대기열'))).toEqual([]);
    expect(lost).not.toContain('대기열되므');
  });
  it('rareTokens: 조사가 붙은 용량 단위("12GB를")도 수치+단위로 뽑고, "5분기"는 제외', () => {
    expect(rareTokens(A1).has('12gb')).toBe(true);
    expect(rareTokens(A2).has('12gb')).toBe(true);
    expect(rareTokens('올해 5분기 계획').has('5분')).toBe(false);
  });
  it('조건-결과 쌍: 두 실측 문장이 같은 쌍, 도입의 "기존 큐잉 방식 대신"은 쌍이 아니다', () => {
    expect(conditionResultPairs(B1).has('limit-queue')).toBe(true);
    expect(conditionResultPairs(B2).has('limit-queue')).toBe(true);
    expect(sharesConditionResult(B1, B2)).toBe(true);
    expect(sharesConditionResult(INTRO, B2)).toBe(false);
    // 숫자가 맞서면 다른 주장
    expect(sharesConditionResult('동시 요청이 8개를 넘으면 대기열에 들어갑니다.', '동시 요청이 16개를 넘으면 대기열에 들어갑니다.')).toBe(false);
  });
});

describe('절 안: 같은 고유명·수치단위 쌍(GPT-OSS 20B·12GB)', () => {
  const d = (a: string, b: string): Draft => ({ title: 't', sections: [{ role: 'tradeoff', heading: '한계', factIds: [], paragraphs: [[S(a)], [S('Ministral 3B 모델은 16개 동시 사용자까지 455 TPS를 유지했습니다.')], [S(b)]] }] });
  it('실측 쌍이 후보로 올라간다(뒤 문장을 정리하는 방향)', () => {
    const dr = d(A1, A2);
    const c = sectionRestatementCandidates(dr);
    expect(c.map((x) => [at(dr, x.earlier), at(dr, x.later)])).toContainEqual([A1, A2]);
  });
  it('오탐 방지: 같은 모델·수치를 쓰지만 다른 주장이면 후보가 아니다', () => {
    const other = '벤치마크에서 GPT-OSS 20B 모델은 12GB 메모리 카드에서 초당 40토큰을 냈습니다.';
    const dr = d(A1, other);
    expect(sectionRestatementCandidates(dr).map((x) => at(dr, x.later))).not.toContain(other);
    // 모델명만 같고 수치가 다르면 후보가 아니다
    const diff = 'GPT-OSS 20B 모델은 VRAM 사용량이 16GB를 초과하여 병렬 확장이 제한될 수 있습니다.';
    const dr2 = d(A1, diff);
    expect(sectionRestatementCandidates(dr2).map((x) => at(dr2, x.later))).not.toContain(diff);
  });
  it('오탐 방지(QA #2): 숫자 집합·고유명이 같아도 술어(결과)가 다른 주장이면 후보가 아니다', () => {
    for (const other of [
      'GPT-OSS 20B 모델은 12GB VRAM에서 안정적으로 동작했습니다.',
      'GPT-OSS 20B 모델은 12GB VRAM에서 안정적으로 동작한다고 합니다.',
    ]) {
      const dr = d(A1, other);
      expect(sectionRestatementCandidates(dr).map((x) => at(dr, x.later)), other).not.toContain(other);
    }
  });
});

describe('절 간: 요청 한계를 넘으면 대기열(큐잉)', () => {
  const draft = (later: string): Draft => ({
    title: 't',
    sections: [
      { role: 'intro', factIds: [], paragraphs: [[S(INTRO)]] },
      { role: 'concept', heading: 'Continuous Batching과 KV Cache 설정', factIds: [], paragraphs: [[S(B1)]] },
      { role: 'concept', heading: '다른 절', factIds: [], paragraphs: [[S('Unified KV Cache가 켜져 있으면 요청마다 자원을 동적으로 배분합니다.')]] },
      { role: 'tradeoff', heading: '성능 측정 조건과 한계점', factIds: [], paragraphs: [[S(later)]] },
      { role: 'opinion', heading: '남은 숙제', factIds: [], paragraphs: [[S('직접 확인하기 전에는 기본 설정으로 시작하는 것이 안전하다고 판단됩니다.')]] },
    ],
  });
  it('실측 쌍이 앞 절 문장을 남길 쪽으로 후보가 된다', () => {
    const dr = draft(B2);
    const c = crossSectionRestatementCandidates(dr).filter((x) => at(dr, x.later) === B2);
    expect(c.map((x) => at(dr, x.earlier))).toContain(B1);
  });
  it('오탐 방지: 큐나 한계를 말하지만 다른 주장이면 후보가 아니다', () => {
    for (const later of [
      '요청이 한계를 넘으면 메모리 부족 오류로 서버가 종료됩니다.', // 결과가 대기열이 아님
      '대기열에 쌓인 요청은 먼저 들어온 순서대로 처리됩니다.', // 넘음 표지 없음
      '큐에 들어간 요청 수는 대시보드에서 확인합니다.',
    ]) {
      const dr = draft(later);
      expect(crossSectionRestatementCandidates(dr).map((x) => at(dr, x.later)), later).not.toContain(later);
    }
  });
});

// ── 통합(모킹 LLM): 후보 → 판정(delete/merge) → mergeLosses → 대기열 문장 1개 ──
const URL1 = 'https://example.com/lms/blog';
const SRC = 'LM Studio 0.4 adds parallel processing. Parallel requests use continuous batching. Requests beyond the configured number of concurrent requests are queued. Parallelism should be set with hardware capacity and model size in mind.';
const SETUP = '설치는 터미널 한 줄이면 됩니다.';
const DEF = 'LM Studio 0.4 병렬 요청 처리를 정리했습니다.';
const OPINION = '솔직히 이 부분은 직접 확인해 봐야 할 것 같다는 생각이 듭니다.';
const OPINION2 = '제 생각엔 팀에서 써 볼 만한지는 직접 확인한 뒤에 판단해야 합니다.';
const MERGED_Q = '병렬 요청은 llama.cpp의 연속 배치 처리 구현을 기반으로 하며, 설정된 동시 요청 수를 넘어서면 대기열에 들어가므로 하드웨어 용량과 모델 크기를 고려한 병렬도 설정이 필수적입니다.';
const bundleQ = (): ResearchBundle => ({
  category: 'local',
  topic: { title: 'lms', url: URL1, sourceId: 'rss:lms', publishedAt: null },
  sources: [
    { url: URL1, title: 'Blog', text: SRC, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'rss:lms' },
    { url: 'https://blog.example/a', title: 'Blog2', text: 'Setup takes one line in a terminal.', images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'rss:blog' },
  ],
  facts: [
    { claim: '대기열', quote: 'Requests beyond the configured number of concurrent requests are queued.', url: URL1, sourceTitle: 'Blog', publishedAt: null },
    { claim: '설정', quote: 'Parallelism should be set with hardware capacity and model size in mind.', url: URL1, sourceTitle: 'Blog', publishedAt: null },
    { claim: '설치', quote: 'Setup takes one line in a terminal.', url: 'https://blog.example/a', sourceTitle: 'Blog2', publishedAt: null },
  ],
});
const draftQ = (): Draft => ({
  title: 'LM Studio 병렬 처리',
  sections: [
    { role: 'intro', factIds: ['F1'], paragraphs: [[S(DEF, ['S1'])]] },
    { role: 'concept', heading: '연속 배치 설정', factIds: ['F1'], paragraphs: [[S(B1, ['S1']), S(SETUP, ['S2'])]] },
    { role: 'tradeoff', heading: '성능 측정 조건과 한계점', factIds: ['F2'], paragraphs: [[S(B2, ['S1']), S(OPINION)]] },
    { role: 'opinion', heading: '내 생각', factIds: ['F1'], paragraphs: [[S(OPINION2)]] },
  ],
});
const llmQ = (action: 'merge' | 'delete') => mockLlm((m) => {
  if (sys(m).includes('있는지 확인하고 없으면 쓰는 중')) return JSON.stringify({ hasDefinition: true });
  if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
  if (sys(m).includes('팩트체크 리뷰어')) {
    const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
    return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: 'supported', noNewClaim: true, factual: x[3] !== '없음', cardIds: [], note: 'n', quote: x[4].includes('설치') ? 'Setup takes one line in a terminal.' : x[4].includes('하드웨어') && !x[4].includes('대기열') ? 'Parallelism should be set with hardware capacity and model size in mind.' : 'Requests beyond the configured number of concurrent requests are queued.', sourceId: x[4].includes('설치') ? 'S2' : 'S1' })) });
  }
  if (sys(m).includes('하나로 병합하는 중')) return JSON.stringify({ action: 'rewrite', text: `${MERGED_Q} [S1]` });
  if (sys(m).includes('뒤 문장에서 앞 문장에 이미 있는 내용만')) return JSON.stringify({ action: 'delete' });
  if (sys(m).includes('재진술 검수자')) {
    const lines = [...usr(m).matchAll(/^(\d+)\.\nA: (.*)\nB: (.*)$/gm)];
    return JSON.stringify({ results: lines.map((x) => ({ id: Number(x[1]), action: x[3].startsWith('요청 한계를 넘으면') ? action : 'keep' })) });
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
const flatTexts = (d: Draft) => d.sections.flatMap((s) => s.paragraphs.flat().map((x) => x.text));

describe('통합: 대기열 쌍(B1/B2)이 판정 → 병합으로 1문장', () => {
  for (const action of ['merge', 'delete'] as const) {
    it(`판정 ${action}: 대기열 문장 1개, 병렬도 설정·하드웨어·모델 크기 보존`, async () => {
      const r = await verifyDraft(bundleQ(), draftQ(), persona, { llm: llmQ(action), style: null });
      const out = flatTexts(r.draft);
      expect(out.filter((t) => /대기열|큐잉/.test(t))).toEqual([MERGED_Q]);
      expect(out).not.toContain(B2);
      expect(r.review.dedupTrace!.restate!.candidates).toBeGreaterThan(0);
    });
  }
});

describe('QA 3회차: 정규화·슬롯·절 안 분기', () => {
  it('#2 큐잉 활용형: 긍정 활용형은 낱말 하나로, 부정 어미는 뒤를 먹지 않고 보존', () => {
    expect(normalizeSynonyms('큐잉되므로 설정합니다')).toBe('대기열 설정합니다');
    expect(normalizeSynonyms('큐잉되지 않습니다')).toBe('대기열 되지 않습니다');
    expect(normalizeSynonyms('큐잉하지 않고 바로 처리합니다')).toBe('대기열 하지 않고 바로 처리합니다');
    expect(contentWordsLost('큐잉되지 않습니다', '대기열에 들어갑니다').some((w) => /대기열.+/.test(w))).toBe(false);
  });
  it('#3 queuing 표기도 대기열로', () => {
    expect(normalizeSynonyms('request queuing이 늘어납니다')).toContain('대기열');
    expect(normalizeSynonyms('queueing and queued requests')).toBe('대기열 and 대기열 requests');
  });
  it('#1 같은 절 안에서도 조건-결과 쌍이 후보가 되고, 결과가 다른 문장은 아니다', () => {
    const d = (later: string): Draft => ({ title: 't', sections: [{ role: 'concept', heading: '한계', factIds: [], paragraphs: [[S(B1)], [S('Ministral 3B 모델은 16개 동시 사용자까지 455 TPS를 유지했습니다.')], [S(later)]] }] });
    const dr = d(B2);
    expect(sectionRestatementCandidates(dr).map((x) => [at(dr, x.earlier), at(dr, x.later)])).toContainEqual([B1, B2]);
    const other = '요청이 한계를 넘으면 메모리 부족 오류로 서버가 종료됩니다.';
    const dr2 = d(other);
    expect(sectionRestatementCandidates(dr2).map((x) => at(dr2, x.later))).not.toContain(other);
  });
  it('#4 조건-결과 쌍은 뒤 문장당 슬롯 1개만 — 같은 뒤 문장의 겹침 큰 다른 후보가 밀려나지 않는다', () => {
    const B1b = '동시 요청 한도를 넘으면 큐에 쌓여 순서를 기다립니다.';
    const Y = '하드웨어 용량과 모델 크기를 고려해 병렬도 설정을 정해야 합니다.';
    const dr: Draft = { title: 't', sections: [
      { role: 'concept', heading: 'a', factIds: [], paragraphs: [[S(B1)]] },
      { role: 'concept', heading: 'b', factIds: [], paragraphs: [[S(B1b)]] },
      { role: 'concept', heading: 'c', factIds: [], paragraphs: [[S(Y)]] },
      { role: 'tradeoff', heading: 'd', factIds: [], paragraphs: [[S(B2)]] },
      { role: 'opinion', heading: 'e', factIds: [], paragraphs: [[S('직접 확인하기 전에는 기본 설정으로 시작하는 것이 안전하다고 판단됩니다.')]] },
    ] };
    const earlier = crossSectionRestatementCandidates(dr).filter((x) => at(dr, x.later) === B2).map((x) => at(dr, x.earlier));
    expect(earlier.length).toBeLessThanOrEqual(2);
    expect(earlier).toContain(Y);
    expect(earlier.filter((t) => t === B1 || t === B1b).length).toBe(1);
  });
});

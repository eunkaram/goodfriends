/** ai-social-intro-restate: 버전·빌드 번호가 한쪽에만 붙은 절 간 재진술 후보 + "~의 이미지를 넘어" 번역투 (2cVsTG13o7s, draft-1795759887193-qkt9uz 실측 문장) */
import { describe, it, expect } from 'vitest';
import { claimsDiffer, differsOnlyByVersion, findAiTells, translationeseReasons } from './quality.js';
import { crossSectionRestatementCandidates, verifyDraft } from './verify.js';
import type { Draft, DraftSentence } from './write-types.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';

const S = (text: string, srcIds: string[] = ['S1']): DraftSentence => ({ text, cardIds: [], ...(srcIds.length ? { srcIds } : {}) });

// 병합(절 단위 편집)으로 Build 3·0.4.0이 붙은 llmster 절의 첫 문장
const A = 'llmster는 GUI 의존성 없이 서버에서 실행되도록 패키징된 LM Studio 데스크톱 앱의 핵심 부분으로, LM Studio 0.4.0 Build 3에서 GUI가 없는 서버나 클라우드 인스턴스에서 실행 가능한 데몬 프로그램으로 도입되었습니다.';
const A_PLAIN = 'llmster는 GUI 의존성 없이 서버에서 실행되도록 패키징된 LM Studio 데스크톱 앱의 핵심 부분입니다.';
const B = 'llmster는 GUI 의존 없이 서버 네이티브로 패키징되어, 터미널 기반 워크플로우를 선호하는 경우 로컬 머신에서도 GUI 없이 실행할 수 있습니다.';
const INTRO = 'LM Studio가 데스크톱 앱의 이미지를 넘어 서버 네이티브 배포를 지원하기 시작한 0.4.0 릴리스를 읽게 된 계기는 GUI 없이 클라우드나 CI에서 LLM 추론 서버를 띄워야 하는 상황이었습니다.';

const draftOf = (first: string): Draft => ({
  title: 'LM Studio 0.4 서버 배포',
  sections: [
    { role: 'intro', factIds: [], paragraphs: [[S(INTRO, [])]] },
    { role: 'concept', heading: 'llmster 데몬과 병렬 처리의 핵심', factIds: [], paragraphs: [[S(first)]] },
    { role: 'concept', heading: '서버 배포 및 CLI 사용 흐름', factIds: [], paragraphs: [[S("llmster 데몬을 시작하는 명령어는 'lms daemon up'입니다."), S(B, [])]] },
  ],
});
const pairs = (d: Draft) => crossSectionRestatementCandidates(d).map((c) => [d.sections[c.earlier.s].paragraphs[c.earlier.p][c.earlier.q].text, d.sections[c.later.s].paragraphs[c.later.p][c.later.q].text]);

describe('절 간 재진술 후보 — 한쪽에만 버전·빌드 번호가 붙은 쌍', () => {
  it('회귀: 병합으로 0.4.0·Build 3이 붙은 첫 문장 ↔ CLI 절 "GUI 의존 없이 서버 네이티브로 패키징" 문장이 후보', () => {
    expect(claimsDiffer(A, B)).toBe(true); // 이전 기준에서는 숫자가 달라 후보에서 빠졌다
    expect(pairs(draftOf(A))).toContainEqual([A, B]);
  });
  it('번호가 붙기 전 문장은 원래도 후보', () => {
    expect(pairs(draftOf(A_PLAIN))).toContainEqual([A_PLAIN, B]);
  });
  it('differsOnlyByVersion: 버전·빌드 표기만 다르면 true, 숫자 자체가 다르거나 일반 숫자가 한쪽에만 있거나 부정이 맞서면 false', () => {
    expect(differsOnlyByVersion('LM Studio 0.4.0 Build 3에서 데몬이 도입되었습니다.', '데몬이 도입되었습니다.')).toBe(true);
    expect(differsOnlyByVersion('기본값은 4입니다.', '기본값은 8입니다.')).toBe(false);
    expect(differsOnlyByVersion('기본값은 4이고 0.4.0에서 바뀌었습니다.', '기본값이 바뀌었습니다.')).toBe(false);
    expect(differsOnlyByVersion('0.4.0에서 GUI 없이 실행됩니다.', 'GUI가 있어야 실행됩니다.')).toBe(false);
    expect(differsOnlyByVersion('데몬이 도입되었습니다.', '데몬이 도입되었습니다.')).toBe(false); // 숫자 차이가 없으면 해당 없음(claimsDiffer가 false)
  });
  it('빌드 번호는 한글 "빌드 N"도 버전 표기로 보고, 단위가 붙은 소수·점 1개 소수는 버전이 아니다', () => {
    expect(differsOnlyByVersion('LM Studio 0.4.2 빌드 2에서 추가되었습니다.', 'LM Studio에서 추가되었습니다.')).toBe(true);
    expect(differsOnlyByVersion('LM Studio 0.4.2 빌드 2에서 추가되었습니다.', 'LM Studio 0.4.0 Build 3에서 추가되었습니다.')).toBe(true);
    expect(differsOnlyByVersion('v2 릴리스에서 추가되었습니다.', '릴리스에서 추가되었습니다.')).toBe(true);
    expect(differsOnlyByVersion('이번 릴리스에서 지연 시간이 0.4배로 줄었습니다.', '이번 릴리스에서 지연 시간이 0.8배로 줄었습니다.')).toBe(false);
    expect(differsOnlyByVersion('처리 시간이 2.5초로 줄었습니다.', '처리 시간이 줄었습니다.')).toBe(false);
    expect(differsOnlyByVersion('점유율이 0.4%였습니다.', '점유율이 0.8%였습니다.')).toBe(false);
  });
  it('QA가 든 다른 주장 쌍은 번호가 한쪽에만 있어도 후보가 아니다(실측 초안 lms6 문장)', () => {
    const mk = (a: string, b: string): Draft => ({ title: 't', sections: [
      { role: 'concept', heading: 'x', factIds: [], paragraphs: [[S(a)]] },
      { role: 'concept', heading: 'y', factIds: [], paragraphs: [[S(b)]] },
    ] });
    const P1 = '병렬 요청 기능은 llama.cpp의 오픈 소스 연속 배치(continuous batching) 구현을 LM Studio의 llm-engine에 채택하여 지원됩니다.';
    const P2 = '0.4.0 릴리스 시점에는 병렬 요청 기능이 LM Studio의 llama.cpp 엔진에서만 지원되었습니다.';
    expect(pairs(mk(P1, P2))).toEqual([]);
    const Q1 = '병렬 요청 기능은 llama.cpp의 연속 배치 구현을 LM Studio의 llm-engine에 채택하여 지원됩니다.';
    const Q2 = 'MLX 지원은 0.4.2 빌드 2에서 MLX 엔진 1.0.0을 통해 병렬 요청을 위한 연속 배치 지원이 추가되었습니다.';
    expect(pairs(mk(Q1, Q2))).toEqual([]);
  });
});

describe('번역투 — "~의 이미지를 넘어"', () => {
  it('실측 도입 문장이 번역투로 걸리고 findAiTells가 그 문장 위치에 사유를 단다', () => {
    expect(translationeseReasons(INTRO)).toHaveLength(1);
    const tells = findAiTells(draftOf(A));
    const key = [...tells.keys()].find((k) => (tells.get(k) ?? []).some((r) => r.includes('이미지를 넘어')));
    expect(key).toBeDefined();
  });
  it('"넘어서는/넘어서"도 잡는다', () => {
    expect(translationeseReasons('LM Studio는 데스크톱 앱의 이미지를 넘어서는 배포 방식을 지원합니다.')).toHaveLength(1);
    expect(translationeseReasons('앱의 이미지를 넘어서 서버로 갑니다.')).toHaveLength(1);
  });
  it('정상 문장은 걸리지 않는다', () => {
    for (const t of [
      'LM Studio가 데스크톱 앱을 넘어 서버에서도 실행되도록 배포 방식을 넓혔습니다.',
      '이미지를 넘겨 받아 처리하는 모델입니다.',
      '단순한 도구를 넘어 플랫폼으로 자리 잡았습니다.',
      '앱의 이미지 파일을 넘어서는 크기라 업로드가 거절됩니다.',
      '이 모델은 이미지를 처리합니다.',
      '기업의 이미지를 벗어나 오픈소스 생태계로 들어왔습니다.',
    ]) expect(translationeseReasons(t), t).toEqual([]);
  });
});

// ── 둘째 후보 재판정: 첫 후보 병합이 거절돼도 진짜 짝이 판정된다 ─────────────────────
const INTRO2 = 'llmster는 GUI 의존 없이 서버 네이티브 패키징으로 배포되며, 터미널 워크플로우에서도 실행됩니다.';
const CMD = "llmster 데몬을 시작하는 명령어는 'lms daemon up'입니다.";
const MERGED = 'llmster는 GUI 의존성 없이 서버에서 실행되도록 패키징된 LM Studio 데스크톱 앱의 핵심 부분으로, LM Studio 0.4.0 Build 3에서 도입된 데몬이며, 터미널 기반 워크플로우를 선호하는 경우 로컬 머신에서도 GUI 없이 실행할 수 있습니다.';
const SRC1 = 'llmster is the core of LM Studio packaged to run on servers without GUI dependency. LM Studio 0.4.0 Build 3 introduced a daemon program that can run on servers or cloud instances without GUI. llmster is packaged server-native so users who prefer terminal-based workflows can run it on local machines without GUI. Start the daemon with lms daemon up.';
const bundle = {
  category: 'local',
  topic: { title: 'LM Studio 0.4.0', url: 'https://example.invalid/blog/0.4.0', sourceId: 'rss:x', publishedAt: null },
  sources: [
    { url: 'https://example.invalid/blog/0.4.0', title: 'LM Studio 0.4.0', text: SRC1, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'S1' },
    { url: 'https://example.invalid/changelog', title: 'Changelog', text: 'LM Studio 0.4.0 adds server deployment support.', images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'S2' },
  ],
  facts: [
    { claim: 'llmster 도입', quote: 'LM Studio 0.4.0 Build 3 introduced a daemon program', url: 'https://example.invalid/blog/0.4.0', sourceTitle: 'LM Studio 0.4.0', publishedAt: null },
    { claim: '서버 네이티브 패키징', quote: 'llmster is packaged server-native', url: 'https://example.invalid/blog/0.4.0', sourceTitle: 'LM Studio 0.4.0', publishedAt: null },
  ],
};
function llmFor(firstAction: 'merge' | 'keep') {
  return mockLlm((m) => {
    const s = sys(m);
    if (s.includes('있는지 확인하고 없으면 쓰는 중')) return JSON.stringify({ hasDefinition: true });
    if (s.includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (s.includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[4].trim(), verdict: 'supported', noNewClaim: true, factual: l[3] !== '없음', cardIds: [], note: 'n', quote: 'llmster is packaged server-native', sourceId: 'S1' })) });
    }
    if (s.includes('하나로 병합하는 중')) {
      const body = usr(m);
      if (body.includes(A) && body.includes(B)) return JSON.stringify({ action: 'rewrite', text: MERGED });
      return 'nope'; // 도입 문장과의 병합은 받지 못한다
    }
    if (s.includes('절 단위 편집')) {
      const tail = usr(m).split('<문단목록>\n')[1];
      const paras = tail ? tail.split('\n</문단목록>')[0].split(/^문단\d+:\n/m).filter((x) => x.trim()) : [];
      return JSON.stringify({ paragraphs: paras.map((p) => p.split('\n').filter(Boolean).map((l) => l.replace(/^\d+\. /, ''))) });
    }
    if (s.includes('재진술 검수자')) {
      const lines = [...usr(m).matchAll(/^(\d+)\.\nA: (.*)\nB: (.*)$/gm)];
      return JSON.stringify({ results: lines.map((l) => ({ id: Number(l[1]), action: l[3] === B ? (l[2].trim() === INTRO2 ? firstAction : 'merge') : 'keep' })) });
    }
    if (s.includes('중복 검수자')) return JSON.stringify({ groups: [] });
    if (s.includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
    return undefined;
  });
}
const introDraft = (): Draft => ({
  title: '서버 배포용 추론 데몬 도입',
  sections: [
    { role: 'intro', factIds: [], paragraphs: [[S(INTRO2)]] },
    { role: 'concept', heading: 'llmster 데몬과 병렬 처리의 핵심', factIds: [], paragraphs: [[S(A)]] },
    { role: 'concept', heading: '서버 배포 및 CLI 사용 흐름', factIds: [], paragraphs: [[S(CMD), S(B)]] },
  ],
});
const flat = (d: Draft) => d.sections.flatMap((s) => s.paragraphs.flat().map((x) => x.text));

describe('같은 뒤 문장의 첫 후보 병합이 거절되면 둘째 후보를 재판정', () => {
  it('도입 문장과의 병합이 거절돼도 llmster 절 문장과의 쌍이 판정·병합된다', async () => {
    const r = await verifyDraft(bundle, introDraft(), persona, { llm: llmFor('merge'), style: null });
    const judged = r.review.dedupTrace?.restate?.judged ?? [];
    const first = judged.find((j) => j.earlier.trim() === INTRO2 && j.later === B);
    expect(first?.outcome).toBe('merge-rejected');
    const second = judged.find((j) => j.earlier === A && j.later === B);
    expect(second?.outcome).toBe('merged');
    expect(second?.why).toContain('재판정');
    const out = flat(r.draft);
    expect(out).toContain(MERGED);
    expect(out).not.toContain(B);
    expect(out.filter((t) => t.includes('패키징')).length).toBeLessThanOrEqual(2); // 도입 문장 + 병합문
  });
  it('재판정 전에 남은 호출 예산이 모자라면 건너뛰고 note에 남긴다(초안은 폐기되지 않음)', async () => {
    const base = llmFor('merge');
    let merges = 0;
    const llm = { calls: base.calls, chat: (m: any, j?: boolean, o?: any) => { if (sys(m).includes('하나로 병합하는 중')) merges++; return base.chat(m, j, o); } };
    const r = await verifyDraft(bundle, introDraft(), persona, { llm, style: null, callsLeft: () => (merges >= 1 ? 8 : 200) /* 재판정 1쌍 추정 9회보다 1회 모자란다 */ });
    const rt = r.review.dedupTrace!.restate!;
    expect(rt.note ?? '').toContain('둘째 후보 재판정 생략');
    const second = (rt.judged ?? []).find((j) => j.earlier === A && j.later === B);
    expect(second?.outcome).toBe('skipped');
    expect(flat(r.draft)).toContain(B);
  });
  it('첫 후보가 keep이면 둘째가 처음부터 판정되고 재판정은 없다', async () => {
    const r = await verifyDraft(bundle, introDraft(), persona, { llm: llmFor('keep'), style: null });
    const second = (r.review.dedupTrace?.restate?.judged ?? []).find((j) => j.earlier === A && j.later === B);
    expect(second?.outcome).toBe('merged');
    expect(second?.why ?? '').not.toContain('재판정');
  });
});

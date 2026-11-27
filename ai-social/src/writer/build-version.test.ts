/** ai-social-version-anchor: 버전 없는 "빌드 N"에 근거 출처 버전 보강 (LM Studio 0.4.2 changelog 실측) */
import { describe, it, expect } from 'vitest';
import { anchorBuildVersion, resolveBuildVersion, versionsOfSource } from './build-version.js';
import { applyDeterministicFixes, type ReviewReport } from './verify.js';
import type { Draft } from './write-types.js';
import type { ResearchSource } from './types.js';

const SENT = 'MLX 엔진의 경우 빌드 2에서 mlx-engine 1.0.0을 통해 연속 배치 처리 지원이 추가되었습니다.';
const SENT_OK = 'MLX 엔진의 경우 0.4.2 빌드 2에서 mlx-engine 1.0.0을 통해 연속 배치 처리 지원이 추가되었습니다.';

const CHANGELOG = {
  url: 'https://lmstudio.ai/changelog/lmstudio/lmstudio-v0.4.2',
  title: 'Changelog • LM Studio 0.4.2',
  text: 'LM Studio 0.4.2 February 6, 2026 · Build 2 Introducing Parallel Requests with MLX! Added support for continuous batching in mlx-engine 1.0.0',
};
const BLOG = {
  url: 'https://lmstudio.ai/blog/0.4.0',
  title: 'Introducing LM Studio 0.4.0',
  text: 'Introducing LM Studio 0.4.0 January 27, 2026 Build 2 release notes tab, settings page. Build 15 n_parallel for llama.cpp, MLX coming later.',
};

describe('versionsOfSource', () => {
  it('URL 경로·제목에서 버전을 뽑는다', () => {
    expect(versionsOfSource(CHANGELOG)).toEqual(['0.4.2']);
    expect(versionsOfSource(BLOG)).toEqual(['0.4.0']);
    expect(versionsOfSource({ url: 'https://habr.com/en/articles/991282/', title: 'ROCm vs Vulkan' })).toEqual([]);
  });
});

describe('anchorBuildVersion', () => {
  it('실측 문장: 근거 출처가 0.4.2 하나면 "0.4.2 빌드 2"로 보강', () => {
    const r = anchorBuildVersion(SENT, [CHANGELOG]);
    expect(r.text).toBe(SENT_OK);
    expect(r.changes).toEqual([{ build: '빌드 2', version: '0.4.2' }]);
  });
  it('영문 Build N도 같은 방식', () => {
    expect(anchorBuildVersion('MLX batching landed in Build 2.', [CHANGELOG]).text).toBe('MLX batching landed in 0.4.2 Build 2.');
  });
  it('원문에 그 빌드 번호가 없는 출처는 후보가 아니다', () => {
    expect(anchorBuildVersion(SENT, [CHANGELOG, { ...BLOG, text: 'Build 15 only' }]).text).toBe(SENT_OK);
  });
  it('이미 버전이 앞에 있으면 불변', () => {
    for (const s of ['0.4.2 빌드 2에서 추가', 'v0.4.2의 빌드 2에서 추가', 'LM Studio 0.4.2 버전 빌드 2에서 추가']) {
      expect(anchorBuildVersion(s, [CHANGELOG]).text).toBe(s);
    }
  });
  it('후보 출처가 둘(0.4.0·0.4.2 모두 Build 2)이면 Build 2 절 내용이 문장과 맞는 쪽(0.4.2)만 채택, 0.4.0은 안 붙는다', () => {
    expect(anchorBuildVersion(SENT, [BLOG, CHANGELOG]).text).toBe(SENT_OK);
    expect(anchorBuildVersion(SENT, [CHANGELOG, BLOG]).text).toBe(SENT_OK);
    expect(anchorBuildVersion(SENT, [BLOG, CHANGELOG]).text).not.toContain('0.4.0');
  });
  it('특정 불가: 내용 점수가 0이거나 동점이면 불변', () => {
    expect(resolveBuildVersion('2', [CHANGELOG, BLOG])).toBeNull();
    expect(anchorBuildVersion('빌드 2에서 바뀌었습니다.', [CHANGELOG, BLOG]).text).toBe('빌드 2에서 바뀌었습니다.');
    const twin = { ...BLOG, text: 'Build 2 MLX mlx-engine 1.0.0 notes' };
    expect(anchorBuildVersion(SENT, [CHANGELOG, twin]).text).toBe(SENT);
  });
  it('Build N 절은 다음 Build 헤더 전까지만 본다(다음 절의 MLX는 세지 않는다)', () => {
    const blog = { ...BLOG, text: 'Build 2 release notes tab. Build 15 MLX mlx-engine 1.0.0 n_parallel.' };
    expect(anchorBuildVersion(SENT, [blog, CHANGELOG]).text).toBe(SENT_OK);
  });
  it('버전이 조사·이후 등과 결합돼 앞에 있으면 불변', () => {
    for (const s of ['LM Studio 0.4.2에서 빌드 2가 추가되었습니다.', '0.4.2의 빌드 2', '0.4.2 이후 빌드 2부터', '0.4.2부터 빌드 2', 'LM Studio 0.4.2는 MLX를 지원하며 빌드 2에서 mlx-engine이 들어왔습니다.']) {
      expect(anchorBuildVersion(s, [CHANGELOG]).text).toBe(s);
    }
  });
  it('후보 출처가 하나여도 그 Build N 절에 문장 내용이 없으면 불변(0.4.0 블로그만 남은 경우)', () => {
    expect(anchorBuildVersion(SENT, [BLOG]).text).toBe(SENT);
    expect(anchorBuildVersion(SENT, [BLOG]).text).not.toContain('0.4.0');
  });
  it('이미 보강된 문장을 다시 돌려도 그대로(멱등)', () => {
    expect(anchorBuildVersion(SENT_OK, [CHANGELOG]).text).toBe(SENT_OK);
    expect(anchorBuildVersion(SENT_OK, [BLOG]).text).toBe(SENT_OK);
  });
  it('"배"는 뒤에 한글이 이어지지 않을 때만 수량(배포·배치는 빌드 번호 뒤 낱말)', () => {
    expect(anchorBuildVersion('MLX 빌드 2배 빨라졌습니다.', [CHANGELOG]).text).toBe('MLX 빌드 2배 빨라졌습니다.');
    expect(anchorBuildVersion('MLX 빌드 2 배포에서 mlx-engine 1.0.0을 썼습니다.', [CHANGELOG]).text).toBe('MLX 0.4.2 빌드 2 배포에서 mlx-engine 1.0.0을 썼습니다.');
  });
  it('수량 단위가 뒤따르면 빌드 번호가 아니다', () => {
    for (const s of ['MLX 빌드 2회 실행했습니다.', 'MLX 빌드 2개를 비교했습니다.', '빌드 2번 돌렸습니다.', '빌드 2차 시도']) {
      expect(anchorBuildVersion(s, [CHANGELOG]).text).toBe(s);
    }
  });
  it('넣을 버전이 근거 본문(text·카드 quote)에 없고 URL·제목에만 있으면 불변, quote에 있으면 보강', () => {
    const noVer = { ...CHANGELOG, text: 'Build 2 Introducing Parallel Requests with MLX! mlx-engine 1.0.0' };
    expect(anchorBuildVersion(SENT, [noVer]).text).toBe(SENT);
    expect(anchorBuildVersion(SENT, [{ ...noVer, quotes: ['LM Studio 0.4.2 Build 2'] }]).text).toBe(SENT_OK);
  });
  it('특정 불가: 근거 없음·출처에 버전 없음·원문에 빌드 번호 없음이면 불변', () => {
    expect(anchorBuildVersion(SENT, []).text).toBe(SENT);
    expect(anchorBuildVersion(SENT, [{ url: 'https://x.com/a', title: 'x', text: 'Build 2' }]).text).toBe(SENT);
    expect(anchorBuildVersion('빌드 3에서 추가', [CHANGELOG]).text).toBe('빌드 3에서 추가');
  });
  it('"Build 20.4.2" 같은 붙은 숫자는 Build 2로 보지 않는다', () => {
    const src = { ...CHANGELOG, text: 'LM Studio 0.4.2 February 6, 2026 Build 20.4.2 - Release Notes' };
    expect(anchorBuildVersion(SENT, [src]).text).toBe(SENT);
  });
  it('백틱 코드·URL 안, 한글 낱말 일부("재빌드 2")는 건드리지 않는다', () => {
    expect(anchorBuildVersion('`make 빌드 2` 와 https://x.com/빌드 2 를 본다', [CHANGELOG]).text).toBe('`make 빌드 2` 와 https://x.com/빌드 2 를 본다');
    expect(anchorBuildVersion('재빌드 2회 한다', [CHANGELOG]).text).toBe('재빌드 2회 한다');
  });
});

describe('applyDeterministicFixes — 빌드 버전 보강', () => {
  const sources = [
    { ...BLOG, sourceId: 'rss:a' },
    { ...CHANGELOG, sourceId: 'rss:b' },
  ] as unknown as ResearchSource[];
  const mk = (srcIds: string[], cardIds: string[] = []): Draft => ({
    title: '제목',
    sections: [{ heading: '소개', role: 'concept', factIds: [], paragraphs: [[
      { text: SENT, cardIds, srcIds },
      { text: '$ make 빌드 2', cardIds: [], code: true } as any,
    ]] }],
  } as any);
  const mkReview = () => ({ sentences: [{ sentence: SENT }], fixes: [] }) as unknown as ReviewReport;

  it('[S2] 근거(changelog)면 보강하고 review.fixes·deterministicFixes에 남긴다', () => {
    const d = mk(['S2']);
    const rv = mkReview();
    applyDeterministicFixes(d, rv, undefined, { cards: new Map(), sources });
    expect(d.sections[0].paragraphs[0][0].text).toBe(SENT_OK);
    expect(d.sections[0].paragraphs[0][1].text).toBe('$ make 빌드 2');
    expect(rv.sentences[0].sentence).toBe(SENT_OK);
    expect(rv.fixes[0].after).toBe(SENT_OK);
    expect(rv.deterministicFixes?.buildVersions).toEqual([{ before: '빌드 2', after: '0.4.2 빌드 2', version: '0.4.2' }]);
  });
  it('카드 근거(F1 → changelog URL)도 같은 결과', () => {
    const d = mk([], ['F1']);
    const cards = new Map([['F1', { id: 'F1', card: { url: CHANGELOG.url } }]]) as any;
    applyDeterministicFixes(d, mkReview(), undefined, { cards, sources });
    expect(d.sections[0].paragraphs[0][0].text).toBe(SENT_OK);
  });
  it('실측 구성: cardIds·srcIds 없음 + 절 factIds에 0.4.0 블로그 카드와 changelog 카드 → 0.4.2 빌드 2 (0.4.0 아님)', () => {
    const d = mk([]);
    d.sections[0].factIds = ['F1', 'F2'];
    const rv = mkReview();
    const cards = new Map([
      ['F1', { id: 'F1', card: { url: BLOG.url, quote: 'When loading a model, you can now select n_parallel' } }],
      ['F2', { id: 'F2', card: { url: CHANGELOG.url, quote: 'Introducing Parallel Requests with MLX! Added support for continuous batching in mlx-engine 1.0.0' } }],
    ]) as any;
    applyDeterministicFixes(d, rv, undefined, { cards, sources });
    expect(d.sections[0].paragraphs[0][0].text).toBe(SENT_OK);
    // 보강한 버전은 근거 본문에 실제로 있다(기계 대조가 같은 증거로 통과 — 재평가 없이도 안전한 이유)
    expect(CHANGELOG.text).toContain(rv.deterministicFixes!.buildVersions![0].version);
  });
  it('late 경로 재현: 무효 카드(changelog) 제거 후 factIds가 0.4.0 블로그 카드뿐이면 불변, 이미 보강된 문장은 그대로', () => {
    const cards = new Map([
      ['F4', { id: 'F4', card: { url: BLOG.url, quote: 'When loading a model, you can now select n_parallel' } }],
      ['F5', { id: 'F5', card: { url: BLOG.url, quote: 'This is supported for LM Studio\'s llama.cpp engine, with MLX coming later.' } }],
    ]) as any;
    const d = mk([]);
    d.sections[0].factIds = ['F4', 'F5'];
    applyDeterministicFixes(d, mkReview(), undefined, { cards, sources });
    expect(d.sections[0].paragraphs[0][0].text).toBe(SENT);
    const d2 = mk([]);
    d2.sections[0].factIds = ['F4', 'F5'];
    d2.sections[0].paragraphs[0][0].text = SENT_OK;
    applyDeterministicFixes(d2, mkReview(), undefined, { cards, sources });
    expect(d2.sections[0].paragraphs[0][0].text).toBe(SENT_OK);
  });
  it('근거 집합 밖 출처만 해당하면 불변(0.4.0 블로그만 근거면 문장 내용이 안 맞아도 단일 후보로 0.4.0이 붙지 않게 내용 확인은 안 하지만 버전은 그 출처 것)', () => {
    const d = mk(['S1']);
    applyDeterministicFixes(d, mkReview(), undefined, { cards: new Map(), sources });
    // 블로그 본문에 0.4.0이 없으므로 보강하지 않는다
    expect(d.sections[0].paragraphs[0][0].text).toBe(SENT);
  });
  it('근거 맥락(evidence)을 주지 않으면 불변', () => {
    const d = mk(['S2']);
    applyDeterministicFixes(d, mkReview());
    expect(d.sections[0].paragraphs[0][0].text).toBe(SENT);
  });
});

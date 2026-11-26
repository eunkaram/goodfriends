/**
 * ai-social-fix-dup: 수정 결과가 바로 옆 문단 문장의 되풀이면 채택하지 않고, 같은 사실의 표현 차이(부정 조건↔"~까지")도 dedup이 잡는다.
 * 실측 문장은 pfDlGcIHonQ (LLM·네트워크 모킹).
 */
import { describe, it, expect } from 'vitest';
import { isNearDuplicate, restatementScore, REWRITE_DUPLICATE_THRESHOLD, claimsDiffer } from './quality.js';
import { keywordRestates, sectionRestatementCandidates, verifyDraft } from './verify.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { Draft, DraftSentence } from './write-types.js';

const S = (text: string, cardIds: string[] = []): DraftSentence => ({ text, cardIds });
// 본문 문장은 정규화(마침표·공백 무시)해 비교한다 — polish가 마침표를 붙이므로 원문 상수와 완전일치 비교는 삭제를 검증하지 못한다
const norm = (x: string) => x.replace(/[\s.。]+/g, '');
const flat = (d: Draft) => d.sections.flatMap((sec) => sec.paragraphs.flat()).map((s) => norm(s.text));

// 실측 문장
// 실측은 "README에 적힌 설치 및 실행 명령은 다음과 같습니다."(출처 종류 오류). 목록 예고 문장은 결정적 정리로 먼저 빠지므로 같은 위반의 다른 문장을 쓴다
const BAD = 'Ollama 설치와 실행 방법은 README에 적혀 있습니다.';
const FIXED = '자료에서는 업데이트 후 서버를 재시작하지 않으면 이전 바이너리가 계속 사용된다고 안내합니다';
const NEIGHBOR = 'Ollama 업데이트 후 실행 중인 서버 프로세스는 재시작할 때까지 이전 바이너리를 유지합니다.';
const GOOD = '논문은 새 방법이 MMLU에서 개선됐다고 보고한다.';
const OTHER = '논문 쪽 수치는 더 확인이 필요하다.';

describe('실측 쌍 판정', () => {
  it('기존 기준(isNearDuplicate·restatementScore)은 이 쌍을 놓친다 — 부정 표지가 갈리고 2-gram 유사도 0.35', () => {
    expect(isNearDuplicate(FIXED, NEIGHBOR, REWRITE_DUPLICATE_THRESHOLD)).toBe(false);
    expect(claimsDiffer(FIXED, NEIGHBOR)).toBe(true);
    expect(restatementScore(FIXED, NEIGHBOR).candidate).toBe(false);
  });
  it('keywordRestates는 잡고, 숫자가 다르거나 겹침이 적으면 거르지 않는다/거른다', () => {
    expect(keywordRestates(FIXED, NEIGHBOR)).toBe(true);
    expect(keywordRestates(NEIGHBOR, FIXED)).toBe(true);
    // 숫자가 다르면 다른 주장
    expect(keywordRestates('업데이트 후 서버를 재시작하지 않으면 이전 바이너리가 3일 동안 사용됩니다', '업데이트 후 서버 프로세스는 재시작할 때까지 이전 바이너리를 5일 유지합니다')).toBe(false);
    // 같은 주제어 몇 개만 공유하면 아니다
    expect(keywordRestates(FIXED, 'Ollama 업데이트 후 실행되는 모델 목록은 ollama list 명령으로 확인합니다.')).toBe(false);
    expect(keywordRestates(FIXED, GOOD)).toBe(false);
    // 반의어·시점 차이(QA 반례)는 같은 사실이 아니다
    expect(keywordRestates('로컬 모델은 메모리를 많이 사용합니다', '로컬 모델은 메모리를 적게 사용합니다')).toBe(false);
    expect(keywordRestates('이번 버전에서 MLX 백엔드를 기본으로 사용합니다', '이전 버전에서 MLX 백엔드를 기본으로 사용합니다')).toBe(false);
    expect(keywordRestates('새 런타임은 메모리 사용량이 늘어나고 서버 프로세스를 재시작합니다', '새 런타임은 메모리 사용량이 줄어들고 서버 프로세스를 재시작합니다')).toBe(false);
    expect(keywordRestates('서버 설정에서 캐시 기능을 활성화하고 모델 로딩 옵션을 지정합니다', '서버 설정에서 캐시 기능을 비활성화하고 모델 로딩 옵션을 지정합니다')).toBe(false);
    // 반대 주장(QA 반례): 조건부 필요 ↔ 조건 무관 유지
    expect(keywordRestates('업데이트 후 서버를 재시작하지 않으면 이전 바이너리가 계속 사용됩니다.', '업데이트 뒤 서버를 재시작해도 예전 바이너리는 그대로 남아 있습니다.')).toBe(false);
    expect(keywordRestates('업데이트 후 서버를 재시작하지 않으면 이전 바이너리가 계속 사용됩니다.', '업데이트 후 서버 프로세스는 반대로 이전 바이너리를 계속 사용합니다.')).toBe(false);
  });
  it('절 안 재진술 후보: 다른 문단의 이 인접 쌍이 후보로 올라온다(앞 문장 기준)', () => {
    const d: Draft = { title: 't', sections: [{ heading: '업데이트 절차', factIds: ['F1'], paragraphs: [[S('MLX 엔진으로 모델을 실행하려면 최신 버전을 내려받습니다.', ['F1']), S(FIXED)], [S(NEIGHBOR, ['F1'])]] }] };
    const c = sectionRestatementCandidates(d);
    expect(c).toHaveLength(1);
    expect(c[0].earlier).toMatchObject({ p: 0, q: 1 });
    expect(c[0].later).toMatchObject({ p: 1, q: 0 });
  });
});

function bundle() {
  const b = makeBundle();
  b.sources[0].text = `${b.sources[0].text}\nAfter an update, the running server process keeps the old binary until it is restarted.`;
  return b;
}

function llmWith(o: { groups?: number[][]; review?: (t: string) => Record<string, unknown>; fixer?: () => string; judge?: (a: string, b: string) => string; merger?: () => string }) {
  return mockLlm((m) => {
    if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[4].trim(), cardIds: [], factual: l[3] !== '없음', noNewClaim: true, verdict: 'supported', note: 'n', ...(o.review?.(l[4].trim()) ?? {}) })) });
    }
    if (sys(m).includes('고치는 중')) return (o.fixer ?? (() => JSON.stringify({ action: 'delete' })))();
    if (sys(m).includes('하나로 병합하는 중')) return (o.merger ?? (() => JSON.stringify({ action: 'delete' })))();
    if (sys(m).includes('재진술 검수자')) {
      const lines = [...usr(m).matchAll(/^(\d+)\.\nA: (.*)\nB: (.*)$/gm)];
      return JSON.stringify({ results: lines.map((l) => ({ id: Number(l[1]), action: o.judge ? o.judge(l[2], l[3]) : 'keep' })) });
    }
    if (sys(m).includes('절 단위 편집')) {
      const paras = usr(m).split('<문단목록>\n')[1].split('\n</문단목록>')[0].split(/^문단\d+:\n/m).filter((x) => x.trim());
      return JSON.stringify({ paragraphs: paras.map((p) => p.split('\n').filter(Boolean).map((l) => l.replace(/^\d+\. /, ''))) });
    }
    if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: o.groups ?? [] });
    if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
    if (sys(m).includes('이어 쓰는 중')) return JSON.stringify({ action: 'rewrite', text: '' });
    if (sys(m).includes('있는지 확인하고 없으면 쓰는 중')) return JSON.stringify({ hasDefinition: true });
    return undefined;
  });
}

const draftOf = (paragraphs: DraftSentence[][]): Draft => ({ title: 'Ollama를 읽다가', sections: [{ heading: '업데이트 절차', factIds: ['F1', 'F2', 'F3'], paragraphs }] });

describe('수정 결과 채택 전 중복 검사', () => {
  it('실측: 수정 결과가 바로 옆 문단 문장의 되풀이면 채택하지 않고 삭제로 처리한다', async () => {
    const llm = llmWith({
      review: (t) => (t === BAD ? { verdict: 'unsupported' } : {}),
      fixer: () => JSON.stringify({ action: 'rewrite', text: FIXED }),
    });
    const r = await verifyDraft(bundle(), draftOf([[S(GOOD, ['F3']), S(BAD)], [S(NEIGHBOR, ['F2'])]]), persona, { llm, style: null });
    const out = flat(r.draft);
    expect(out).not.toContain(norm(FIXED));
    expect(out).not.toContain(norm(BAD));
    expect(out).toContain(norm(NEIGHBOR));
    expect(r.review.fixes.some((f) => f.before === BAD && f.after === null)).toBe(true);
  });

  it('중복이 아닌 수정은 그대로 채택한다', async () => {
    const fixed = '이 논문은 MMLU 점수를 기준으로 새 방법을 평가한다.';
    const llm = llmWith({
      review: (t) => (t === BAD ? { verdict: 'unsupported' } : {}),
      fixer: () => JSON.stringify({ action: 'rewrite', text: fixed }),
    });
    const r = await verifyDraft(bundle(), draftOf([[S(GOOD, ['F3']), S(BAD)], [S(NEIGHBOR, ['F2'])]]), persona, { llm, style: null });
    const out = flat(r.draft);
    expect(out).toContain(norm(fixed));
    expect(out).not.toContain(norm(BAD));
    expect(r.review.fixes.some((f) => f.before === BAD && f.after === fixed)).toBe(true);
  });
});

describe('dedup: 병합이 표현 차이 손실로 거절돼도 근거 표식 없는 재진술은 남지 않는다', () => {
  it('앞 문장(표식 없음)과 뒤 문장(표식 있음)이 같은 사실이면 병합 거절 뒤 표식 없는 쪽만 지운다', async () => {
    const llm = llmWith({
      review: (t) => (t === FIXED ? { factual: false } : {}),
      judge: () => 'merge',
      merger: () => JSON.stringify({ action: 'rewrite', text: '업데이트 후 서버 프로세스는 재시작할 때까지 이전 바이너리를 유지합니다. [F2]' }), // "않으면" 부정·"계속" 손실로 거절
    });
    const r = await verifyDraft(bundle(), draftOf([[S(GOOD, ['F3']), S(FIXED)], [S(NEIGHBOR, ['F2'])]]), persona, { llm, style: null });
    const out = flat(r.draft);
    expect(out).toContain(norm(NEIGHBOR));
    expect(out).not.toContain(norm(FIXED));
    // 기록 일치: 병합 기록은 적용된 삭제로 남고 restate 판정 결과도 deleted
    const tr = r.review.dedupTrace!;
    expect(tr.merges.some((m) => m.result === 'merged' && m.reason?.includes('근거 표식 없는 재진술'))).toBe(true);
    expect(tr.restate!.judged![0].outcome).toBe('deleted');
    expect(r.review.fixes.some((f) => norm(f.before) === norm(FIXED) && f.after === null)).toBe(true);
    // 기록의 kept는 실제로 남는 문장(표식 있는 구성원), removed는 지운 문장
    const rec = r.review.voiceDedup!.find((x) => x.action === 'delete')!;
    expect(norm(rec.kept)).toBe(norm(NEIGHBOR));
    expect(norm(rec.removed)).toBe(norm(FIXED));
  });

  it('final 단계 호출부도 drop을 적용하고 기록한다(첫 병합 시도는 응답 없음 → 마지막 평가의 묶음 병합이 손실 거절)', async () => {
    let n = 0;
    const llm = llmWith({
      groups: [[2, 3]],
      review: (t) => (t === FIXED ? { factual: false } : {}),
      merger: () => (++n === 1 ? JSON.stringify({ action: 'delete' }) : JSON.stringify({ action: 'rewrite', text: '업데이트 후 서버 프로세스는 재시작할 때까지 이전 바이너리를 유지합니다. [F2]' })),
    });
    const r = await verifyDraft(bundle(), draftOf([[S(GOOD, ['F3']), S(FIXED)], [S(NEIGHBOR, ['F2'])]]), persona, { llm, style: null });
    const out = flat(r.draft);
    expect(out).not.toContain(norm(FIXED));
    expect(out).toContain(norm(NEIGHBOR));
    const m = r.review.dedupTrace!.merges.filter((x) => x.stage === 'final');
    expect(m.some((x) => x.result === 'merged' && x.reason?.includes('근거 표식 없는 재진술'))).toBe(true);
    const rec = r.review.voiceDedup!.find((x) => x.action === 'delete')!;
    expect(norm(rec.kept)).toBe(norm(NEIGHBOR));
    expect(norm(rec.removed)).toBe(norm(FIXED));
  });

  it('두 문장 모두 표식이 있으면 병합 거절 시 그대로 둔다(근거 있는 정보는 지우지 않는다)', async () => {
    const llm = llmWith({
      judge: () => 'merge',
      merger: () => JSON.stringify({ action: 'rewrite', text: '업데이트 후 서버 프로세스는 재시작할 때까지 이전 바이너리를 유지합니다. [F2]' }),
    });
    const r = await verifyDraft(bundle(), draftOf([[S(GOOD, ['F3']), S(FIXED, ['F2'])], [S(NEIGHBOR, ['F2'])]]), persona, { llm, style: null });
    const out = flat(r.draft);
    expect(out).toContain(norm(FIXED));
    expect(out).toContain(norm(NEIGHBOR));
  });
});

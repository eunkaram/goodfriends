import { describe, it, expect } from 'vitest';
import { alignVersions, applySwaps, fixAttributionHedge, cheapPolish, cheapReportIsEmpty, mergeCheapReports, maskProtected, splitRunOnSentence, fixEnglishMix, pushSwap, glossMap, splitCondition, toConnective, type CheapPolishDeps } from './cheap-polish.js';
import { editorWordsLost, extractTokens, mergeLosses } from './verify.js';
import { fixTerms } from './quality.js';
import type { Draft, DraftSentence } from './write-types.js';

const deps: CheapPolishDeps = { mergeLosses, editorWordsLost, extractTokens };
const S = (text: string, cardIds: string[] = []): DraftSentence => ({ text, cardIds });
const draftOf = (...secs: DraftSentence[][][]): Draft => ({
  title: '제목',
  sections: secs.map((paragraphs, i) => ({ heading: `절${i}`, factIds: [], paragraphs })),
});
const textsOf = (d: Draft) => d.sections.map((sec) => sec.paragraphs.map((p) => p.map((x) => x.text)));

const A = 'Unified KV Cache 옵션이 활성화되면 사전 할당된 자원을 요청별로 하드 분할하지 않고 유연하게 분배할 수 있습니다.';
const B = 'Unified KV Cache가 활성화되면 요청별 리소스 할당이 고정되지 않아 추가 메모리 오버헤드 없이 병렬 처리가 가능합니다.';

describe('cheapPolish (a) 인접 같은 주어·조건 문장', () => {
  it('실측: 같은 조건 두 문장이 새 정보를 서로 가지면 한 문장으로 결합(정보 손실 없음)', () => {
    const d = draftOf([[S('도입 문장입니다.'), S('둘째 문장입니다.')], [S(A, ['F1']), S(B, ['F2'])]]);
    const { report } = cheapPolish(d, deps);
    const para = d.sections[0].paragraphs[1];
    expect(para).toHaveLength(1);
    expect(para[0].text).toBe(
      'Unified KV Cache 옵션이 활성화되면 사전 할당된 자원을 요청별로 하드 분할하지 않고 유연하게 분배할 수 있으며, 요청별 리소스 할당이 고정되지 않아 추가 메모리 오버헤드 없이 병렬 처리가 가능합니다.',
    );
    expect(para[0].cardIds).toEqual(['F1', 'F2']);
    expect(report.adjacent[0].kind).toBe('merged');
    expect(mergeLosses([A, splitCondition(B)!.rest], para[0].text, { collapse: false })).toEqual([]);
  });
  it('뒤 문장이 앞 문장에 완전 포함되면 뒤 문장 삭제(근거 카드는 승계)', () => {
    const a = 'Unified KV Cache가 활성화되면 요청별 리소스 할당이 고정되지 않아 추가 메모리 오버헤드 없이 병렬 처리가 가능합니다.';
    const b = 'Unified KV Cache 옵션이 활성화되면 리소스 할당이 고정되지 않습니다.';
    const d = draftOf([[S(a, ['F1']), S(b, ['F2'])]]);
    const { report } = cheapPolish(d, deps);
    expect(textsOf(d)[0][0]).toEqual([a]);
    expect(d.sections[0].paragraphs[0][0].cardIds).toEqual(['F1', 'F2']);
    expect(report.adjacent[0].kind).toBe('deleted');
  });
  it('조건이 다르면(활성화 ↔ 비활성화) 건드리지 않는다', () => {
    const b = 'Unified KV Cache가 비활성화되면 요청별 리소스 할당이 고정되어 병렬 처리에 한계가 있습니다.';
    const d = draftOf([[S(A), S(b)]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[0][0]).toEqual([A, b]);
  });
  it('주어가 다르면 건드리지 않는다', () => {
    const b = 'Paged KV Cache가 활성화되면 요청별 리소스 할당이 고정되지 않아 추가 메모리 오버헤드 없이 병렬 처리가 가능합니다.';
    const d = draftOf([[S(A), S(b)]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[0][0]).toEqual([A, b]);
  });
  it('뒤 문장에 새 수치가 있어 결합 결과가 손실을 만들면 그대로 둔다(수치는 결합문에 남으므로 손실 없음 = 결합)', () => {
    const b = 'Unified KV Cache가 활성화되면 요청별 리소스 할당이 고정되지 않아 최대 8개 요청을 병렬 처리할 수 있습니다.';
    const d = draftOf([[S(A), S(b)]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[0][0]).toHaveLength(1);
    expect(textsOf(d)[0][0][0]).toContain('8개');
  });
  it('어미를 이을 수 없는 앞 문장(…다.)은 결합하지 않는다', () => {
    const a = 'Unified KV Cache 옵션이 활성화되면 자원 분배가 유연하다.';
    const d = draftOf([[S(a), S(B)]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[0][0]).toEqual([a, B]);
  });
  it('splitCondition·toConnective', () => {
    expect(splitCondition(A)?.cond).toBe(splitCondition(B)?.cond);
    expect(splitCondition('이 옵션은 중요합니다.')).toBeNull();
    expect(toConnective('할 수 있습니다.')).toBe('할 수 있으며');
    expect(toConnective('가능합니다.')).toBe('가능하며');
    expect(toConnective('좋다.')).toBeNull();
  });
});

describe('cheapPolish (b) 앞 절 사실 재언급 문장 삭제', () => {
  const prior = [
    S('LM Studio 0.4.0과 llama.cpp 2.0.0 업그레이드를 통해 continuous batching을 도입하여, 이전 버전의 순차적 대기열 방식 대신 동시 추론 요청을 병렬로 처리할 수 있게 되었습니다.'),
    S("Continuous batching 기능은 llama.cpp 엔진에 채택하여 작동합니다. 모델 로더의 'Max Concurrent Predictions' 옵션으로 동시 요청 최대 수를 설정할 수 있습니다. 해당 옵션의 기본값은 4입니다."),
  ];
  const restate = S('자료에서는 LM Studio 0.4와 함께 llama.cpp 엔진이 2.0.0 버전으로 업그레이드되며, 기본 Max Concurrent Predictions 값은 4라고 언급합니다.');
  const tail = S('테스트 지표로는 서버 부하 하의 처리량을 더 잘 반영하는 TPS를 사용했습니다.');
  it('실측: 수치·고유명이 앞 절에 모두 있는 문장은 삭제', () => {
    const d = draftOf([prior], [[restate], [tail, S('1에서 64개까지의 동시 비동기 요청을 발생시켰습니다.')]]);
    const { report } = cheapPolish(d, deps);
    expect(textsOf(d)[1].flat()).not.toContain(restate.text);
    expect(textsOf(d)[1]).toHaveLength(1); // 빈 문단 정리
    expect(report.restated).toHaveLength(1);
  });
  it('새 수치가 하나라도 있으면 유지', () => {
    const x = S('자료에서는 LM Studio 0.4와 함께 llama.cpp 엔진이 2.0.0 버전으로 업그레이드되며, 기본 Max Concurrent Predictions 값은 8이라고 언급합니다.');
    const d = draftOf([prior], [[x, tail]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[1][0]).toEqual([x.text, tail.text]);
  });
  it('앞 절에 없는 새 내용어가 있으면 유지', () => {
    const x = S('LM Studio 0.4.0은 llama.cpp 2.0.0 기반이라 Vulkan 가속을 새로 지원합니다.');
    const d = draftOf([prior], [[x, tail]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[1][0]).toEqual([x.text, tail.text]);
  });
  it('다음 문장이 지시어로 시작하면(이 문장을 가리킴) 유지', () => {
    const d = draftOf([prior], [[restate, S('이 설정은 서버 부하에 따라 달라질 수 있습니다.')], [tail, S('둘째 문장입니다.')]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[1][0][0]).toBe(restate.text);
  });
  it('절에 문장이 하나뿐이면 지우지 않는다', () => {
    const d = draftOf([prior], [[restate]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[1]).toEqual([[restate.text]]);
  });
  it('수치·고유명이 2개 미만인 일반 문장은 지우지 않는다', () => {
    const x = S('병렬 처리를 쓰면 순차적 대기열 방식보다 요청을 동시에 처리할 수 있습니다.');
    const d = draftOf([prior], [[x, tail]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[1][0]).toEqual([x.text, tail.text]);
  });
  it('첫 절의 문장은 대상이 아니다(앞 절 없음)', () => {
    const d = draftOf([[restate, tail]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[0][0]).toEqual([restate.text, tail.text]);
  });
});

describe('plateau 오역·영문 복수 약어 (c)', () => {
  it('"플레이트 현상" → "정체 현상", 앞에 정체되는이 있으면 "정체되는 현상"', () => {
    expect(fixTerms('성능이 정체되는 플레이트 현상이 발생합니다.')).toBe('성능이 정체되는 현상이 발생합니다.');
    expect(fixTerms('플레이트 현상이 나타납니다.')).toBe('정체 현상이 나타납니다.');
    expect(fixTerms('`플레이트 현상`은 코드')).toBe('`플레이트 현상`은 코드');
    expect(fixTerms('접시 플레이트를 씻습니다.')).toBe('접시 플레이트를 씻습니다.');
  });
  it('실측: MCPs는 permission keys로 → MCP는 권한 키로(같은 글에 병기가 있을 때)', () => {
    const d = draftOf(
      [[S('어떤 클라이언트가 접근하는지 제어하기 위해 권한 키(permission keys)가 도입되었습니다.'), S('MCPs는 permission keys로 접근이 제한됩니다.')]],
      [[S('다음 문장입니다.')]],
    );
    const { report } = cheapPolish(d, deps);
    expect(textsOf(d)[0][0]).toEqual(['어떤 클라이언트가 접근하는지 제어하기 위해 권한 키(permission keys)가 도입되었습니다.', 'MCP는 권한 키로 접근이 제한됩니다.']);
    expect(report.english).toHaveLength(1);
  });
  it('병기가 없으면 permission keys는 그대로(약어 복수형만 단수로)', () => {
    expect(fixEnglishMix('MCPs는 permission keys로 접근이 제한됩니다.', new Map())).toBe('MCP는 permission keys로 접근이 제한됩니다.');
  });
  it('병기 자체·백틱·따옴표·URL·식별자는 건드리지 않는다', () => {
    const g = glossMap(['권한 키(permission keys)가 생겼습니다.']);
    expect(g.get('permission keys')).toBe('권한 키');
    expect(fixEnglishMix('권한 키(permission keys)가 생겼습니다.', g)).toBe('권한 키(permission keys)가 생겼습니다.');
    expect(fixEnglishMix('`MCPs는` 코드이고 "permission keys가" 인용입니다.', g)).toBe('`MCPs는` 코드이고 "permission keys가" 인용입니다.');
    expect(fixEnglishMix('GPUs를 쓰고 ROCm은 그대로입니다. Vulkans 값', g)).toBe('GPU를 쓰고 ROCm은 그대로입니다. Vulkans 값');
  });
  it('받침에 맞춰 조사를 바꾼다', () => {
    const g = glossMap(['접근 토큰(access token)을 발급합니다.']);
    expect(fixEnglishMix('access token이 만료됩니다.', g)).toBe('접근 토큰이 만료됩니다.');
    expect(fixEnglishMix('access token은 짧습니다.', g)).toBe('접근 토큰은 짧습니다.');
    const g2 = glossMap(['권한 키(permission keys)를 만듭니다.']);
    expect(fixEnglishMix('permission keys가 필요합니다.', g2)).toBe('권한 키가 필요합니다.');
    expect(fixEnglishMix('permission keys와 토큰', g2)).toBe('권한 키와 토큰');
  });
});

describe('cheapPolish (d) 마지막 절 1문장 문단 연속', () => {
  const p1 = '0.4.2 패치를 통해 mlx-engine 1.0.0에서 연속 배치 처리가 지원되기 시작했습니다.';
  const p2 = 'MLX 쪽 연속 배치 처리가 text-only로 제한되어 있어 비전 모델은 아직 대기 중입니다.';
  it('실측: 마지막 절이 1문장 문단 둘로 끝나면 한 문단으로 결합', () => {
    const d = draftOf([[S('첫 절 문장입니다.')]], [[S(p1)], [S(p2)]]);
    const { report } = cheapPolish(d, deps);
    expect(textsOf(d)[1]).toEqual([[p1, p2]]);
    expect(report.joinedParagraphs).toBe(1);
  });
  it('앞의 긴 문단은 두고 끝의 1문장 문단 연속만 결합', () => {
    const d = draftOf([[S('가 문장입니다.'), S('나 문장입니다.'), S('다 문장입니다.')], [S(p1)], [S(p2)]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[0]).toEqual([['가 문장입니다.', '나 문장입니다.', '다 문장입니다.'], [p1, p2]]);
  });
  it('끝이 명령 줄이면 결합하지 않는다', () => {
    const d = draftOf([[S('첫 문장입니다.')]], [[S(p1)], [{ text: '$ lms daemon up', cardIds: [], code: true }]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[1]).toHaveLength(2);
  });
  it('마지막 절이 아닌 절의 1문장 문단은 그대로', () => {
    const d = draftOf([[S(p1)], [S(p2)]], [[S('끝 절 문장입니다.'), S('둘째 문장입니다.')]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[0]).toEqual([[p1], [p2]]);
  });
  it('문단이 하나뿐이면 변화 없음', () => {
    const d = draftOf([[S('첫 문장입니다.')]], [[S(p1)]]);
    const { report } = cheapPolish(d, deps);
    expect(report.joinedParagraphs).toBe(0);
  });
  it('1문장 문단 3개 연속은 한 문단(3문장)으로, joinedParagraphs는 줄어든 문단 수(2)', () => {
    const d = draftOf([[S('첫 문장입니다.')]], [[S('가 문장입니다.')], [S('나 문장입니다.')], [S('다 문장입니다.')]]);
    const { report } = cheapPolish(d, deps);
    expect(textsOf(d)[1]).toEqual([['가 문장입니다.', '나 문장입니다.', '다 문장입니다.']]);
    expect(report.joinedParagraphs).toBe(2);
  });
  it('4문장 상한: 1문장 문단 6개 연속이면 끝의 4개만 결합하고 앞 2개는 그대로(누산 3)', () => {
    const t = ['가', '나', '다', '라', '마', '바'].map((c) => `${c} 문장입니다.`);
    const d = draftOf([[S('첫 문장입니다.')]], t.map((x) => [S(x)]));
    const { report } = cheapPolish(d, deps);
    expect(textsOf(d)[1]).toEqual([[t[0]], [t[1]], t.slice(2)]);
    expect(report.joinedParagraphs).toBe(3);
  });
});

describe('cheapPolish 회차 2 보강', () => {
  const prior1 = S('LM Studio 0.4.0에서 CUDA 12.3을 요구합니다.');
  const prior2 = S('0.4.2에서 mlx 1.0.0을 지원합니다.');
  const x = S('LM Studio 0.4에서는 CUDA 12.3을 요구합니다.');
  const other = S('다른 문장입니다.');
  const end = [[S('끝 문장입니다.'), S('둘째 끝입니다.')]];

  it('alignVersions: 앞 글에 0.4.x가 유일할 때만 정렬, 둘 이상이면 그대로', () => {
    expect(alignVersions('LM Studio 0.4에서', 'LM Studio 0.4.0에서')).toBe('LM Studio 0.4.0에서');
    expect(alignVersions('LM Studio 0.4에서', '0.4.0과 0.4.2')).toBe('LM Studio 0.4에서');
    expect(alignVersions('LM Studio 0.4에서', '0.4와 0.4.0')).toBe('LM Studio 0.4에서');
    expect(alignVersions('CUDA 12.4', '0.4.0에서 CUDA 12.3')).toBe('CUDA 12.4');
  });
  it('#1 앞 절에 0.4.0·0.4.2가 모두 있으면 0.4를 정렬하지 않아 삭제하지 않는다', () => {
    const d = draftOf([[prior1, prior2]], [[x, other]], end);
    cheapPolish(d, deps);
    expect(textsOf(d)[1][0]).toEqual([x.text, other.text]);
  });
  it('#1 대조: 0.4.0만 있으면(유일) 같은 사실이므로 삭제, 새 수치(CUDA 12.4)가 있으면 유지', () => {
    const d = draftOf([[prior1]], [[x, other]], end);
    cheapPolish(d, deps);
    expect(textsOf(d)[1][0]).toEqual([other.text]);
    const y = S('LM Studio 0.4에서는 CUDA 12.4를 요구합니다.');
    const d2 = draftOf([[prior1]], [[y, other]], end);
    cheapPolish(d2, deps);
    expect(textsOf(d2)[1][0]).toEqual([y.text, other.text]);
  });
  it('#2 근거 표식은 코드 줄이 아니라 앞 prose 문장이 승계한다', () => {
    const first = S('첫 문장입니다.');
    const code: DraftSentence = { text: '$ lms server start', cardIds: [], code: true };
    const d = draftOf([[prior1]], [[first, code, S(x.text, ['F9'])], [other]], end);
    cheapPolish(d, deps);
    const para = d.sections[1].paragraphs[0];
    expect(para[0].cardIds).toEqual(['F9']);
    expect(para.find((s) => s.code)?.cardIds).toEqual([]);
  });
  it('#2 앞 prose가 없으면 뒤 prose가 승계', () => {
    const code: DraftSentence = { text: '$ lms server start', cardIds: [], code: true };
    const d = draftOf([[prior1]], [[code, S(x.text, ['F9'])], [other]], end);
    cheapPolish(d, deps);
    expect(d.sections[1].paragraphs.flat().find((s) => s.text === other.text)?.cardIds).toEqual(['F9']);
    expect(d.sections[1].paragraphs[0][0].cardIds).toEqual([]);
  });
  it('#3-A 뒤 문단이 지시어로 시작하고 내용어를 공유하면 삭제하지 않는다(대조: 지시 문장이 없으면 삭제)', () => {
    const pointer = S('그래서 CUDA 12.3 요구는 이후 버전에서 바뀝니다.');
    const d = draftOf([[prior1]], [[x], [S('별개 이야기입니다.'), S('둘째 별개 이야기입니다.')], [pointer, S('마지막입니다.')]], end);
    cheapPolish(d, deps);
    expect(textsOf(d)[1].flat()).toContain(x.text);
    const d2 = draftOf([[prior1]], [[x], [S('별개 이야기입니다.'), S('둘째 별개 이야기입니다.')]], end);
    cheapPolish(d2, deps);
    expect(textsOf(d2)[1].flat()).not.toContain(x.text);
  });
  it('#3-A 지시어로 시작해도 내용어를 공유하지 않으면(멀리 떨어짐) 삭제', () => {
    const pointer = S('그래서 설치 방법은 간단합니다.');
    const d = draftOf([[prior1]], [[x], [S('별개 이야기입니다.'), S('둘째 별개 이야기입니다.')], [pointer, S('마지막입니다.')]], end);
    cheapPolish(d, deps);
    expect(textsOf(d)[1].flat()).not.toContain(x.text);
  });
  it('#3-B 같은 문단 q+1이 지시 문장이면 삭제하지 않고, 연속 두 재언급은 하나만 삭제', () => {
    const cond = S('만약 그 값을 올린다면 어떻게 될까요?');
    const pointer = S('이 값은 서버 부하에 따라 달라집니다.');
    const d = draftOf([[prior1]], [[cond, x, pointer, S('네 번째 문장입니다.')]], end);
    cheapPolish(d, deps);
    expect(textsOf(d)[1][0]).toEqual([cond.text, x.text, pointer.text, '네 번째 문장입니다.']);
    const x2 = S('LM Studio 0.4에서 CUDA 12.3을 요구합니다.');
    const d2 = draftOf([[prior1]], [[S('첫 문장입니다.'), x, x2, other]], end);
    const { report } = cheapPolish(d2, deps);
    expect(report.restated).toHaveLength(1);
    // 앞 문장(x)은 바로 다음 문장(x2)이 내용어를 공유해 유지, x2가 삭제 — 둘 다 지워지지 않는다
    expect(textsOf(d2)[1][0]).toEqual(['첫 문장입니다.', x.text, other.text]);
  });
  it('#8 재현 B: 같은 문단에서 삭제 후보 바로 다음 문장이 내용어·수치를 공유하면(지시어 없이도) 삭제하지 않는다', () => {
    const q = S('만약 그 값을 올린다면 어떻게 될까요?');
    const next = S('CUDA 12.3 요구는 이후 버전에서 바뀝니다.');
    const d = draftOf([[prior1]], [[q, S(x.text, ['F9']), next, S('네 번째 문장입니다.')]], end);
    const { report } = cheapPolish(d, deps);
    expect(report.restated).toHaveLength(0);
    expect(textsOf(d)[1][0]).toEqual([q.text, x.text, next.text, '네 번째 문장입니다.']);
  });
  it('#8 근거 승계: 내용어를 공유하는 이웃을 우선, 질문·조건절에는 승계하지 않고 대상이 없으면 삭제 안 함', () => {
    const q = S('만약 그 값을 올린다면 어떻게 될까요?');
    const d = draftOf([[prior1]], [[q, S(x.text, ['F9']), other]], end);
    cheapPolish(d, deps);
    expect(d.sections[1].paragraphs[0].map((s) => s.text)).toEqual([q.text, other.text]);
    expect(d.sections[1].paragraphs[0][0].cardIds).toEqual([]);
    expect(d.sections[1].paragraphs[0][1].cardIds).toEqual(['F9']);
    // 앞 이웃은 공유 없는 조건절, 뒤 이웃이 없고 앞뿐 → 승계 대상 없음 → 유지
    const cond = S('값을 올리면,');
    const d2 = draftOf([[prior1]], [[cond, S(x.text, ['F9'])], [S('별개 이야기입니다.')]], end);
    const r2 = cheapPolish(d2, deps);
    expect(r2.report.restated.length === 0 || d2.sections[1].paragraphs.flat().every((s) => s.cardIds.length === 0 || !/면,$/.test(s.text))).toBe(true);
  });
  it('#9 재현 D: 같은 문장의 연쇄 교정은 원문→최종 한 건으로 합성되고 모든 사본이 최종 문장을 받는다', () => {
    const swaps: { before: string; after: string }[] = [];
    pushSwap(swaps, 'a', 'b');
    pushSwap(swaps, 'a', 'b');
    pushSwap(swaps, 'b', 'c');
    pushSwap(swaps, 'b', 'c');
    expect(swaps).toEqual([{ before: 'a', after: 'c' }, { before: 'a', after: 'c' }]);
    expect(applySwaps(['a', 'a', 'z'].map((sentence) => ({ sentence })), swaps).map((r) => r.sentence)).toEqual(['c', 'c', 'z']);
    // 실제 경로: 영문 교정(permission keys→권한 키) 뒤 같은 문장이 (a) 결합으로 다시 바뀜 → 원문→결합문 한 건
    const A2 = 'Unified KV Cache 옵션이 활성화되면 permission keys를 요청별로 하드 분할하지 않고 유연하게 분배할 수 있습니다.';
    const d = draftOf([[S('권한 키(permission keys)가 도입되었습니다.'), S('다른 문장입니다.')]], [[S(A2), S(B)]], [[S('끝 문장입니다.'), S('둘째 끝입니다.')]]);
    const { swaps: sw } = cheapPolish(d, deps);
    expect(sw).toHaveLength(1);
    expect(sw[0].before).toBe(A2);
    expect(sw[0].after).toContain('권한 키를');
    expect(sw[0].after).toContain('분배할 수 있으며');
  });
  it('#10 이미지·참고 줄(블록 문장)은 근거 승계 대상이 아니다', () => {
    const img = S('이미지: 구성도');
    const d = draftOf([[prior1]], [[img, S(x.text, ['F9'])], [S('별개 이야기입니다.')]], end);
    cheapPolish(d, deps);
    expect(img.cardIds).toEqual([]);
    const all = d.sections[1].paragraphs.flat();
    expect(all.find((s) => s.text === '이미지: 구성도')?.cardIds).toEqual([]);
  });
  it('#11 glossMap: 괄호 앞 한국어가 명사 덩어리가 아니면(연결어미·관형형·조사로 끝남) 등록하지 않는다', () => {
    const g = glossMap(['권한 키(permission keys)를 넣고 상태(response status)를 확인합니다.']);
    expect(g.get('permission keys')).toBe('권한 키'); // 실측은 계속 등록
    expect(g.has('response status')).toBe(false); // "넣고 상태" 오등록 방지
    expect(fixEnglishMix('response status가 이상하면 로그를 봅니다.', g)).toBe('response status가 이상하면 로그를 봅니다.');
    expect(glossMap(['설정한 상태(response status)를 봅니다.']).size).toBe(0);
    expect(glossMap(['서버를 켜면 상태(status)를 봅니다.']).get('status')).toBe('상태'); // 한 낱말은 직전 낱말만
    expect(glossMap(['플러그인(plugins)을 설치합니다.']).get('plugins')).toBe('플러그인'); // 대조군
    const d = draftOf([[S('권한 키(permission keys)를 넣고 상태(response status)를 확인합니다.'), S('response status가 이상하면 로그를 봅니다.')]], [[S('다음 절입니다.'), S('둘째입니다.')]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[0][0][1]).toBe('response status가 이상하면 로그를 봅니다.');
  });
  it('#12 약어(API 등) 병기는 등록하지 않아 API가 풀이말로 바뀌지 않는다', () => {
    const g = glossMap(['API(응용 프로그래밍 인터페이스)를 제공합니다.']);
    expect(g.size).toBe(0);
    expect(fixEnglishMix('API가 응답하지 않습니다.', g)).toBe('API가 응답하지 않습니다.');
  });
  it('#7 같은 문장이 두 절에 반복돼도 swaps가 건수만큼 쌓이고 review 판정이 모두 이관된다', () => {
    const d = draftOf([[S(A), S(B)]], [[S(A), S(B)]]);
    const { swaps } = cheapPolish(d, deps);
    expect(swaps).toHaveLength(2);
    const reviewed = [A, A, '다른'].map((sentence) => ({ sentence, ok: true }));
    const out = applySwaps(reviewed, swaps);
    expect(out[0].sentence).not.toBe(A);
    expect(out[1].sentence).not.toBe(A);
    expect(out[2].sentence).toBe('다른');
  });
});

describe('cheapPolish (f) 문장 경계 보정(마침표 누락)', () => {
  const RUN =
    'lms chat 명령어는 터미널에서 대화형 세션을 열어 모델과 대화하고 새 모델을 다운로드할 수 있게 해줍니다 /model, /download, /system-prompt, /help, /exit 같은 슬래시 커맨드를 지원하여 GUI 없이도 모델 변경이나 다운로드 같은 작업을 수행할 수 있습니다';
  it('실측: "…해줍니다 /model, …"를 두 문장으로 나누고 근거·review 판정을 둘 다 이관', () => {
    const d = draftOf([[S(RUN, ['F7', 'F15'])]]);
    const { report, swaps } = cheapPolish(d, deps);
    const para = d.sections[0].paragraphs[0];
    expect(para.map((x) => x.text)).toEqual([
      'lms chat 명령어는 터미널에서 대화형 세션을 열어 모델과 대화하고 새 모델을 다운로드할 수 있게 해줍니다.',
      '/model, /download, /system-prompt, /help, /exit 같은 슬래시 커맨드를 지원하여 GUI 없이도 모델 변경이나 다운로드 같은 작업을 수행할 수 있습니다',
    ]);
    expect(para.map((x) => x.cardIds)).toEqual([['F7', 'F15'], ['F7', 'F15']]);
    expect(report.boundaries).toHaveLength(1);
    const reviewed = applySwaps([{ sentence: RUN, verdict: 'supported' }, { sentence: '다른', verdict: 'supported' }], swaps);
    expect(reviewed.map((r) => r.sentence)).toEqual([para[0].text, para[1].text, '다른']);
    expect(reviewed[1].verdict).toBe('supported');
  });
  it('인용·백틱·괄호 안, 연결형(…니다만·라고), 코드 줄, 정상 문장은 그대로', () => {
    const keep = [
      '문서는 "이 기능을 지원합니다 라고" 적고 있습니다.',
      '문서는 이 기능을 지원합니다 라고 적고 있습니다.',
      '이 기능을 지원합니다만 제한이 있습니다.',
      '`get 합니다 foo` 같은 줄은 코드로 취급합니다.',
      '설명(지원합니다 다음) 참고도 있습니다.',
      '정상 문장은 마침표로 끝납니다. 다음 문장도 그렇습니다.',
      '마지막 낱말만 남습니다',
    ];
    const code: DraftSentence = { text: '$ run 합니다 foo', cardIds: [], code: true };
    const d = draftOf([keep.map((t) => S(t)), [code]]);
    const { report } = cheapPolish(d, deps);
    expect(textsOf(d)[0][0]).toEqual(keep);
    expect(d.sections[0].paragraphs[1][0].text).toBe(code.text);
    expect(report.boundaries).toBeUndefined();
  });
  it('한 문장에 경계가 둘이면 셋으로 나눈다', () => {
    const d = draftOf([[S('첫째를 지원합니다 둘째도 지원합니다 셋째는 지원하지 않습니다', ['F1'])]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[0][0]).toEqual(['첫째를 지원합니다.', '둘째도 지원합니다.', '셋째는 지원하지 않습니다']);
  });
  it('홑따옴표·‘’ 인용 안은 보호하고, 짝 없는 아포스트로피는 보호하지 않는다', () => {
    expect(splitRunOnSentence("문서는 '지원합니다 다음' 이라고 했습니다")).toBeNull();
    expect(splitRunOnSentence('문서는 ‘지원합니다 다음’ 이라고 했습니다')).toBeNull();
    expect(splitRunOnSentence("it's 지원합니다 다음 단계를 진행합니다")).toEqual(["it's 지원합니다.", '다음 단계를 진행합니다']);
  });
  it('전각 괄호 안은 보호한다', () => {
    expect(splitRunOnSentence('설명（지원합니다 다음 단계）도 있습니다')).toBeNull();
    expect(splitRunOnSentence('설명〔지원합니다 다음 단계〕도 있습니다')).toBeNull();
  });
  it('"…입니다 다만 …"처럼 실제 마침표 누락은 분리한다', () => {
    expect(splitRunOnSentence('이 값은 4입니다 다만 다른 환경에서는 다릅니다')).toEqual(['이 값은 4입니다.', '다만 다른 환경에서는 다릅니다']);
  });
  it('뒷조각이 조각·소제목형·목록·명령이면 분리하지 않는다', () => {
    expect(splitRunOnSentence('이 값은 4입니다 기본 설정')).toBeNull();
    expect(splitRunOnSentence('이 값은 4입니다 설정: Advanced options')).toBeNull();
    expect(splitRunOnSentence('이 값은 4입니다 설정:')).toBeNull();
    expect(splitRunOnSentence('이 값은 4입니다 설정：')).toBeNull();
    expect(splitRunOnSentence('이 값은 4입니다 설정:Advanced')).toBeNull();
    expect(splitRunOnSentence('이 값은 4입니다 http://localhost 로 접속합니다')).not.toBeNull();
    expect(splitRunOnSentence('이 값은 4입니다 - 첫째 항목')).toBeNull();
    expect(splitRunOnSentence('이 값은 4입니다 $ npm install 해서 확인')).toBeNull();
  });
  it('마스킹은 UTF-16 길이를 보존한다(이모지·전각 포함)', () => {
    for (const t of ["a '지원합니다 😀 다음' b", '`x` 😀 “y” （z） [w] 〔v〕', "it's 😀 'open", '😀😀 지원합니다 😀 다음']) {
      expect(maskProtected(t)).toHaveLength(t.length);
    }
    expect(splitRunOnSentence('😀 이모지를 지원합니다 다음 문장을 이어갑니다')).toEqual(['😀 이모지를 지원합니다.', '다음 문장을 이어갑니다']);
  });
  it('applySwaps: 삽입 문장은 뒤 swap에 먹히지 않고, 같은 문장 반복은 순서대로 대응', () => {
    const swaps = [{ before: 'A입니다 B입니다 C', after: 'A입니다.', extra: ['B입니다 C'] }, { before: 'B입니다 C', after: 'X' }];
    const out = applySwaps([{ sentence: 'A입니다 B입니다 C', v: 1 }], swaps);
    expect(out.map((r) => r.sentence)).toEqual(['A입니다.', 'B입니다 C']);
    const dup = applySwaps(
      [{ sentence: 'R1 R2', v: 1 }, { sentence: 'R1 R2', v: 2 }],
      [{ before: 'R1 R2', after: 'R1.', extra: ['R2'] }, { before: 'R1 R2', after: 'R1.', extra: ['R2'] }],
    );
    expect(dup.map((r) => `${r.sentence}:${r.v}`)).toEqual(['R1.:1', 'R2:1', 'R1.:2', 'R2:2']);
  });
  it('pushSwap: 분리로 생긴 문장을 다시 고치면 그 자리 문장만 바꾼다', () => {
    const swaps = [{ before: 'A입니다 B입니다', after: 'A입니다.', extra: ['B입니다'] }];
    pushSwap(swaps, 'B입니다', 'B예요');
    expect(swaps).toEqual([{ before: 'A입니다 B입니다', after: 'A입니다.', extra: ['B예요'] }]);
  });
  it('출처 주어 + 추측 어미(실측 lms9): "자료에서는 … 주요 변화로 보입니다" → "자료에 따르면 … 주요 변화입니다", 판정 이관', () => {
    const before = '자료에서는 llama.cpp의 오픈소스 연속 배치 구현을 채택하여 동일한 모델에 대한 동시 추론 요청을 지원하게 된 것이 주요 변화로 보입니다.';
    const after = '자료에 따르면 llama.cpp의 오픈소스 연속 배치 구현을 채택하여 동일한 모델에 대한 동시 추론 요청을 지원하게 된 것이 주요 변화입니다.';
    const d = draftOf([[S(before, ['F4'])]]);
    const { report, swaps } = cheapPolish(d, deps);
    expect(textsOf(d)[0][0]).toEqual([after]);
    expect(report.attribution).toEqual([{ before, after }]);
    expect(cheapReportIsEmpty(report)).toBe(false);
    expect(applySwaps([{ sentence: before, v: 1 }], swaps).map((r) => r.sentence)).toEqual([after]);
    expect(mergeCheapReports(report, report).attribution).toHaveLength(2);
  });
  it('출처 주어 + "으로 보입니다"·"것 같습니다" 변형', () => {
    expect(fixAttributionHedge('블로그에서는 병렬 요청을 기본값 4로 제한하는 방식으로 보입니다.')).toBe('블로그에 따르면 병렬 요청을 기본값 4로 제한하는 방식입니다.');
    expect(fixAttributionHedge('릴리스 노트에서는 동시 추론 요청을 새로 지원하는 것 같습니다.')).toBe('릴리스 노트에 따르면 동시 추론 요청을 새로 지원하는 것입니다.');
    expect(fixAttributionHedge('문서에서는 이 기능이 아직 실험 단계인 것으로 보입니다.')).toBe('문서에 따르면 이 기능이 아직 실험 단계인 것입니다.');
  });
  it('짧은 조각(6자 미만)은 의도적으로 불변, ㄴ·ㅇ 받침 명사 + "으로"는 변환', () => {
    expect(fixAttributionHedge('자료에서는 변화로 보입니다.')).toBeNull();
    expect(fixAttributionHedge('자료에서는 이번 업데이트의 설정 변경으로 보입니다.')).toBe('자료에 따르면 이번 업데이트의 설정 변경입니다.');
  });
  it('출처 주어 추측 보정 오탐 방지: 필자 추측·정상 출처 문장·근거 없는 문장·여러 문장은 그대로', () => {
    const unchanged = [
      '제 생각에는 연속 배치 구현이 주요 변화로 보입니다.',
      '연속 배치 구현이 이번 업데이트의 주요 변화로 보입니다.',
      '자료에서는 연속 배치 구현을 채택해 동시 추론 요청을 지원한다고 설명합니다.',
      '자료에서는 동시 요청 한도를 기본값보다 크게 늘린 로 보입니다.',
      '자료에서는 동시 요청 한도를 기본값보다 크게 늘린로 보입니다.',
      '자료에서는 모델이 요청을 병렬로 처리하는으로 보입니다.',
      '이 글에서는 연속 배치 구현이 주요 변화로 보입니다.',
      '자료에서는 이미 알려진 이야기. 연속 배치가 주요 변화로 보입니다.',
    ];
    for (const t of unchanged) {
      expect(fixAttributionHedge(t)).toBeNull();
      const d = draftOf([[S(t, ['F1'])]]);
      const { report } = cheapPolish(d, deps);
      expect(textsOf(d)[0][0]).toEqual([t]);
      expect(report.attribution).toBeUndefined();
    }
    const ungrounded = '자료에서는 연속 배치 구현을 채택하여 동시 추론 요청을 지원하게 된 것이 주요 변화로 보입니다.';
    const d = draftOf([[S(ungrounded)]]);
    cheapPolish(d, deps);
    expect(textsOf(d)[0][0]).toEqual([ungrounded]);
  });
  it('boundaries는 review.polish.cheap에 실린다(비어 있지 않은 보고로 취급·병합)', () => {
    const d = draftOf([[S('첫째를 지원합니다 둘째도 지원합니다', ['F1'])]]);
    const { report } = cheapPolish(d, deps);
    expect(cheapReportIsEmpty(report)).toBe(false);
    const merged = mergeCheapReports(undefined, report);
    expect(merged.boundaries?.[0].after).toEqual(['첫째를 지원합니다.', '둘째도 지원합니다']);
    expect(mergeCheapReports(merged, report).boundaries).toHaveLength(2);
  });
});

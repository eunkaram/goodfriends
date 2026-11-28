import { describe, it, expect } from 'vitest';
import { cheapPolish, cheapReportIsEmpty, headingWithoutMissingIdentifiers, type CheapPolishDeps } from './cheap-polish.js';
import { editorWordsLost, extractTokens, mergeLosses } from './verify.js';
import type { Draft, DraftSentence } from './write-types.js';

const deps: CheapPolishDeps = { mergeLosses, editorWordsLost, extractTokens };
const S = (text: string): DraftSentence => ({ text, cardIds: [] });
const sec = (heading: string | undefined, role: string | undefined, ...texts: string[]) => ({
  ...(heading ? { heading } : {}),
  ...(role ? { role } : {}),
  factIds: [],
  paragraphs: texts.map((t) => [S(t)]),
});
const headings = (d: Draft) => d.sections.map((s) => s.heading);

const INTRO = '도입 문장입니다.';
const DAEMON = 'llmster는 GUI 없이 독립 데몬으로 실행되는 구성입니다. 병렬 처리의 핵심은 llama.cpp 엔진의 업그레이드입니다.';
const PARALLEL = "모델 로드 시 'Max Concurrent Predictions' 옵션을 설정하여 병렬 처리를 제어합니다. 'Unified KV Cache' 옵션이 활성화되면 자원을 동적으로 분배합니다.";
const INSTALL = 'llmster 설치는 공식 블로그에 적힌 명령어를 따릅니다.';
const API = '/v1/chat REST API 엔드포인트는 stateful 방식으로 작동합니다.';
const LIMIT = '문서에 적힌 한계가 있습니다.';

describe('cheapPolish (e) 소제목 정합 — 실측 구조(Ce1tYmMyy_Y)', () => {
  it('본문에 없는 n_parallel은 제거하고, 부분 단계 접두는 뗀다', () => {
    const d: Draft = {
      title: '제목',
      sections: [
        sec(undefined, 'intro', INTRO),
        sec('llmster 데몬과 llama.cpp의 병렬 처리 구조', 'how', DAEMON),
        sec('병렬 요청 제어: n_parallel과 Unified KV Cache', 'how', PARALLEL),
        sec('1단계: llmster 설치 및 데몬 실행', 'usage', INSTALL),
        sec('2단계: 상태 유지 API와 터미널 채팅', 'usage', API),
        sec('걸리는 점', 'tradeoff', LIMIT),
      ],
    };
    const { report } = cheapPolish(d, deps);
    expect(headings(d)).toEqual([
      undefined,
      'llmster 데몬과 llama.cpp의 병렬 처리 구조',
      '병렬 요청 제어: Unified KV Cache',
      'llmster 설치 및 데몬 실행',
      '상태 유지 API와 터미널 채팅',
      '걸리는 점',
    ]);
    expect(report.headings?.map((h) => h.reason)).toEqual(['step-prefix', 'step-prefix', 'identifier']);
    expect(cheapReportIsEmpty(report)).toBe(false);
  });

  it('역할 정보가 없어도 같은 결과', () => {
    const d: Draft = {
      title: '제목',
      sections: [
        sec(undefined, undefined, INTRO),
        sec('병렬 요청 제어: n_parallel과 Unified KV Cache', undefined, PARALLEL),
        sec('1단계: llmster 설치 및 데몬 실행', undefined, INSTALL),
        sec('2단계: 상태 유지 API와 터미널 채팅', undefined, API),
      ],
    };
    cheapPolish(d, deps);
    expect(headings(d).slice(1)).toEqual(['병렬 요청 제어: Unified KV Cache', 'llmster 설치 및 데몬 실행', '상태 유지 API와 터미널 채팅']);
  });
});

describe('cheapPolish (e) 오탐 방지', () => {
  it('본문에 있는 식별자는 유지(대소문자·구분자 차이 무시)', () => {
    const d: Draft = {
      title: '제목',
      sections: [
        sec(undefined, 'intro', INTRO),
        sec('병렬 요청 제어: n_parallel과 Unified KV Cache', 'how', '`n_parallel` 값으로 동시 요청 수를 정합니다. unified kv cache도 켤 수 있습니다.'),
        sec('Max Concurrent Predictions 옵션', 'how', '동시 예측 수를 정합니다. max concurrent 설정입니다.'),
      ],
    };
    const { report } = cheapPolish(d, deps);
    expect(headings(d).slice(1)).toEqual(['병렬 요청 제어: n_parallel과 Unified KV Cache', 'Max Concurrent Predictions 옵션']);
    expect(report.headings).toBeUndefined();
  });

  it('한국어만 있는 소제목은 불변', () => {
    expect(headingWithoutMissingIdentifiers('병렬 요청을 제어하는 방법', DAEMON)).toBeNull();
  });

  it('식별자만 있는 소제목은 기본 소제목으로', () => {
    const d: Draft = { title: '제목', sections: [sec(undefined, 'intro', INTRO), sec('n_parallel', 'how', PARALLEL), sec('걸리는 점', 'tradeoff', LIMIT)] };
    cheapPolish(d, deps);
    expect(d.sections[1].heading).toBe('동작 방식');
  });

  it('정상 절차 글(1..N 연속 + 도입·한계 절)은 접두 유지', () => {
    const d: Draft = {
      title: '제목',
      sections: [
        sec(undefined, 'intro', INTRO),
        sec('1단계: llmster 설치', 'usage', INSTALL),
        sec('2단계: 데몬 실행', 'usage', 'lms daemon up으로 llmster 데몬을 실행합니다.'),
        sec('3단계: API 호출', 'usage', API),
        sec('걸리는 점과 주의 사항', 'tradeoff', LIMIT),
      ],
    };
    const { report } = cheapPolish(d, deps);
    expect(headings(d).slice(1)).toEqual(['1단계: llmster 설치', '2단계: 데몬 실행', '3단계: API 호출', '걸리는 점과 주의 사항']);
    expect(report.headings).toBeUndefined();
  });

  it('4회차 #3: 역할 없는 1..N 절차 글은 뒤 마무리 절 종류와 무관하게 접두 유지, 앞쪽 본론 비단계 절이 있으면 제거', () => {
    const steps = (pre: ReturnType<typeof sec>[]): Draft => ({
      title: '제목',
      sections: [sec(undefined, undefined, INTRO), ...pre, sec('1단계: llmster 설치', undefined, INSTALL), sec('2단계: 데몬 실행', undefined, DAEMON), sec('자주 묻는 질문', undefined, LIMIT), sec('참고 문서', undefined, LIMIT)],
    });
    const keep = steps([]);
    cheapPolish(keep, deps);
    expect(headings(keep).slice(1)).toEqual(['1단계: llmster 설치', '2단계: 데몬 실행', '자주 묻는 질문', '참고 문서']);
    const strip = steps([sec('병렬 요청 제어', undefined, PARALLEL)]);
    cheapPolish(strip, deps);
    expect(headings(strip).slice(1, 4)).toEqual(['병렬 요청 제어', 'llmster 설치', '데몬 실행']);
  });
  it('번호가 1부터 연속이 아니면 접두 제거', () => {
    const d: Draft = {
      title: '제목',
      sections: [sec(undefined, 'intro', INTRO), sec('2단계: llmster 설치', 'usage', INSTALL), sec('3단계: API 호출', 'usage', API)],
    };
    cheapPolish(d, deps);
    expect(headings(d).slice(1)).toEqual(['llmster 설치', 'API 호출']);
  });

  it('도입이 소제목·역할 없이 시작하는 정상 절차 글도 접두 유지(QA #1·#7)', () => {
    const d: Draft = {
      title: '제목',
      sections: [
        sec(undefined, undefined, INTRO),
        sec('1단계: llmster 설치', undefined, INSTALL),
        sec('2단계: 데몬 실행', undefined, 'lms daemon up으로 llmster 데몬을 실행합니다.'),
        sec('3단계: API 호출', undefined, API),
        sec('걸리는 점', undefined, LIMIT),
      ],
    };
    cheapPolish(d, deps);
    expect(headings(d).slice(1)).toEqual(['1단계: llmster 설치', '2단계: 데몬 실행', '3단계: API 호출', '걸리는 점']);
  });
});

describe('headingWithoutMissingIdentifiers (QA #2~#5·#11)', () => {
  it('#11: 식별자를 뗀 뒤 한국어 낱말 끝 음절을 자르지 않는다', () => {
    expect(headingWithoutMissingIdentifiers('n_parallel 설정과 결과', '설정과 결과를 봅니다')).toBe('설정과 결과');
    expect(headingWithoutMissingIdentifiers('Foo 도입과 토의', '도입과 토의')).toBe('도입과 토의');
  });
  it('#3: 식별자에 붙은 조사·고립 접속어는 함께 정리', () => {
    expect(headingWithoutMissingIdentifiers('n_parallel과 KV 캐시', 'KV 캐시를 씁니다')).toBe('KV 캐시');
    expect(headingWithoutMissingIdentifiers('캐시 동작 및 n_parallel', '캐시가 동작합니다')).toBe('캐시 동작');
    expect(headingWithoutMissingIdentifiers('zzz 및 qqq 설정', '설정을 합니다')).toBe('설정');
  });
  it('3회차 #1: 제거한 식별자 앞에 붙은 꼬리 과·와만 뗀다(조사 뒤 내용이 남거나 어간이 짧으면 유지)', () => {
    expect(headingWithoutMissingIdentifiers('캐시 동작과 n_parallel', '캐시가 동작합니다')).toBe('캐시 동작');
    expect(headingWithoutMissingIdentifiers('성능 향상과 vLLM', '성능이 향상됩니다')).toBe('성능 향상');
    expect(headingWithoutMissingIdentifiers('캐시 연구결과 n_parallel', '연구결과를 봅니다')).toBe('캐시 연구결과');
    expect(headingWithoutMissingIdentifiers('설정 결과 n_parallel', '설정을 봅니다')).toBe('설정 결과');
    expect(headingWithoutMissingIdentifiers('n_parallel 설정과 결과', '설정과 결과를 봅니다')).toBe('설정과 결과');
  });
  it('4회차 #1: 라틴 낱말 뒤 꼬리 과·와는 항상 뗀다', () => {
    expect(headingWithoutMissingIdentifiers('llmster와 n_parallel', 'llmster를 씁니다')).toBe('llmster');
    expect(headingWithoutMissingIdentifiers('CUDA와 n_parallel', 'CUDA를 씁니다')).toBe('CUDA');
    expect(headingWithoutMissingIdentifiers('KV Cache와 n_parallel', 'KV Cache를 씁니다')).toBe('KV Cache');
    expect(headingWithoutMissingIdentifiers('캐시와 n_parallel 동작', '캐시 동작')).toBe('캐시와 동작');
  });
  it('3회차 #2: 남은 소제목이 본문에 있는 영문 식별자뿐이어도 기본 소제목으로 바꾸지 않는다', () => {
    expect(headingWithoutMissingIdentifiers('n_parallel과 Unified KV Cache', "'Unified KV Cache' 옵션을 켭니다")).toBe('Unified KV Cache');
    expect(headingWithoutMissingIdentifiers('n_parallel 및 Unified KV Cache', "'Unified KV Cache' 옵션을 켭니다")).toBe('Unified KV Cache');
    expect(headingWithoutMissingIdentifiers('n_parallel', '설정을 합니다')).toBe('');
  });
  it('3회차 #3: 코드 줄(code:true)도 본문 대조에 포함', () => {
    const d: Draft = {
      title: '제목',
      sections: [
        sec(undefined, 'intro', INTRO),
        { heading: 'n_parallel 설정', role: 'how', factIds: [], paragraphs: [[S('설정을 합니다.')], [{ text: '$ lms set n_parallel 4', cardIds: [], code: true }]] },
        sec('걸리는 점', 'tradeoff', LIMIT),
      ],
    };
    const { report } = cheapPolish(d, deps);
    expect(d.sections[1].heading).toBe('n_parallel 설정');
    expect(report.headings).toBeUndefined();
  });
  it('3회차 #4: 실측 첫 절 소제목(llama.cpp가 본문 둘째 문단에 있음)은 불변', () => {
    const body = [
      'llmster는 LM Studio 데스크톱 앱의 핵심 기능을 서버 네이티브로 패키징하여 GUI 의존성 없이 독립 데몬으로 실행되는 구성입니다.',
      '이 병렬 처리의 핵심은 llama.cpp 엔진의 2.0.0 업그레이드입니다.',
    ];
    const d: Draft = { title: '제목', sections: [sec(undefined, 'intro', INTRO), sec('llmster 데몬과 llama.cpp의 병렬 처리 구조', 'how', ...body)] };
    cheapPolish(d, deps);
    expect(d.sections[1].heading).toBe('llmster 데몬과 llama.cpp의 병렬 처리 구조');
  });
  it('3회차 #5: 단계 번호는 접두 매치 안의 숫자로 읽는다', () => {
    const d: Draft = {
      title: '제목',
      sections: [sec(undefined, 'intro', INTRO), sec('1단계: llmster 0.4 설치', 'usage', INSTALL), sec('2단계: 데몬 실행', 'usage', DAEMON), sec('걸리는 점', 'tradeoff', LIMIT)],
    };
    cheapPolish(d, deps);
    expect(headings(d).slice(1, 3)).toEqual(['1단계: llmster 0.4 설치', '2단계: 데몬 실행']);
  });
  it('#4: 본문에 있는 슬래시 커맨드는 유지', () => {
    expect(headingWithoutMissingIdentifiers('REST API와 /v1/chat', '/v1/chat REST API를 씁니다')).toBeNull();
  });
  it('#5: 근거 마커는 본문 식별자로 치지 않는다', () => {
    const d: Draft = { title: '제목', sections: [sec(undefined, 'intro', INTRO), sec('F1 설정 방법', 'how', '설정을 바꿉니다 [F1].'), sec('걸리는 점', 'tradeoff', LIMIT)] };
    const marked = d.sections[1].paragraphs[0][0];
    marked.text = '설정을 바꿉니다 [F1].';
    cheapPolish(d, deps);
    expect(d.sections[1].heading).toBe('설정 방법');
  });
  it('#2·#8: 본문에 API가 있으면 접두만 떼고 API 유지(실측 구조), 본문에 없으면 두 건이 순서대로 기록', () => {
    const base = (apiBody: string): Draft => ({
      title: '제목',
      sections: [sec(undefined, 'intro', INTRO), sec('병렬 제어', 'how', PARALLEL), sec('2단계: 상태 유지 API와 터미널 채팅', 'usage', apiBody)],
    });
    const keep = base(API);
    const r1 = cheapPolish(keep, deps).report;
    expect(keep.sections[2].heading).toBe('상태 유지 API와 터미널 채팅');
    expect(r1.headings?.map((h) => h.reason)).toEqual(['step-prefix']);
    const drop = base('stateful 방식으로 터미널 채팅을 합니다.');
    const r2 = cheapPolish(drop, deps).report;
    expect(drop.sections[2].heading).toBe('상태 유지 터미널 채팅');
    expect(r2.headings?.map((h) => h.reason)).toEqual(['step-prefix', 'identifier']);
  });
});

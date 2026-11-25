import { describe, expect, it } from 'vitest';
import { endingOnlyChange, findRegisterMismatches, fixRegister, toEumseum } from './register-fix.js';
import { applyDeterministicFixes, type ReviewReport } from './verify.js';
import { fixTerms, isReadingMetaTitle, stepPrefixStripped, titleViolations } from './quality.js';
import { validateOutline } from './outline.js';
import type { Draft } from './write-types.js';
import { IVQ_BODY, IVQ_TITLE } from './register-title.fixture.js';

const S = (text: string, cardIds: string[] = [], extra: object = {}) => ({ text, cardIds, ...extra });
const REVIEW = (): ReviewReport => ({ invalidCards: [], sentences: [], fixes: [], rounds: 1 });

describe('toEumseum (명시 허용 목록 기계 변환)', () => {
  it.each([
    ['릴리스 노트에 적힌 보안 관련 옵션은 이렇습니다.', '릴리스 노트에 적힌 보안 관련 옵션은 이러함.'],
    ['이전 버전과의 전반적인 성능 비교 데이터도 공개되지 않았다는 점이 아쉽다.', '이전 버전과의 전반적인 성능 비교 데이터도 공개되지 않았다는 점이 아쉬움.'],
    ['결과는 그렇습니다.', '결과는 그러함.'],
    ['이 점이 아쉽습니다.', '이 점이 아쉬움.'],
    ['이전과 같습니다.', '이전과 같음.'],
    ['이 라이브러리는 C/C++ 기반입니다.', '이 라이브러리는 C/C++ 기반임.'],
    ['릴리스했습니다.', '릴리스했음.'],
    ['v1.0.0을 릴리스했습니다.', 'v1.0.0을 릴리스했음.'],
    ['함수가 제거됐다.', '함수가 제거됐음.'],
    ['함수가 제거됐습니다.', '함수가 제거됐음.'],
    ['호출은 취소됩니다.', '호출은 취소됨.'],
    ['호출은 취소된다.', '호출은 취소됨.'],
    ['옵션이 필요합니다.', '옵션이 필요함.'],
    ['함수가 제거되었다고 한다.', '함수가 제거되었다고 함.'],
    ['제약이 있습니다.', '제약이 있음.'],
    ['인증이 없다.', '인증이 없음.'],
    ['할 수 있다.', '할 수 있음.'],
    ['확인해 보겠습니다.', '확인해 보겠음.'],
  ])('%s', (a, b) => expect(toEumseum(a)).toBe(b));

  it.each(['이 모델은 오픈소스다.'])('명사 + 이다 아닌 "소스다"는 변환하지 않음: %s', (t) => expect(toEumseum(t)).toBeNull());

  it.each([
    '직접 데이터를 다루다.', '큰 모델을 나누다.', '설정을 쓰다.', '결과를 보다.', '오류를 고치다.', '값을 바꾸다.',
    '파일을 싣는다.', '집을 짓는다.', '소리를 듣습니다.', '도움을 줍니다.', '가장 큰 문제다.', '날씨가 어둡다.', '날씨가 어둡습니다.',
    '직접 만듭니다.', '직접 만든다.', '설정을 읽는다.', '더 쉽다.', '생각보다 크다.', '하늘이 파랗습니다.', '값이 싸다.', '이건 아닙니다.',
  ])('활용 추론이 필요한 형태는 기계 변환하지 않음(→ LLM 경로): %s', (t) => expect(toEumseum(t)).toBeNull());

  it('비낱말(문젬·필숨·속돔·어둡음·무섭음)이 나오지 않는다', () => {
    for (const x of ['문제다.', '필수다.', '속도다.', '어둡다.', '무섭다.', '어둡습니다.', '무섭습니다.', '실패다.']) expect(toEumseum(x)).toBeNull();
  });
});

describe('endingOnlyChange', () => {
  it('끝맺음만 바뀌면 통과', () => {
    expect(endingOnlyChange('옵션은 이렇습니다.', '옵션은 이러함.', 'eumseum')).toEqual([]);
  });
  it('앞부분·숫자·영문이 바뀌면 거절', () => {
    expect(endingOnlyChange('캐시는 FP8을 지원합니다 그리고 속도가 빠르고 안정적이며 널리 쓰입니다.', '캐시는 FP4를 지원함.', 'eumseum').length).toBeGreaterThan(0);
    expect(endingOnlyChange('35개 함수가 제거되었습니다.', '36개 함수가 제거됨.', 'eumseum')).toContain('숫자 변경');
  });
  it('말투가 목표와 다르면 거절', () => {
    expect(endingOnlyChange('좋습니다.', '좋아요.', 'eumseum')).toContain('종결 말투가 eumseum가 아님');
  });
});

const FIXTURE: Draft = {
  title: 't',
  sections: [
    {
      role: 'usage',
      factIds: ['F1'],
      paragraphs: [
        [
          S('MCP 도구 호출은 클라이언트 연결 해제 시 취소됨.', ['F1']),
          S('릴리스 노트에 적힌 보안 관련 옵션은 이렇습니다.'),
          S('$ llama-server --allow-unauthenticated-tools', [], { code: true }),
          S('이전 버전과의 전반적인 성능 비교 데이터도 공개되지 않았다는 점이 아쉽다.'),
          S('옵션이 더 있을까요?'),
          S('서버는 "열려 있습니다."'),
        ],
      ],
    },
  ],
};
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const noLlm = { llm: { chat: async () => { throw new Error('호출되면 안 됨'); } } } as any;

describe('fixRegister', () => {
  it('음슴체 페르소나: "이렇습니다"·"아쉽다"를 LLM 없이 음슴체로(표식·내용 불변, 명령·질문·인용 제외)', async () => {
    const d = clone(FIXTURE);
    expect(findRegisterMismatches(d, 'eumseum').map((t) => t.text)).toEqual([
      '릴리스 노트에 적힌 보안 관련 옵션은 이렇습니다.',
      '이전 버전과의 전반적인 성능 비교 데이터도 공개되지 않았다는 점이 아쉽다.',
    ]);
    const r = await fixRegister(d, 'eumseum', noLlm);
    expect(r.calls).toBe(0);
    expect(r.fixed.map((f) => f.how)).toEqual(['machine', 'machine']);
    const texts = d.sections[0].paragraphs[0].map((x) => x.text);
    expect(texts[1]).toBe('릴리스 노트에 적힌 보안 관련 옵션은 이러함.');
    expect(texts[3]).toBe('이전 버전과의 전반적인 성능 비교 데이터도 공개되지 않았다는 점이 아쉬움.');
    expect(texts[2]).toBe('$ llama-server --allow-unauthenticated-tools');
    expect(texts[4]).toBe('옵션이 더 있을까요?');
    expect(texts[5]).toBe('서버는 "열려 있습니다."');
    expect(d.sections[0].paragraphs[0][0].cardIds).toEqual(['F1']);
  });

  it('합니다체 페르소나 글은 그대로(합니다체 문장은 건드리지 않음, 음슴체 문장은 LLM 경로)', async () => {
    const d: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S('릴리스 노트에 적힌 옵션은 이렇습니다.'), S('호출은 취소됩니다.')]] }] };
    const before = clone(d);
    const r = await fixRegister(d, 'hapsyo', noLlm);
    expect(d).toEqual(before);
    expect(r.fixed).toEqual([]);
    expect(r.calls).toBe(0);
  });

  it('기계 변환이 안 되는 문장은 LLM 1회, 검사를 통과한 것만 적용', async () => {
    const d: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S('직접 만듭니다.'), S('이 모델은 하늘처럼 파랗습니다.'), S('이미 음슴체임.')]] }] };
    let calls = 0;
    const llm = { chat: async () => { calls++; return JSON.stringify({ fixes: [{ n: 1, text: '직접 만듦.' }, { n: 2, text: '이 모델은 바다처럼 파랗고 넓음.' }] }); } };
    const r = await fixRegister(d, 'eumseum', { llm } as any);
    expect(calls).toBe(1);
    expect(r.calls).toBe(1);
    expect(d.sections[0].paragraphs[0].map((x) => x.text)).toEqual(['직접 만듦.', '이 모델은 하늘처럼 파랗습니다.', '이미 음슴체임.']);
    expect(r.kept).toHaveLength(1);
    expect(r.kept[0].reason).toContain('검사 실패');
  });

  it('호출 예산 부족이거나 LLM 실패면 원문 유지', async () => {
    const mk = (): Draft => ({ title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S('직접 만듭니다.')]] }] });
    const d1 = mk();
    const r1 = await fixRegister(d1, 'eumseum', { llm: noLlm.llm, callsLeft: () => 3 } as any);
    expect(d1.sections[0].paragraphs[0][0].text).toBe('직접 만듭니다.');
    expect(r1.calls).toBe(0);
    const d2 = mk();
    const r2 = await fixRegister(d2, 'eumseum', noLlm);
    expect(d2.sections[0].paragraphs[0][0].text).toBe('직접 만듭니다.');
    expect(r2.kept).toHaveLength(1);
  });

  it('해요체 페르소나에도 같은 검사(합니다체 문장은 LLM 경로)', async () => {
    const d: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S('호출이 취소돼요.'), S('옵션이 필요합니다.')]] }] };
    const llm = { chat: async () => JSON.stringify({ fixes: [{ n: 1, text: '옵션이 필요해요.' }] }) };
    await fixRegister(d, 'haeyo', { llm } as any);
    expect(d.sections[0].paragraphs[0][1].text).toBe('옵션이 필요해요.');
  });
});

describe('용어 교정·소제목 접두·제목', () => {
  it('"시맨틱 버전링"→"시맨틱 버저닝", 코드·URL 제외', () => {
    expect(fixTerms('시맨틱 버전링 규칙이 도입됨.')).toBe('시맨틱 버저닝 규칙이 도입됨.');
    expect(fixTerms('`버전링` 은 그대로 https://x.io/버전링 이고 버전링은 바뀜')).toBe('`버전링` 은 그대로 https://x.io/버전링 이고 버저닝은 바뀜');
  });

  it('applyDeterministicFixes: 릴리스 소개 절의 "1단계:" 접두 제거, 설치 절차 절은 유지, 용어 교정', () => {
    const d: Draft = {
      title: 'llama.cpp v1.0.0, 시맨틱 버전링이 바꾸는 것',
      sections: [
        { role: 'concept', heading: '1단계: 버전 규칙과 API 안정성', factIds: [], paragraphs: [[S('시맨틱 버전링 규칙이 도입됨.')]] },
        { role: 'usage', heading: '1단계: 설치', factIds: [], paragraphs: [[S('$ brew install llama.cpp', [], { code: true })]] },
      ],
    };
    const rv = REVIEW();
    applyDeterministicFixes(d, rv);
    expect(d.sections[0].heading).toBe('버전 규칙과 API 안정성');
    expect(d.sections[1].heading).toBe('1단계: 설치');
    expect(d.sections[0].paragraphs[0][0].text).toBe('시맨틱 버저닝 규칙이 도입됨.');
    expect(d.sections[1].paragraphs[0][0].text).toBe('$ brew install llama.cpp');
    expect(d.title).toContain('버저닝');
    expect(rv.deterministicFixes?.stepPrefixes).toEqual(['1단계: 버전 규칙과 API 안정성']);
  });

  it('stepPrefixStripped: 역할 미상·usage는 유지', () => {
    expect(stepPrefixStripped('2단계: 메모리 효율', 'how')).toBe('메모리 효율');
    expect(stepPrefixStripped('2단계: 설정', 'usage')).toBeNull();
    expect(stepPrefixStripped('2단계: 설정', undefined)).toBeNull();
    expect(stepPrefixStripped('메모리 효율', 'how')).toBeNull();
  });

  it('개요 검증: 비절차 섹션의 "N단계:" 접두를 뗀다', () => {
    const ids = new Set(['F1', 'F2', 'F3', 'F4', 'F5']);
    const o = validateOutline(
      {
        title: 'llama.cpp v1.0.0, 시맨틱 버저닝이 바꾸는 것',
        sections: [
          { role: 'intro', purpose: '계기', factIds: ['F1'], size: 'short' },
          { role: 'concept', heading: '1단계: 버전 규칙과 API 안정성', purpose: 'x', factIds: ['F2', 'F3'], size: 'long' },
          { role: 'usage', heading: '2단계: 설치', purpose: 'y', factIds: ['F4', 'F5'], size: 'short' },
        ],
      },
      ids
    );
    expect(o.sections.find((s) => s.role === 'concept')?.heading).toBe('버전 규칙과 API 안정성');
    expect(o.sections.find((s) => s.role === 'usage')?.heading).toBe('2단계: 설치');
  });

  it('제목: 읽기형 메타 제목 거절, 정상 제목 통과', () => {
    for (const t of ['llama.cpp v1.0.0 릴리스 노트 읽고 정리한 메모', 'vLLM 문서를 읽고', 'llama.cpp v1.0.0 릴리스 노트 읽고 정리했다', 'MoE 캐시 논문 읽고 정리한 후기', '릴리스 노트를 읽고 정리']) {
      expect(isReadingMetaTitle(t), t).toBe(true);
      expect(titleViolations(t).length, t).toBeGreaterThan(0);
    }
    for (const t of ['llama.cpp v1.0.0, 시맨틱 버저닝과 MoE 캐시가 바꾸는 것', '릴리스 노트에 없는 마이그레이션 비용', 'Reason Network를 읽다가 눈에 걸린 점', '노트 앱 정리 습관이 바뀐 이유', '로컬 LLM으로 노트 정리', '릴리스 노트 정리 자동화']) {
      expect(isReadingMetaTitle(t), t).toBe(false);
    }
  });
});

describe('DTnXx1gFPTo 실측 본문 전체 회귀(gf-local 음슴체)', () => {
  /** 실측 body → Draft: "N단계: …"·"걸리는 점…" 줄은 소제목, 나머지는 문단(문장은 ". "로 분리, URL·이미지 줄 제외). */
  function ivqDraft(): Draft {
    const sections: Draft['sections'] = [{ role: 'intro', factIds: [], paragraphs: [] }];
    for (const block of IVQ_BODY.split(/\n\n+/)) {
      const b = block.trim();
      if (!b || /^https?:\/\//.test(b) || b.startsWith('(이미지')) continue;
      if (/^\d+단계:/.test(b) || b.startsWith('걸리는 점')) {
        sections.push({ heading: b, role: b.startsWith('걸리는') ? 'tradeoff' : 'concept', factIds: [], paragraphs: [] });
        continue;
      }
      sections[sections.length - 1].paragraphs.push(b.split(/(?<=\.)\s+/).map((t) => S(t)));
    }
    return { title: IVQ_TITLE, sections };
  }
  const all = (d: Draft) => d.sections.flatMap((s) => s.paragraphs.flat().map((x) => x.text));

  it('"이렇습니다"·"아쉽다"가 음슴체로, "버전링"→"버저닝", "1단계:" 접두 제거, 나머지 문장·표식 불변', async () => {
    const d = ivqDraft();
    const before = all(d);
    expect(before.some((t) => t.endsWith('이렇습니다.'))).toBe(true);
    expect(before.some((t) => t.endsWith('아쉽다.'))).toBe(true);
    const rv = REVIEW();
    applyDeterministicFixes(d, rv);
    const r = await fixRegister(d, 'eumseum', noLlm);
    const after = all(d);
    expect(r.calls).toBe(0);
    expect(after.some((t) => t.endsWith('옵션은 이러함.'))).toBe(true);
    expect(after.some((t) => t.endsWith('점이 아쉬움.'))).toBe(true);
    expect(after.join('\n')).not.toMatch(/버전링|이렇습니다|아쉽다\./);
    expect(after.join('\n')).toContain('시맨틱 버저닝');
    expect(d.sections.map((s) => s.heading).filter(Boolean)).toEqual(['버전 규칙과 API 안정성', '메모리 효율과 MoE 캐시 구조', '서버 보안 강화와 엔드포인트', '지원 모델 및 아키텍처 확장', '걸리는 점과 주의 사항']);
    // 바뀐 문장은 끝맺음/용어 외 변경 없음: 문장 수 동일, 나머지는 한 글자도 안 바뀜
    expect(after.length).toBe(before.length);
    const changed = after.filter((t, i) => t !== before[i]);
    expect(changed.length).toBeGreaterThanOrEqual(3);
    for (const t of after) expect(t).not.toMatch(/문젬|필숨|속돔|어둡음|무섭음/);
    // 비-음슴체 불일치가 남았다면 모두 kept(원문 유지)로 기록
    expect(findRegisterMismatches(d, 'eumseum').length).toBe(r.kept.length);
  });

  it('합니다체 페르소나로 같은 글을 보면 합니다체 문장은 그대로', async () => {
    const d: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S('옵션은 이렇습니다.'), S('호출이 취소됩니다.')]] }] };
    const before = clone(d);
    await fixRegister(d, 'hapsyo', noLlm);
    expect(d).toEqual(before);
  });
});

describe('용어 교정 뒤 review.sentences 동기화', () => {
  it('교정된 문장의 판정이 새 문구로 따라간다', () => {
    const d: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S('시맨틱 버전링이 도입됨.')]] }] };
    const rv = REVIEW();
    rv.sentences = [{ sentence: '시맨틱 버전링이 도입됨.', machine: [] } as any];
    applyDeterministicFixes(d, rv);
    expect(rv.sentences[0].sentence).toBe('시맨틱 버저닝이 도입됨.');
  });
});

import { describe, it, expect } from 'vitest';
import {
  distinctDomains, ensureTerminalPunct, findRepoPath, headingViolations, isNearDuplicate, polishDraft, sentenceSimilarity,
  sourceDomain, tidyText, titleViolations,
} from './quality.js';
import { parseSectionText, renderBody, buildCardRefs, type Draft } from './write-types.js';
import { makeBundle } from './write-fixtures.js';

describe('titleViolations (제목 형식 검사)', () => {
  it('머리표 [Local LLM] 금지', () => {
    expect(titleViolations('[Local LLM] microsoft/Aion-1.0-Instruct-2.3B 모델 카드 정리').join()).toContain('머리표');
    expect(titleViolations('[뉴스] 새 모델').join()).toContain('머리표');
    expect(titleViolations('【속보】 새 모델').join()).toContain('머리표');
    expect(titleViolations('중간에 [끼어든] 표기').join()).toContain('대괄호');
  });
  it('저장소 경로 owner/repo 금지', () => {
    expect(titleViolations('microsoft/Aion-1.0-Instruct-2.3B 써보기 전에 읽은 것들').join()).toContain('저장소 경로');
    expect(titleViolations('ollama/ollama 구조 읽기').join()).toContain('저장소 경로');
  });
  it('흔한 슬래시 표기(CI/CD, 24/7, and/or, I/O)는 허용', () => {
    expect(titleViolations('CI/CD 파이프라인에 에이전트를 붙일 때')).toEqual([]);
    expect(titleViolations('24/7 돌아가는 로컬 모델 서버')).toEqual([]);
    expect(titleViolations('읽기 and/or 쓰기 권한')).toEqual([]);
    expect(findRepoPath('I/O 병목')).toBeNull();
  });
  it('사람이 쓴 제목은 통과, 빈 제목·너무 긴 제목·마크다운은 위반', () => {
    expect(titleViolations('소형 모델 Aion을 훑어보며 알게 된 것들')).toEqual([]);
    expect(titleViolations('  ')).not.toEqual([]);
    expect(titleViolations('가'.repeat(81)).join()).toContain('길다');
    expect(titleViolations('**굵은** 제목').join()).toContain('마크다운');
  });
});

describe('headingViolations', () => {
  it('블로그식 짧은 평문은 통과, 번호·머리표·마침표·긴 줄은 위반', () => {
    expect(headingViolations('왜 이 모델을 봤냐면')).toEqual([]);
    expect(headingViolations('1. 모델 개요')).not.toEqual([]);
    expect(headingViolations('[개요] 모델')).not.toEqual([]);
    expect(headingViolations('설치는 이렇게 한다.')).not.toEqual([]);
    expect(headingViolations('가'.repeat(51))).not.toEqual([]);
  });
});

describe('마커 제거 후 공백·구두점 정리', () => {
  it('tidyText: " ." " ,"  이중 공백 정리', () => {
    expect(tidyText('명시하고 있음 .')).toBe('명시하고 있음.');
    expect(tidyText('A  B ,  C !')).toBe('A B, C!');
    expect(tidyText('끝났다 ..')).toBe('끝났다.');
  });
  it('parseSectionText: 문장 중간·끝 마커가 빠져도 " ." 가 남지 않는다', () => {
    const p = parseSectionText('라이선스는 MIT로 표기되어 있다 [F1] .\n\n전체의 약 6%는 다국어다 [F2]  [F1] . 사용 제한도 있다. [F2]', new Set(['F1', 'F2'])).flat();
    expect(p.map((s) => s.text)).toEqual(['라이선스는 MIT로 표기되어 있다.', '전체의 약 6%는 다국어다.', '사용 제한도 있다.']);
    expect(p[0].cardIds).toEqual(['F1']);
    for (const s of p) expect(s.text).not.toMatch(/\s\.|\s{2}/);
  });
  it('ensureTerminalPunct: 종결 부호가 없으면 마침표를 붙인다', () => {
    expect(ensureTerminalPunct('설치가 간단함')).toBe('설치가 간단함.');
    expect(ensureTerminalPunct('이미 끝났다.')).toBe('이미 끝났다.');
    expect(ensureTerminalPunct('정말인가요?')).toBe('정말인가요?');
    expect(ensureTerminalPunct('"인용이다."')).toBe('"인용이다."');
    expect(ensureTerminalPunct('목록:')).toBe('목록:');
  });
  it('renderBody: 마침표 없는 문장이 이어 붙지 않는다(문장 경계 보정)', () => {
    const draft: Draft = { title: 'T', sections: [{ factIds: ['F1'], paragraphs: [[
      { text: '합성 데이터도 섞여 있음', cardIds: ['F1'] }, { text: '전체의 약 6%는 다국어 데이터임', cardIds: ['F1'] },
    ]] }] };
    const { body } = renderBody(draft, buildCardRefs(makeBundle()));
    expect(body.split('\n\n')[0]).toBe('합성 데이터도 섞여 있음. 전체의 약 6%는 다국어 데이터임.');
  });
});

describe('근접 중복 문장', () => {
  it('sentenceSimilarity / isNearDuplicate: 거의 같은 문장은 높은 유사도, 다른 문장은 낮다', () => {
    expect(sentenceSimilarity('라이선스는 MIT로 표기되어 있다.', '라이선스는 MIT로 표기되어 있다')).toBe(1);
    expect(isNearDuplicate('라이선스는 MIT로 표기되어 있고 상업적 이용이 가능하다.', '라이선스는 MIT로 표기되어 있으며 상업적 이용이 가능하다.')).toBe(true);
    expect(isNearDuplicate('라이선스는 MIT로 표기되어 있다.', '사용 제한 섹션에는 의료 진단이 나온다.')).toBe(false);
  });
  it('수정문 + 원문 이어붙임: 한 문장이 다른 문장을 그대로 포함해도 중복', () => {
    const a = '모델 카드의 사용 제한 섹션에는 의료 진단이나 법적 판단에 쓰지 말라고 적혀 있다.';
    expect(isNearDuplicate(a, `${a} 이는 안전 문제 때문이다.`.replace('이는 안전 문제 때문이다.', ''))).toBe(true);
    expect(isNearDuplicate(a, `${a.slice(0, -1)} 한다고 한다.`)).toBe(true);
  });
  it('polishDraft: 근접 중복을 하나만 남기고 근거 카드는 합치며, 공백·마침표도 보정한다', () => {
    const draft: Draft = { title: 'T', sections: [
      { factIds: ['F1', 'F2'], paragraphs: [[
        { text: '라이선스는 MIT로 표기되어 있고 상업적 이용이 가능하다 .', cardIds: ['F1'] },
        { text: '이 모델은 다국어도 일부 지원한다', cardIds: ['F2'] },
      ]] },
      { factIds: ['F1'], paragraphs: [[
        { text: '라이선스는 MIT로 표기되어 있으며 상업적 이용이 가능하다.', cardIds: ['F3'] },
        { text: '그래서 부담 없이 써볼 만하다.', cardIds: [] },
      ]] },
    ] };
    const { draft: out, report } = polishDraft(draft);
    expect(out.sections[0].paragraphs[0].map((s) => s.text)).toEqual(['라이선스는 MIT로 표기되어 있고 상업적 이용이 가능하다.', '이 모델은 다국어도 일부 지원한다.']);
    expect(out.sections[0].paragraphs[0][0].cardIds).toEqual(['F1', 'F3']);
    expect(out.sections[1].paragraphs[0].map((s) => s.text)).toEqual(['그래서 부담 없이 써볼 만하다.']);
    expect(report.removedDuplicates).toHaveLength(1);
    expect(report.tidied).toBeGreaterThanOrEqual(2);
    expect(draft.sections[0].paragraphs[0][0].text).toContain(' .'); // 원본 불변
  });
  it('polishDraft: 문장이 모두 사라진 섹션은 제거', () => {
    const s = '같은 문장이 두 번 나오는 경우라서 하나만 남는다.';
    const d: Draft = { title: 'T', sections: [
      { factIds: ['F1'], paragraphs: [[{ text: s, cardIds: ['F1'] }]] },
      { factIds: ['F1'], paragraphs: [[{ text: s, cardIds: ['F1'] }]] },
    ] };
    expect(polishDraft(d).draft.sections).toHaveLength(1);
  });
});

describe('출처 도메인', () => {
  it('sourceDomain: www 제거, 서브도메인은 등록 도메인으로, co.kr류 처리', () => {
    expect(sourceDomain('https://www.github.com/a/b')).toBe('github.com');
    expect(sourceDomain('https://docs.example.com/x')).toBe('example.com');
    expect(sourceDomain('https://blog.example.co.kr/x')).toBe('example.co.kr');
    expect(sourceDomain('not a url')).toBe('');
  });
  it('distinctDomains: 같은 도메인의 다른 페이지는 1곳', () => {
    expect(distinctDomains(['https://a.example/1', 'https://a.example/2', 'https://www.a.example/3'])).toEqual(['a.example']);
    expect(distinctDomains(['https://a.example/1', 'https://b.example/2'])).toHaveLength(2);
  });
});

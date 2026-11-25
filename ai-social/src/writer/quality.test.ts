import { describe, it, expect } from 'vitest';
import {
  TITLE_RULES_TEXT,
  AI_TELL_RULES, brokenCommandReasons, hasExperienceClaim, DEMONSTRATIVE_ARTICLE_RATIO, DEMONSTRATIVE_PARA_RATIO, REGISTER_MISMATCH_MIN, REGISTER_MISMATCH_RATIO, claimsDiffer, classifyEnding,
  coreText, countEmoji, countLaughter, findAiTells, findStyleViolations, isReportTitle, isSectionSummarySentence, isSemanticDuplicate,
  mergeSemanticDuplicates, numberTokens, sentenceAiTells, startsDangling, unitKey,
  distinctDomains, ensureTerminalPunct, findRepoPath, headingViolations, isNearDuplicate, polishDraft, sentenceSimilarity,
  sourceDomain, tidyText, titleViolations, isSentenceTitle, isMetaTitle, sourceNameInTitle, isPredicateOnlyHeadingEcho, stripHeadingEchoes,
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

// ── ai-social-human-voice ───────────────────────────────────────────

const draftOf = (sections: { paragraphs: { text: string; cardIds?: string[]; code?: boolean }[][] }[]): Draft => ({
  title: 't',
  sections: sections.map((sec) => ({ factIds: ['F1', 'F2'], paragraphs: sec.paragraphs.map((p) => p.map((x) => ({ text: x.text, cardIds: x.cardIds ?? [], ...(x.code ? { code: true } : {}) }))) })),
});

describe('보고서형 제목 거부', () => {
  it('"X: Y 분석"·"~ 개요"·"~에 대한 고찰" 같은 제목을 거부한다', () => {
    for (const t of ['Reason Network: 에이전트 간 P2P 통신을 위한 메시징 레이어 분석', '로컬 LLM 양자화 분석', '에이전트 하네스 개요', '모델 안전성에 대한 고찰', '에이전트: 구조와 한계 정리']) {
      expect(isReportTitle(t), t).toBe(true);
      expect(titleViolations(t).join(), t).toContain('보고서형');
    }
  });
  it('블로그 제목은 통과한다(콜론이 있어도 보고서 명사로 끝나지 않으면 허용)', () => {
    for (const t of ['에이전트끼리 말을 거는 길, Reason Network를 읽다가', 'README 읽고 정리한 메모', '릴레이가 정말 평문을 못 볼까? 문서를 따라가 봤다', 'Aion: 작은 모델이 눈에 띈 이유']) expect(isReportTitle(t), t).toBe(false);
  });
});

describe('AI 티 표현 목록 (임계값 고정)', () => {
  const positives: [string, string][] = [
    ['next-section', '다음 섹션에서는 네트워크를 지탱하는 핵심 아키텍처를 구체적으로 살펴보겠습니다.'],
    ['next-section', '다음에서는 설치 절차를 알아보겠습니다.'],
    ['will-look', '이제 설정 파일을 살펴보겠습니다.'],
    ['need-to-look', '실제 운영 환경에서는 네트워크 상태를 정밀하게 모니터링할 필요가 있습니다.'],
    ['need-to-look', '그 구조를 살펴볼 필요가 있습니다.'],
    ['will-act', '오픈 소스 라이선스 채택은 커뮤니티 기여를 용이하게 하는 요소로 작용할 것입니다.'],
    ['seom', '협업하는 맥락을 주고받을 수 있는 환경을 제공하는 셈입니다.'],
    ['intent', '데이터 흐름의 직접성을 확보하려는 의도로 읽힙니다.'],
    ['design', '통신 단절을 방지하기 위한 설계로 보입니다.'],
    ['importance', '이 부분은 호환성 측면에서 구조의 중요성을 보여 줍니다.'],
    ['conclusion', '결론적으로 안정적인 편입니다.'],
  ];
  it.each(positives)('%s: %s', (id, text) => {
    const rule = AI_TELL_RULES.find((r) => r.id === id)!;
    expect(rule.re.test(text), `${id}`).toBe(true);
    expect(sentenceAiTells(text).length).toBeGreaterThan(0);
  });
  it('규칙 id가 서로 다르고 모두 설명 메시지가 있다', () => {
    expect(new Set(AI_TELL_RULES.map((r) => r.id)).size).toBe(AI_TELL_RULES.length);
    for (const r of AI_TELL_RULES) expect(r.message.length).toBeGreaterThan(5);
  });
  it('사람이 쓴 문장은 걸리지 않는다(오탐 가드)', () => {
    for (const t of [
      '솔직히 이 부분은 문서만으로는 모르겠습니다.',
      '설정 파일 최상단에 port 값을 적으면 됩니다.',
      '릴레이는 암호화된 바이트만 본다고 적혀 있습니다.',
      '직접 연결이 안 되면 릴레이로 넘어갑니다.',
      '아직 직접 돌려보진 않았습니다.',
      '여기서 좀 걸렸던 건 오프라인일 때입니다.',
    ]) expect(sentenceAiTells(t), t).toEqual([]);
  });

  it('섹션 끝 요약 문장 패턴(마지막 섹션 제외)', () => {
    expect(isSectionSummarySentence('이처럼 데몬과 릴레이가 함께 동작합니다.')).toBe(true);
    expect(isSectionSummarySentence('결국 중요한 건 연결 방식입니다.')).toBe(true);
    expect(isSectionSummarySentence('이러한 구조는 호환성을 보여줍니다.')).toBe(true);
    expect(isSectionSummarySentence('릴레이는 폴백으로 쓰입니다.')).toBe(false);
    const d = draftOf([
      { paragraphs: [[{ text: '데몬이 돕니다.', cardIds: ['F1'] }, { text: '이처럼 데몬과 릴레이가 함께 동작합니다.' }]] },
      { paragraphs: [[{ text: '설정은 간단합니다.', cardIds: ['F2'] }, { text: '결국 간단하다는 뜻입니다.' }]] },
    ]);
    const tells = findAiTells(d);
    expect([...tells.keys()]).toEqual([unitKey(0, 0, 1)]); // 마지막 섹션의 "결국…"은 마무리라 허용
    expect(tells.get(unitKey(0, 0, 1))![0]).toContain('요약');
  });

  it('"이러한/이렇게" 과다: 문단 비율 ≥ 0.34(2회 이상)이면 두 번째부터, 글 전체는 max(2, 8%) 초과분', () => {
    expect(DEMONSTRATIVE_PARA_RATIO).toBe(0.34);
    expect(DEMONSTRATIVE_ARTICLE_RATIO).toBe(0.08);
    const para = [{ text: '이러한 구조는 단순합니다.' }, { text: '이렇게 하면 빠릅니다.' }, { text: '포트는 하나입니다.' }];
    const t1 = findAiTells(draftOf([{ paragraphs: [para] }]));
    expect([...t1.keys()]).toEqual([unitKey(0, 0, 1)]);
    // 문단당 1회는 허용
    expect(findAiTells(draftOf([{ paragraphs: [[para[0], para[2], para[2]]] }])).size).toBe(0);
    // 글 전체: 문장 30개 중 지시어 문장 5개(허용 max(2, 2)=2) → 3개 초과 표시
    const mk = (i: number) => ({ text: i % 6 === 0 ? `이렇게 ${i}번째 설정을 합니다.` : `${i}번째 설정은 따로 있습니다.` });
    const paras = Array.from({ length: 30 }, (_, i) => [mk(i)]);
    const t2 = findAiTells(draftOf([{ paragraphs: paras }]));
    expect(t2.size).toBe(3);
  });
});

describe('가지치기 뒤 지시어 시작 검출', () => {
  it('앞 문장이 있어야 이해되는 지시어·접속어로 시작하면 true', () => {
    for (const t of ['이러한 구조는 단순합니다.', '이 구조는 폴백을 둡니다.', '이는 중요합니다.', '그래서 릴레이를 씁니다.', '하지만 예외가 있습니다.', '또한 로그도 남습니다.', '이때 포트가 고정됩니다.']) expect(startsDangling(t), t).toBe(true);
  });
  it('독립적으로 읽히는 문장은 false', () => {
    for (const t of ['릴레이는 폴백입니다.', '데몬은 각 컴퓨터에서 실행됩니다.', 'iroh로 직접 연결합니다.', '설정은 파일 최상단에 둡니다.']) expect(startsDangling(t), t).toBe(false);
  });
});

describe('숫자·부정 가드(QA 낮음 #1): 값만 다른 문장은 중복이 아니다', () => {
  it('숫자 토큰·부정 표지가 다르면 claimsDiffer', () => {
    expect(numberTokens('컨텍스트 1,024개와 8k')).toEqual(['1024', '8']);
    expect(claimsDiffer('컨텍스트 길이는 32k다.', '컨텍스트 길이는 8k다.')).toBe(true);
    expect(claimsDiffer('이 모델은 한국어를 지원한다.', '이 모델은 한국어를 지원하지 않는다.')).toBe(true);
    expect(claimsDiffer('라이선스는 MIT이며 상업적 이용이 가능하다.', '라이선스는 MIT이며 상업적 이용이 불가능하다.')).toBe(true);
    expect(claimsDiffer('릴레이는 폴백이다.', '릴레이가 폴백으로 쓰인다.')).toBe(false);
  });
  it('조건절의 부정("~할 수 없는 경우")은 주장의 부정으로 보지 않는다', () => {
    expect(claimsDiffer('직접 라우트를 설정할 수 없는 경우 릴레이가 폴백으로 작동합니다.', '릴레이가 폴백으로 작동합니다.')).toBe(false);
  });
  it('QA 재현 쌍은 isNearDuplicate가 false, polishDraft도 지우지 않는다', () => {
    expect(isNearDuplicate('컨텍스트 길이는 32k다.', '컨텍스트 길이는 8k다.')).toBe(false);
    expect(isNearDuplicate('이 모델은 한국어를 지원한다.', '이 모델은 한국어를 지원하지 않는다.')).toBe(false);
    expect(isNearDuplicate('라이선스는 MIT이며 상업적 이용이 가능하다.', '라이선스는 MIT이며 상업적 이용이 불가능하다.')).toBe(false);
    const d = draftOf([{ paragraphs: [[{ text: '이 모델은 한국어를 지원한다.', cardIds: ['F1'] }, { text: '이 모델은 한국어를 지원하지 않는다.', cardIds: ['F1'] }]] }]);
    const r = polishDraft(d);
    expect(r.draft.sections[0].paragraphs[0]).toHaveLength(2);
    expect(r.report.removedDuplicates).toEqual([]);
    expect(r.report.mergedDuplicates).toEqual([]);
  });
  it('같은 말을 어순만 바꾼 중복은 여전히 중복', () => {
    expect(isNearDuplicate('모델은 소형 언어 모델로 정의되어 있고 특정 작업에 특화되어 있다.', '모델은 소형 언어 모델로 정의되어 있으며 특정 작업에 특화되어 있다.')).toBe(true);
  });
});

describe('의미 중복 병합(같은 섹션·같은 카드)', () => {
  const a = { text: 'README에 따르면 각 컴퓨터에는 작은 데몬(daemon)이 실행됩니다.', cardIds: ['F1'] };
  const b = { text: '각 컴퓨터에는 작은 데몬이 실행되며, iroh를 통해 직접 연결되거나 실패 시 암호화된 바이트만 보는 릴레이를 경유합니다.', cardIds: ['F1', 'F2'] };
  it('지난 글의 "데몬 연달아" 사례: 하나로 합쳐 더 긴 문장을 남기고 카드를 합친다', () => {
    expect(coreText(a.text)).toBe('각 컴퓨터에는 작은 데몬이 실행됩니다.');
    expect(isSemanticDuplicate(a, b)).toBe(true);
    const d = draftOf([{ paragraphs: [[a, b]] }]);
    const r = polishDraft(d);
    expect(r.draft.sections[0].paragraphs[0]).toHaveLength(1);
    expect(r.draft.sections[0].paragraphs[0][0].text).toBe(b.text);
    expect(r.draft.sections[0].paragraphs[0][0].cardIds).toEqual(['F1', 'F2']);
    expect(r.report.mergedDuplicates).toEqual([{ removed: a.text, keptSimilarTo: b.text }]);
  });
  it('지난 글의 "릴레이 폴백 2번" 사례(같은 카드·다른 표현)도 합친다', () => {
    const c = { text: '전송 계층은 iroh를 통한 QUIC 기반 피어 투 피어 네트워킹을 사용하며 암호화된 릴레이 폴백을 제공합니다.', cardIds: ['F2'] };
    const e = { text: '직접 라우트를 설정할 수 없는 경우 암호화된 릴레이가 폴백으로 작동합니다.', cardIds: ['F2'] };
    expect(isSemanticDuplicate(c, e)).toBe(true);
    expect(mergeSemanticDuplicates({ paragraphs: [[c, e]] })).toHaveLength(1);
  });
  it('같은 카드여도 다른 사실(공유 어간이 적음)은 합치지 않는다', () => {
    const x = { text: '데몬은 각 컴퓨터에서 실행됩니다.', cardIds: ['F1'] };
    const y = { text: '첨부 파일은 개별 256 KB를 넘을 수 없습니다.', cardIds: ['F1'] };
    expect(isSemanticDuplicate(x, y)).toBe(false);
  });
  it('카드가 다르거나 마커가 없으면 합치지 않는다', () => {
    expect(isSemanticDuplicate(a, { ...b, cardIds: ['F3'] })).toBe(false);
    expect(isSemanticDuplicate({ ...a, cardIds: [] }, b)).toBe(false);
  });
  it('숫자·부정이 다르면 같은 카드·비슷한 문장도 합치지 않는다', () => {
    const p = { text: '첨부 파일은 개별 256 KB까지 보낼 수 있고 전체는 512 KB입니다.', cardIds: ['F1'] };
    const q = { text: '첨부 파일은 개별 128 KB까지 보낼 수 있고 전체는 512 KB입니다.', cardIds: ['F1'] };
    expect(isSemanticDuplicate(p, q)).toBe(false);
    const n = { text: '릴레이는 평문 데이터를 열람할 수 있습니다.', cardIds: ['F2'] };
    const m = { text: '릴레이는 평문 데이터를 열람하지 못합니다.', cardIds: ['F2'] };
    expect(isSemanticDuplicate(n, m)).toBe(false);
  });
  it('같은 문형에 낱말만 다른 문장 여러 개는 합치지 않는다(섹션 안에서 흔한 어간 제외)', () => {
    const words = ['사과', '바다', '구름', '기차', '도서관', '고양이', '시계', '우산', '기타', '정원'];
    const para = words.map((w, i) => ({ text: `${w}에 관한 ${words[(i + 3) % 10]} 이야기와 ${words[(i + 7) % 10]} 설명을 따로 적어 둔다.`, cardIds: ['F1'] }));
    expect(mergeSemanticDuplicates({ paragraphs: [para] })).toEqual([]);
  });
  it('명령 줄(code)은 의미 중복 대상이 아니다', () => {
    const c1 = { text: '$ reason-network setup', cardIds: ['F1'], code: true };
    const c2 = { text: '$ reason-network setup --yes', cardIds: ['F1'], code: true };
    expect(isSemanticDuplicate(c1, c2)).toBe(false);
  });
});

describe('문체 프로필 기계 검사(이모지·ㅋㅋ·말투 일관성)', () => {
  const hapsyo = { register: 'hapsyo', emoji: 'none', laughter: 'none' } as const;
  it('종결 말투 분류', () => {
    expect(classifyEnding('설치합니다.')).toBe('hapsyo');
    expect(classifyEnding('쓰시면 됩니다!')).toBe('hapsyo');
    expect(classifyEnding('이렇게 돼요.')).toBe('haeyo');
    expect(classifyEnding('그렇죠?')).toBe('haeyo');
    expect(classifyEnding('문서상으로는 지원함.')).toBe('eumseum');
    expect(classifyEnding('설정이 바뀌었다.')).toBe('da');
    expect(classifyEnding('$ npm i x')).toBeNull();
  });
  it('이모지·ㅋㅋ 개수', () => {
    expect(countEmoji('좋아요 🙂 정말 ✨')).toBe(2);
    expect(countLaughter('ㅋㅋ 그리고 ㅎㅎㅎ')).toBe(2);
  });
  it('이모지·ㅋㅋ 허용치(none=0)를 넘으면 해당 문장이 위반, minimal/rare는 2개까지', () => {
    const d = draftOf([{ paragraphs: [[{ text: '좋습니다 🙂' }, { text: '정말 그렇습니다 ㅋㅋ' }, { text: '평범합니다.' }]] }]);
    const v = findStyleViolations(d, hapsyo);
    expect([...v.keys()].sort()).toEqual([unitKey(0, 0, 0), unitKey(0, 0, 1)]);
    expect(findStyleViolations(d, { register: 'hapsyo', emoji: 'minimal', laughter: 'rare' }).size).toBe(0);
    const three = draftOf([{ paragraphs: [[{ text: '하나입니다 🙂' }, { text: '둘입니다 🙂' }, { text: '셋입니다 🙂' }]] }]);
    expect([...findStyleViolations(three, { register: 'hapsyo', emoji: 'minimal', laughter: 'none' }).keys()]).toEqual([unitKey(0, 0, 2)]);
  });
  it('말투 불일치는 3문장 이상·20% 이상일 때만 위반(합니다체 글에 구어 질문은 허용)', () => {
    expect(REGISTER_MISMATCH_MIN).toBe(3);
    expect(REGISTER_MISMATCH_RATIO).toBe(0.2);
    const mixed = draftOf([{ paragraphs: [[{ text: '설치합니다.' }, { text: '포트를 정합니다.' }, { text: '로그가 남아요.' }, { text: '이렇게 돼요.' }, { text: '끝나요.' }, { text: '정리합니다.' }]] }]);
    expect([...findStyleViolations(mixed, hapsyo).keys()]).toEqual([unitKey(0, 0, 2), unitKey(0, 0, 3), unitKey(0, 0, 4)]);
    const few = draftOf([{ paragraphs: [[{ text: '설치합니다.' }, { text: '포트를 정합니다.' }, { text: '로그가 남아요.' }, { text: '이렇게 돼요.' }, { text: '끝납니다.' }, { text: '정리합니다.' }, { text: '확인합니다.' }, { text: '저장합니다.' }]] }]);
    expect(findStyleViolations(few, hapsyo).size).toBe(0); // 2개뿐
    const questions = draftOf([{ paragraphs: [[{ text: '설치합니다.' }, { text: '그럼 포트는요?' }, { text: '어떻게 쓰죠?' }, { text: '직접 볼까요?' }, { text: '끝납니다.' }]] }]);
    expect(findStyleViolations(questions, hapsyo).size).toBe(0);
  });
  it('명령 줄은 문체 검사에서 제외된다', () => {
    const d = draftOf([{ paragraphs: [[{ text: '$ echo 🙂 ㅋㅋ', code: true }]] }]);
    expect(findStyleViolations(d, hapsyo).size).toBe(0);
  });
});

describe('polishDraft: 명령 줄 보존', () => {
  it('명령 줄은 마침표·공백 정리 없이 그대로, 같은 명령 중복만 제거', () => {
    const d = draftOf([{ paragraphs: [[{ text: '설치합니다', cardIds: ['F1'] }], [{ text: '$ curl -fsSL https://x.example/i.sh | sh', cardIds: ['F1'], code: true }], [{ text: '$ curl -fsSL https://x.example/i.sh | sh', cardIds: ['F1'], code: true }]] }]);
    const r = polishDraft(d);
    expect(r.draft.sections[0].paragraphs.map((p) => p[0].text)).toEqual(['설치합니다.', '$ curl -fsSL https://x.example/i.sh | sh']);
  });
});

describe('지어낸 직접 경험·깨진 명령 흔적 검사 (프로브에서 발견)', () => {
  it('"설치해 보니/돌려봤다" 같은 직접 경험 표현을 잡고, 부정("돌려보진 않았다")·읽은 경험은 허용', () => {
    for (const t of ['설치해 보니 생각보다 간단했다.', '직접 돌려봤는데 빨랐다.', '써 보니 편하다.', '사용해 봤더니', '테스트해 본 결과 안정적이다.']) expect(hasExperienceClaim(t), t).toBe(true);
    for (const t of ['직접 돌려보진 않았습니다.', '아직 설치해 보지는 못했어요.', '문서를 읽어 보니 한계가 적혀 있다.', 'README를 읽다 보니 눈에 걸렸다.']) expect(hasExperienceClaim(t), t).toBe(false);
  });
  it('제목에 직접 경험 표현이 있으면 제목 위반', () => {
    expect(titleViolations('에이전트끼리 대화한다는 Reason Network, 설치부터 해 보니 걸리는 점들').join()).toContain('직접 해 봤다');
    expect(titleViolations('에이전트끼리 대화한다는 Reason Network, 자료 읽어 보니 걸리는 점들')).toEqual([]);
  });
  it('URL이 지워진 명령("curl -fsSL | bash")·빈 따옴표("join \'\'")는 깨진 명령으로 검출', () => {
    expect(brokenCommandReasons("네트워크 가입은 curl -fsSL | bash -s -- network join '' 형태입니다.").length).toBe(2);
    expect(brokenCommandReasons('curl 명령어로 설치 스크립트를 실행합니다.')).toEqual([]);
    expect(brokenCommandReasons('--file 옵션으로 파일을 첨부합니다.')).toEqual([]);
  });
  it('parseSectionText가 문장 속 URL·꺾쇠를 지우는 실제 결과가 깨진 명령 검사에 걸린다', () => {
    const p = parseSectionText("가입은 curl -fsSL https://x.example/install.sh | bash -s -- network join '<link>' 형태입니다. [F1]", new Set(['F1']));
    expect(brokenCommandReasons(p[0][0].text).length).toBeGreaterThan(0);
  });
});

describe('경험·전문 표현 검사 (QA #4)', () => {
  it('지어낸 경험·전문(傳聞)은 잡는다', () => {
    for (const t of ['제 경험상 이 도구는 안정적이다.', '회사 동료가 이미 쓰고 있다고 한다.', '주변에서 쓰는 걸 보면 반응이 좋다.', '써 본 사람들이 만족한다고 한다.', '친구가 써서 좋다더라.', '설치해 보니 간단했다.']) expect(hasExperienceClaim(t), t).toBe(true);
  });
  it('문서를 읽고 정리·확인한 문장은 허용한다', () => {
    for (const t of ['문서를 정리해 보니 흐름이 보인다.', '로그를 확인해 보니 재시도가 없다.', 'README를 읽어 보니 설치는 한 줄이다.', '릴리스 노트를 훑어보니 변경이 많다.', '원문을 다시 읽어 보면 조건이 다르다.', '직접 돌려보진 않았습니다.']) expect(hasExperienceClaim(t), t).toBe(false);
  });
});

describe('제목 검사 강화·소제목 서술어 에코 (ai-social-topic-title-echo)', () => {
  const REAL = 'Reason Network README와 관련 웹 문서를 참고하여 에이전트 간 통신의 구조와 한계를 정리합니다.';
  it('실측 제목(문장형·메타·출처 이름)은 거절', () => {
    const v = titleViolations(REAL).join('\n');
    expect(v).toContain('문장형');
    expect(v).toContain('메타');
    expect(v).toContain('출처 이름');
  });
  it('문장형·메타·출처 이름 제목 각각', () => {
    expect(isSentenceTitle('Reason Network 설치 흐름을 봤습니다')).toBe(true);
    expect(isSentenceTitle('에이전트끼리 대화시키는 구조.')).toBe(true);
    expect(isSentenceTitle('이 도구는 릴레이를 씁니다.')).toBe(true);
    expect(isMetaTitle('Reason Network README를 참고하여 에이전트 통신 구조를 정리합니다.')).toBe(true);
    expect(isMetaTitle('Reason Network 구조를 정리해 본다')).toBe(true);
    expect(isMetaTitle('Reason Network에 대해 알아보자')).toBe(true);
    expect(isMetaTitle('에이전트 통신 구조를 살펴봅니다')).toBe(true);
    expect(sourceNameInTitle('Reason Network README로 읽는 구조')).toContain('README');
    expect(sourceNameInTitle('README를 읽고 정리한 Reason Network')).toContain('README');
    expect(sourceNameInTitle('Reason Network README 정리')).toContain('README');
    expect(sourceNameInTitle('관련 웹 문서 정리')).not.toBeNull();
    expect(sourceNameInTitle('Reason Network 문서에서 구조를 읽다')).not.toBeNull();
  });
  it('명사구로 끝나는 제목·출처를 내세우지 않는 README 언급은 메타·출처 이름이 아니다(오탐 방지)', () => {
    for (const t of ['메시지를 정리한 규칙', '오프라인 수신함을 정리한 릴레이 설계', 'Reason Network를 정리한 노트', '웹 문서 없이 만드는 사내 위키', '관련 자료 없이 시작하기', '문서에서 읽은 그대로 vs 실제 동작', 'README 없이 시작하는 에이전트 통신', 'Reason Network를 참고한 설계 노트', '에이전트 통신을 살펴본 한계와 대안']) {
      expect(isMetaTitle(t)).toBe(false);
      expect(sourceNameInTitle(t)).toBeNull();
      expect(titleViolations(t)).toEqual([]);
    }
  });
  it('출처 이름 패턴은 낱말 경계·형태를 제한한다(QA 회차 3 #2)', () => {
    for (const t of ['문서를 읽고 쓰는 협업 도구', 'README 본문에서 시작하는 에이전트 통신', 'README 읽기 좋은 저장소 구조', '자료를 참고해 만든 체크리스트']) {
      expect(sourceNameInTitle(t)).toBeNull();
      expect(titleViolations(t)).toEqual([]);
    }
    for (const t of ['Reason Network README와 관련 웹 문서를 참고하여 에이전트 간 통신의 구조와 한계를 정리합니다.', 'README를 읽고 정리한 에이전트 통신', '공식 문서를 참고하여 살펴본 에이전트 통신']) {
      expect(sourceNameInTitle(t)).not.toBeNull();
      expect(titleViolations(t).join(' ')).toContain('출처 이름');
    }
  });
  it('정상 제목은 통과', () => {
    for (const t of ['Reason Network로 에이전트끼리 대화시키기, 구조와 걸리는 점', '에이전트끼리 메시지를 주고받는다면, 릴레이는 누가 보나?', 'Ollama 0.12 새 기능']) {
      expect(titleViolations(t)).toEqual([]);
    }
  });
  it('소제목 + 서술어만 붙은 첫 문장은 에코, 내용이 붙은 문장은 유지', () => {
    const h = '구조상 확인해야 할 한계와 주의점';
    expect(isPredicateOnlyHeadingEcho('구조상 확인해야 할 한계와 주의점이 있습니다.', h)).toBe(true);
    expect(isPredicateOnlyHeadingEcho('구조상 확인해야 할 한계와 주의점을 살펴봅니다.', h)).toBe(true);
    expect(isPredicateOnlyHeadingEcho('구조상 확인해야 할 한계와 주의점입니다', h)).toBe(true);
    expect(isPredicateOnlyHeadingEcho('구조상 확인해야 할 한계와 주의점에 대해 알아봅니다.', h)).toBe(true);
    expect(isPredicateOnlyHeadingEcho('구조상 확인해야 할 한계와 주의점은 릴레이 의존입니다.', h)).toBe(false);
    expect(isPredicateOnlyHeadingEcho('구조상 한계는 릴레이 의존입니다.', h)).toBe(false);
    expect(isPredicateOnlyHeadingEcho('구조상 확인해야 할 한계와 주의점이 있습니다. 먼저 릴레이입니다.', h)).toBe(false);
    const paras = [[{ text: '구조상 확인해야 할 한계와 주의점이 있습니다.', cardIds: [] }, { text: '원격 수신이 에이전트로의 핸드오프를 보장하지 않습니다.', cardIds: ['F1'] }]];
    expect(stripHeadingEchoes(paras as any, h)).toEqual(['구조상 확인해야 할 한계와 주의점이 있습니다.']);
    expect(paras[0]).toHaveLength(1);
  });
});

describe('제목 규칙 문구 ↔ titleViolations (ai-social-title-recover)', () => {
  // 규칙을 추가하면 여기에 (대표 위반 제목, 프롬프트 문구에 있어야 할 키워드)를 함께 추가한다
  const RULES: [string, string][] = [
    ['[Local LLM] 모델 정리', '머리표'],
    ['microsoft/Aion-1.0 이야기', 'owner/repo'],
    ['**굵게** 제목', '마크다운'],
    ['설치해 보니 괜찮다', '써 보니'],
    ['Aion: 성능 분석', '보고서형'],
    ['Aion을 소개합니다', '문장형'],
    ['Aion에 대해 알아보자', '메타'],
    ['Reason Network README 정리', '출처 이름'],
    ['Aion 릴리스 노트 읽고 정리한 메모', '읽고 정리한'],
    ['가'.repeat(81), '80자'],
  ];
  it.each(RULES)('위반 제목 %s → titleViolations가 거절하고 TITLE_RULES_TEXT에 "%s" 안내가 있다', (title, kw) => {
    expect(titleViolations(title).length, title).toBeGreaterThan(0);
    expect(TITLE_RULES_TEXT).toContain(kw);
  });
});

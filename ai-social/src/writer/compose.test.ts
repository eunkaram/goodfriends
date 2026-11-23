import { describe, it, expect } from 'vitest';
import { composeDraft, buildComposeSystemPrompt, buildComposeUserPrompt, splitSections, renderDraft } from './compose.js';
import { getBlogStyle } from '../personas/blog-styles.js';
import { buildCardRefs, parseSectionText, splitLongParagraphs } from './write-types.js';
import { makeBundle, mockLlm, persona, usr } from './write-fixtures.js';
import type { Outline } from './outline.js';

const outline: Outline = {
  title: 'Ollama 새 버전',
  angle: '릴리스 노트 정리',
  lengthHint: 'medium',
  sections: [
    { heading: '무엇이 바뀌었나', role: 'intro', size: 'long', purpose: '릴리스 소개', factIds: ['F1', 'F2'] },
    { role: 'opinion', size: 'short', purpose: '논문 결과', factIds: ['F3'] },
  ],
};

describe('parseSectionText', () => {
  const allowed = new Set(['F1', 'F2']);
  it('문장별 마커를 cardIds로 옮기고 텍스트에서 제거(마침표 앞/뒤 모두)', () => {
    const p = parseSectionText('릴리스 노트 보니까 v0.12.3이 나왔다. [F1] GPT-OSS도 된다[F2].', allowed);
    expect(p[0].map((s) => s.text)).toEqual(['릴리스 노트 보니까 v0.12.3이 나왔다.', 'GPT-OSS도 된다.']);
    expect(p[0].map((s) => s.cardIds)).toEqual([['F1'], ['F2']]);
  });
  it('버전 숫자의 점에서는 문장을 자르지 않는다', () => {
    const p = parseSectionText('v1.2.3 이 나왔다 [F1]', allowed);
    expect(p[0]).toHaveLength(1);
  });
  it('허용 밖 마커 무시, 마크다운·URL 제거, 빈 줄로 문단 구분', () => {
    const p = parseSectionText('## 제목\n- **굵게** 시작이다. [F7]\n\n1. 둘째 문단 https://x.example/a 이다. [F2]', allowed);
    expect(p).toHaveLength(2);
    expect(p[0].map((x) => x.text)).toEqual(['제목', '굵게 시작이다.']);
    expect(p[1][0].text).toBe('둘째 문단 이다.');
    expect(JSON.stringify(p)).not.toMatch(/[#*]|https?:/);
  });
});

describe('parseSectionText 확장 (줄바꿈·약어·마크다운)', () => {
  const allowed = new Set(['F1', 'F2']);
  it('줄바꿈은 문장 경계 — 다음 줄 마커가 앞 줄 근거로 번지지 않는다', () => {
    const p = parseSectionText('줄1 마커없음\n줄2 마커없음 [F2]', allowed);
    expect(p[0]).toEqual([{ text: '줄1 마커없음', cardIds: [] }, { text: '줄2 마커없음', cardIds: ['F2'] }]);
  });
  it('마커만 있는 줄은 앞 문장에 붙는다', () => {
    const p = parseSectionText('문장이다.\n[F1]', allowed);
    expect(p[0]).toEqual([{ text: '문장이다.', cardIds: ['F1'] }]);
  });
  it('e.g. / i.e. / vs. 에서는 분리하지 않는다', () => {
    const p = parseSectionText('로컬 모델, e.g. 작은 것들이 좋다. [F1] A vs. B 는 다르다. [F2]', allowed);
    expect(p[0].map((s) => s.text)).toEqual(['로컬 모델, e.g. 작은 것들이 좋다.', 'A vs. B 는 다르다.']);
  });
  it('링크·표·기울임·HTML 태그 정리', () => {
    const p = parseSectionText('[릴리스 노트](https://x.example/a) 참고다. [F1]\n| 항목 | 값 |\n|---|---|\n| a | b |\n*기울임* 문장<br>끝이다.\n<b>태그</b> 제거', allowed);
    const texts = p[0].map((s) => s.text);
    expect(texts[0]).toBe('릴리스 노트 참고다.');
    expect(texts.join('|')).toContain('항목, 값');
    expect(texts.join('\n')).not.toMatch(/\||<|>|\*|\]\(/);
    expect(texts.join('|')).toContain('기울임 문장 끝이다.');
  });
});

describe('출처 줄 형식', () => {
  it('"- 출처명 URL" 인라인 줄이며 URL만 단독인 줄이 없다(frontend parseBodySegments가 OG 카드를 만들지 않도록)', async () => {
    const bundle = makeBundle();
    const d = { title: 't', sections: [{ factIds: ['F1', 'F3'], paragraphs: [[{ text: 'a.', cardIds: ['F1'] }, { text: 'b.', cardIds: ['F3'] }]] }] };
    const { body } = renderDraft(d, bundle);
    const lines = body.split('\n');
    const refs = lines.slice(lines.indexOf('참고') + 1);
    expect(refs).toEqual(['- Ollama release https://a.example/post', '- Paper https://b.example/paper']);
    expect(lines.some((l) => /^https?:\/\/\S+$/.test(l.trim()))).toBe(false);
  });
});

describe('parseSectionText 명령 줄', () => {
  const allowed = new Set(['F1', 'F2']);
  it('"$ 명령 [F1]" 줄은 URL·마침표·옵션을 그대로 둔 한 줄 문단(code)으로 보존한다', () => {
    const p = parseSectionText('설치는 한 줄입니다. [F1]\n$ curl -fsSL https://x.example/install.sh | sh [F1]\n$ npm i -g reason-network\n\n끝납니다.', allowed);
    expect(p).toHaveLength(4);
    expect(p[1]).toEqual([{ text: '$ curl -fsSL https://x.example/install.sh | sh', cardIds: ['F1'], code: true }]);
    expect(p[2]).toEqual([{ text: '$ npm i -g reason-network', cardIds: [], code: true }]);
  });
  it('백틱으로 감싼 명령 줄도 받는다(백틱만 제거)', () => {
    const p = parseSectionText('`$ pip install foo` [F2]', allowed);
    expect(p[0][0]).toMatchObject({ text: '$ pip install foo', code: true, cardIds: ['F2'] });
  });
  it('렌더링: 명령 줄은 독립 줄로, 마침표가 붙지 않고, URL 포함 명령도 단독 링크 줄이 아니다', () => {
    const bundle = makeBundle();
    const d = { title: 't', sections: [{ factIds: ['F1', 'F3'], paragraphs: [[{ text: '설치합니다.', cardIds: ['F1'] }], [{ text: '$ curl -fsSL https://x.example/i.sh | sh', cardIds: ['F1'], code: true }], [{ text: '끝.', cardIds: ['F3'] }]] }] };
    const { body } = renderDraft(d, bundle);
    expect(body).toContain('설치합니다.\n\n$ curl -fsSL https://x.example/i.sh | sh\n\n끝.');
    expect(body.split('\n').some((l) => /^https?:\/\/\S+$/.test(l.trim()) && !l.startsWith('-'))).toBe(false);
  });
});

describe('splitSections', () => {
  it('=== N === 경계로 나누고, 경계가 없고 섹션이 하나면 전체를 1번으로 본다', () => {
    const m = splitSections('=== 1 ===\n가나다.\n=== 2 ===\n라마바.', 2);
    expect([...m.keys()]).toEqual([1, 2]);
    expect(m.get(2)).toBe('라마바.');
    expect(splitSections('그냥 본문.', 1).get(1)).toBe('그냥 본문.');
    expect(splitSections('그냥 본문.', 2).size).toBe(0);
  });
  it('범위 밖·빈 섹션·중복 번호는 버린다', () => {
    const m = splitSections('=== 1 ===\n\n=== 3 ===\n범위 밖.\n=== 2 ===\n둘.\n=== 2 ===\n또 둘.', 2);
    expect([...m.keys()]).toEqual([2]);
    expect(m.get(2)).toBe('둘.');
  });
});

describe('compose 프롬프트 (사람 블로그 문체 재설계)', () => {
  const style = getBlogStyle('gf-local');
  const bundle = makeBundle();
  it('시스템 프롬프트: 페르소나 문체 프로필·도입 규칙·장단점/의견·명령 줄·AI 티 금지·마커 비율이 들어 있다', () => {
    const sys = buildComposeSystemPrompt(persona, style, { ...outline, frame: 'steps' });
    for (const phrase of ['음슴체', '왜 이 글을 쓰나', '개념 정의로 글을 시작하지 마세요', '장단점', '개인 의견', '읽는 사람으로서의 진짜 경험', '직접 써봤다', '$ 명령 [F3]', '다음에서는/다음 섹션에서는 ~살펴보겠습니다', '=== 번호 ===', '출처 종류', '종결 부호', '조건·범위·인과', '고르지 않게', '단계 기록형']) expect(sys).toContain(phrase);
    expect(sys).not.toContain('% 이상'); // 마커 비율 요구는 폐기됐다(사실 문장에만 [F#]/[S#], 설명·의견은 마커 없이)
    expect(sys).toContain('[S2]');
    expect(sys).not.toContain('절반 이상');
    expect(sys).not.toContain('2~5문장');
  });
  it('사용자 프롬프트: 섹션 배정(번호·소제목·역할·분량·카드)과 배정된 카드 전체를 함께 준다', () => {
    const p = buildComposeUserPrompt(outline, buildCardRefs(bundle));
    expect(p).toContain('1. 소제목: 무엇이 바뀌었나 / 역할: 도입');
    expect(p).toContain('분량: 길게');
    expect(p).toContain('분량: 짧게(2~3줄로 끝)');
    expect(p).toContain('쓸 카드: F1, F2');
    for (const id of ['[F1]', '[F2]', '[F3]']) expect(p).toContain(id);
    expect(p).toContain('[출처 종류:');
    expect(buildComposeUserPrompt(outline, buildCardRefs(bundle), '섹션 2번 없음')).toContain('[이전 응답 문제] 섹션 2번 없음');
  });
});

describe('composeDraft — 글 전체를 한 번에 (렌더링은 renderDraft)', () => {
  const full = '=== 1 ===\nREADME를 읽다가 v0.12.3이 2026년 11월 4일에 나왔다는 줄에서 멈췄다. [F1]\n\n**GPT-OSS** 지원이 붙었다. [F2]\n\n=== 2 ===\n논문에서는 MMLU에서 12% 올랐다고 한다. [F3]';
  it('LLM을 한 번만 부르고, 카드 목록·섹션 배정을 같이 주며, 섹션별 카드만 근거로 인정한다', async () => {
    const llm = mockLlm(() => full);
    const bundle = makeBundle();
    const draft = await composeDraft(bundle, outline, persona, { llm });
    expect(llm.calls).toHaveLength(1);
    expect(usr(llm.calls[0].messages)).toContain('[F3]');
    expect(usr(llm.calls[0].messages)).toContain('MMLU');
    expect(draft.sections).toHaveLength(2);
    expect(draft.sections[0].heading).toBeUndefined(); // 도입(intro) 섹션은 개요에 소제목이 있어도 붙이지 않는다
    expect(draft.sections[0].paragraphs[0][0].cardIds).toEqual(['F1']);
    const { body, usedUrls } = renderDraft(draft, bundle);
    expect(body).not.toMatch(/\[F\d+\]|===/);
    expect(body.split('\n\n참고\n')[0]).not.toMatch(/\*\*|^#|^[-*] /m);
    expect(body).not.toContain('무엇이 바뀌었나');
    expect(usedUrls).toEqual(['https://a.example/post', 'https://b.example/paper']);
  });
  it('섹션 경계가 빠지면 피드백과 함께 다시 요청하고, 계속 실패하면 ComposeError(3회)', async () => {
    let n = 0;
    const llm = mockLlm(() => (n++ === 0 ? '=== 1 ===\n첫 섹션만 있다. [F1]' : full));
    const draft = await composeDraft(makeBundle(), outline, persona, { llm });
    expect(draft.sections).toHaveLength(2);
    expect(usr(llm.calls[1].messages)).toContain('2번 본문이 없거나');
    await expect(composeDraft(makeBundle(), outline, persona, { llm: mockLlm(() => '   ') })).rejects.toThrow(/비었다/);
  });
  it('이전 문서에서 설치 명령이 빠지던 문제: 명령 줄이 본문까지 그대로 살아남는다', async () => {
    const llm = mockLlm(() => '=== 1 ===\n설치는 이렇게 합니다. [F1]\n\n$ curl -fsSL https://a.example/install.sh | sh [F1]\n\n=== 2 ===\n끝입니다. [F3]');
    const draft = await composeDraft(makeBundle(), outline, persona, { llm });
    const { body } = renderDraft(draft, makeBundle());
    expect(body).toContain('\n\n$ curl -fsSL https://a.example/install.sh | sh\n\n');
  });
});

describe('긴 문단 나누기·섹션 역할 기록', () => {
  it('문장 5개 이상 문단은 문장 경계에서 2~3문장씩 균형 있게 나눈다(4문장 이하는 그대로, 명령 줄 유지)', () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ text: `문장 ${i + 1}.`, cardIds: [] as string[] }));
    expect(splitLongParagraphs([mk(4)]).map((p) => p.length)).toEqual([4]);
    expect(splitLongParagraphs([mk(5)]).map((p) => p.length)).toEqual([3, 2]);
    expect(splitLongParagraphs([mk(8)]).map((p) => p.length)).toEqual([3, 3, 2]);
    expect(splitLongParagraphs([mk(12)]).map((p) => p.length)).toEqual([3, 3, 3, 3]);
    const code = [{ text: '$ npm i x', cardIds: [], code: true }];
    expect(splitLongParagraphs([code, mk(1)])).toEqual([code, mk(1)]);
  });
  it('composeDraft: 모델이 한 문단에 몰아 써도 4문장 이하로 나누고, 개요의 role을 섹션에 기록한다', async () => {
    const one = Array.from({ length: 9 }, (_, i) => `설정 ${i + 1}번을 읽었다. [F1]`).join(' ');
    const llm = mockLlm(() => `=== 1 ===\n${one}\n\n=== 2 ===\n끝이다. [F3]`);
    const draft = await composeDraft(makeBundle(), outline, persona, { llm });
    expect(draft.sections[0].paragraphs.map((p) => p.length)).toEqual([3, 3, 3]);
    expect(draft.sections.map((s) => s.role)).toEqual(['intro', 'opinion']);
  });
});

describe('명령 줄 출처 밝히기·원문 줄 전체 일치 프롬프트 (회차 2)', () => {
  it('프롬프트가 원문 한 줄 전체와 같게, 바로 앞 문장에서 출처를 밝히게 요구한다', () => {
    const sys = buildComposeSystemPrompt(persona, getBlogStyle('gf-local'), { ...outline, frame: 'steps' });
    for (const w of ['원문의 한 줄 전체와 같아야', '잘라 쓰거나 이어 붙이지', '어느 출처', 'README에 적힌 설치 명령']) expect(sys).toContain(w);
  });
  it('백틱 허용 프로필(gf-coding)은 규칙 7이 인라인 백틱을 허용하고 파서가 보존한다', async () => {
    const sys = buildComposeSystemPrompt(persona, getBlogStyle('gf-coding'), { ...outline, frame: 'claims' });
    expect(sys).toContain('`백틱`만 허용');
    expect(sys).not.toContain('백틱을 쓰지 마세요');
    const llm = mockLlm(() => '=== 1 ===\n`list_team`을 읽다가 멈췄다. [F1]\n\n=== 2 ===\n끝이다. [F3]');
    const d = await composeDraft(makeBundle(), outline, { ...persona, id: 'gf-coding' }, { llm });
    expect(d.sections[0].paragraphs[0][0].text).toContain('`list_team`');
  });
});

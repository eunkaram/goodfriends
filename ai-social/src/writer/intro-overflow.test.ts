/** ai-social-intro-overflow: 도입(소제목 없는 첫 부분)에 설치·데몬 문단이 섞인 초안(draft-lms8 실측 문장) */
import { describe, it, expect } from 'vitest';
import { polishDraft, splitIntroOverflow } from './quality.js';
import type { Draft, DraftSentence } from './write-types.js';

const S = (text: string, extra: Partial<DraftSentence> = {}): DraftSentence => ({ text, cardIds: [], ...extra });

// draft-lms8 본문 앞 3문단 그대로(문장 단위로 쪼갠 것)
const P1 = [
  S('블로그에 따르면 llmster는 GUI에 의존하지 않고 서버에서 실행되도록 패키지화된 LM Studio 데스크톱 앱의 핵심 부분이며, 클라우드 서버나 CI 환경, GPU 랙 등에서도 GUI 없이 독립적으로 데몬을 실행할 수 있는 구조적 변화를 담고 있습니다.'),
  S('GUI를 띄우지 않고 터미널만으로 전체 워크플로우를 관리할 수 있다는 점은 자동화 파이프라인이나 리소스가 제한된 서버 환경에서 상당한 이점으로 작용할 듯합니다.'),
  S('온프레미스 인프라를 관리하는 입장에서는 GUI 의존도가 높은 소프트웨어가 서버 환경에서 어떻게 동작할지 항상 의문이 생깁니다.'),
];
const MOTIVE = "제가 이 자료에 주목한 이유는 'headless'라는 키워드 때문입니다.";
const INSTALL = '자료에서는 Linux와 Mac에서는 curl 스크립트를, Windows에서는 .ps1 파일을 통해 설치를 진행하도록 안내하고 있습니다.';
const P3 = [S('설치가 완료되면 lms daemon up 명령어로 데몬을 시작합니다.'), S('이후 모델 다운로드와 서버 시작, 대화 세션 진입까지 모두 CLI로 제어할 수 있게 됩니다.')];
const BODY = [S('LM Studio 0.4.0과 llama.cpp 2.0.0 업그레이드를 통해 병렬 요청을 처리할 수 있게 되었습니다.')];

const lms8 = (): Draft => ({
  title: 'llmster',
  sections: [
    { role: 'intro', factIds: [], paragraphs: [P1.map((x) => ({ ...x })), [S(MOTIVE), S(INSTALL)], P3.map((x) => ({ ...x }))] },
    { role: 'concept', heading: 'LM Studio 0.4.0의 Continuous Batching 도입', factIds: [], paragraphs: [BODY.map((x) => ({ ...x }))] },
  ],
});

describe('도입 넘침 분리', () => {
  it('회귀: 3문단 도입 — 동기 문장은 도입에 남기고 설치·데몬 문단은 소제목 절로 나눈다', () => {
    const d = lms8();
    const r = splitIntroOverflow(d);
    expect(r?.movedParagraphs).toBe(2);
    expect(r?.movedMotive).toBe(MOTIVE);
    expect(d.sections).toHaveLength(3);
    expect(d.sections[0].heading).toBeUndefined();
    expect(d.sections[0].paragraphs).toHaveLength(1);
    expect(d.sections[0].paragraphs[0].map((x) => x.text)).toEqual([...P1.map((x) => x.text), MOTIVE]);
    expect(d.sections[1].heading).toBe('사용 흐름');
    expect(d.sections[1].paragraphs.flat().map((x) => x.text)).toEqual([INSTALL, ...P3.map((x) => x.text)]);
    expect(d.sections[2].heading).toBe('LM Studio 0.4.0의 Continuous Batching 도입');
  });
  it('polishDraft: 옵션을 켜야 나누고 기록한다', () => {
    const off = polishDraft(lms8());
    expect(off.draft.sections).toHaveLength(2);
    const on = polishDraft(lms8(), { splitIntroOverflow: true });
    expect(on.draft.sections).toHaveLength(3);
    expect(on.report.introSplit?.heading).toBe('사용 흐름');
    // 두 번째 실행은 불변
    expect(splitIntroOverflow(on.draft)).toBeUndefined();
  });
  it('짧은 정상 도입(1~2문단, 설치 신호 없음)은 불변', () => {
    const d: Draft = { title: 't', sections: [{ role: 'intro', factIds: [], paragraphs: [P1, [S(MOTIVE)]] }, { role: 'concept', heading: '소제목', factIds: [], paragraphs: [BODY] }] };
    const before = JSON.stringify(d);
    expect(splitIntroOverflow(d)).toBeUndefined();
    expect(JSON.stringify(d)).toBe(before);
    const one: Draft = { title: 't', sections: [{ role: 'intro', factIds: [], paragraphs: [P1] }, { role: 'concept', heading: '소제목', factIds: [], paragraphs: [BODY] }] };
    expect(splitIntroOverflow(one)).toBeUndefined();
  });
  it('설치 신호 없이 3문단이면 셋째 문단부터 일반 소제목 절로 나눈다', () => {
    const d: Draft = { title: 't', sections: [{ role: 'intro', factIds: [], paragraphs: [P1, [S('첫 의견 문단입니다.')], [S('세 번째 문단의 내용입니다.')]] }, { role: 'concept', heading: '소제목', factIds: [], paragraphs: [BODY] }] };
    const r = splitIntroOverflow(d);
    expect(r?.movedParagraphs).toBe(1);
    expect(d.sections[0].paragraphs).toHaveLength(2);
    expect(d.sections[1].heading).toBe('더 살펴볼 점');
  });
  it('역할이 기록되지 않은 첫 절은 건드리지 않는다', () => {
    const d = lms8();
    delete d.sections[0].role;
    expect(splitIntroOverflow(d)).toBeUndefined();
    expect(d.sections).toHaveLength(2);
  });
  it('실측 구조(2·2문단): 설치 안내 문장은 도입에 남지 않고 동기 문장만 도입 끝에 남는다', () => {
    const d = lms8();
    splitIntroOverflow(d);
    const introTexts = d.sections[0].paragraphs.flat().map((x) => x.text);
    expect(introTexts).not.toContain(INSTALL);
    expect(introTexts.some((t) => /설치|curl|lms daemon/.test(t))).toBe(false);
    expect(introTexts[introTexts.length - 1]).toBe(MOTIVE);
  });
  it('동기 문장이 분리 구간의 마지막 문단이어도 도입 끝으로 옮긴다', () => {
    const d: Draft = { title: 't', sections: [{ role: 'intro', factIds: ['F1'], paragraphs: [P1.map((x) => ({ ...x })), [S('설치가 완료되면 lms daemon up 명령어로 데몬을 시작합니다.')], [S(MOTIVE)]] }, { role: 'concept', heading: '소제목', factIds: [], paragraphs: [BODY] }] };
    const r = splitIntroOverflow(d);
    expect(r?.movedMotive).toBe(MOTIVE);
    expect(d.sections[0].paragraphs.flat().map((x) => x.text).pop()).toBe(MOTIVE);
    expect(d.sections[1].paragraphs.flat().map((x) => x.text)).toEqual(['설치가 완료되면 lms daemon up 명령어로 데몬을 시작합니다.']);
    // 동기 문장만 있는 셋째 문단: 새 절 없이 도입으로만 옮긴다
    const only: Draft = { title: 't', sections: [{ role: 'intro', factIds: [], paragraphs: [P1.map((x) => ({ ...x })), [S('둘째 문단 의견입니다.')], [S(MOTIVE)]] }, { role: 'concept', heading: '소제목', factIds: [], paragraphs: [BODY] }] };
    splitIntroOverflow(only);
    expect(only.sections).toHaveLength(2);
    expect(only.sections[0].paragraphs.flat().map((x) => x.text).pop()).toBe(MOTIVE);
  });
  it('분리 구간 문단 끝의 동기 문장도 도입 끝으로 옮긴다(옮긴 뒤 깨지는 문장이 없을 때만)', () => {
    const mk = (para: DraftSentence[]): Draft => ({ title: 't', sections: [{ role: 'intro', factIds: [], paragraphs: [P1.map((x) => ({ ...x })), para, [S('설치가 완료되면 lms daemon up 명령어로 데몬을 시작합니다.')]] }, { role: 'concept', heading: '소제목', factIds: [], paragraphs: [BODY] }] });
    // 문단 끝
    const end = mk([S(INSTALL), S(MOTIVE)]);
    const r = splitIntroOverflow(end);
    expect(r?.movedMotive).toBe(MOTIVE);
    expect(end.sections[0].paragraphs.flat().map((x) => x.text).pop()).toBe(MOTIVE);
    expect(end.sections[1].paragraphs.flat().map((x) => x.text)).not.toContain(MOTIVE);
    // 문단 중간: 뒤 문장이 독립 문장이면 이동
    const mid = mk([S(INSTALL), S(MOTIVE), S('Windows에서는 PowerShell을 씁니다.')]);
    expect(splitIntroOverflow(mid)?.movedMotive).toBe(MOTIVE);
    expect(mid.sections[1].paragraphs[0].map((x) => x.text)).toEqual([INSTALL, 'Windows에서는 PowerShell을 씁니다.']);
    // 중간이고 뒤 문장이 지시어로 시작하면 이동하지 않는다
    const dangling = mk([S(INSTALL), S(MOTIVE), S('이 키워드는 설치 흐름에서 다시 나옵니다.')]);
    expect(splitIntroOverflow(dangling)?.movedMotive).toBeUndefined();
    expect(dangling.sections[1].paragraphs[0].map((x) => x.text)).toContain(MOTIVE);
    // 연속 이동은 최대 2문장
    const many = mk([S(INSTALL), S(MOTIVE), S('제가 이 자료에 관심을 둔 계기는 서버 운영입니다.'), S('제가 이 자료를 고른 이유는 하나 더 있습니다.')]);
    const rm = splitIntroOverflow(many);
    expect(rm?.movedMotive?.split("입니다. ").length).toBeLessThanOrEqual(2);
    expect(many.sections[0].paragraphs.flat().length).toBeLessThanOrEqual(P1.length + 2);
  });
  it('2문단 정상 도입: 설치·도구를 평범하게 언급만 하면 분리하지 않는다', () => {
    for (const t of ['설치가 간단해서 눈길이 갔습니다.', '설치한 뒤로는 별다른 설정이 필요 없다고 합니다.', 'docker 이미지로 배포되는 점이 눈에 띕니다.', 'npm 생태계와 잘 맞을 듯합니다.', '설치 안내 문구가 깔끔합니다.', '설치 안내를 보면 됩니다.', '설치를 안내합니다.', '설치 방법은 간단합니다.']) {
      const d: Draft = { title: 't', sections: [{ role: 'intro', factIds: [], paragraphs: [P1.map((x) => ({ ...x })), [S(t)]] }, { role: 'concept', heading: '소제목', factIds: [], paragraphs: [BODY] }] };
      expect(splitIntroOverflow(d), t).toBeUndefined();
      expect(d.sections, t).toHaveLength(2);
    }
  });
  it('2문단 도입: 명령(curl -fsSL·npm install)·설치 절차 서술이 있으면 분리한다', () => {
    for (const t of ['curl -fsSL https://lmstudio.ai/install.sh 로 받습니다.', 'npm install -g foo 로 설치합니다.', '설치를 진행하면 됩니다.', '설치 방법은 터미널에서 스크립트를 실행하는 것입니다.', '설치가 완료되면 바로 쓸 수 있습니다.']) {
      const d: Draft = { title: 't', sections: [{ role: 'intro', factIds: [], paragraphs: [P1.map((x) => ({ ...x })), [S(t)]] }, { role: 'concept', heading: '소제목', factIds: [], paragraphs: [BODY] }] };
      expect(splitIntroOverflow(d)?.movedParagraphs, t).toBe(1);
    }
  });
  it('코드 줄이 있는 둘째 문단부터 나눈다. 소제목이 있는 첫 절은 건드리지 않는다', () => {
    const d: Draft = { title: 't', sections: [{ role: 'intro', factIds: [], paragraphs: [P1, [S('$ curl -fsSL https://lmstudio.ai/install.sh | bash', { code: true })]] }, { role: 'concept', heading: '소제목', factIds: [], paragraphs: [BODY] }] };
    expect(splitIntroOverflow(d)?.movedParagraphs).toBe(1);
    const h: Draft = { title: 't', sections: [{ heading: '이미 소제목', factIds: [], paragraphs: [P1, [S(MOTIVE)], P3] }] };
    expect(splitIntroOverflow(h)).toBeUndefined();
  });
});

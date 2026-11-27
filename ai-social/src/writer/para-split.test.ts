import { describe, it, expect } from 'vitest';
import { attachContinuationParagraphs, isStrongContinuation, polishDraft, startsAsContinuation } from './quality.js';
import { splitLongParagraphs, parseSectionText, type Draft, type DraftSentence } from './write-types.js';

const S = (text: string, code = false): DraftSentence => ({ text, cardIds: [], ...(code ? { code: true } : {}) });
/** 분할 출처 표식이 붙은 문장 */
const Sp = (text: string): DraftSentence => ({ text, cardIds: [], splitStart: true });

// QA 회차 1 오탐 프로브: 목적어·장소·순서 부사로 시작하는 자기 완결 단계 문장
const PROBE_FP = [
  'Docker를 설치하고 컨테이너를 실행합니다.',
  'Ollama를 설치하고 모델을 받아 둡니다.',
  'llmster를 실행하고 대시보드에 접속합니다.',
  '마지막으로 설정을 저장하고 재시작합니다.',
  '이제 앱을 실행하고 서버 탭으로 이동합니다.',
  '일반적으로 모델을 로드하고 요청을 보냅니다.',
  '서버에서 실행하고 결과를 확인합니다.',
  '터미널에서 명령을 실행하고 출력을 확인합니다.',
  '대시보드에서 모델을 선택하고 로드를 누릅니다.',
  'CI 파이프라인에서 컨테이너를 빌드하고 배포합니다.',
  '모델을 다운로드한 후 서버를 시작하면 됩니다.',
  '설치 후 곧바로 실행합니다.',
  '병렬 요청 기능은 연속 배치로 지원됩니다.',
  '외부 벤치마크 자료에 따르면, ROCm이 빠릅니다.',
];
const texts = (paras: DraftSentence[][]) => paras.map((p) => p.map((x) => x.text));

// 실측(2cVsTG13o7s, draft-1795759887193-qkt9uz): 6~7문장 한 문단이 splitLongParagraphs에서 균등 분할되며 이어짐 문장 앞에서 끊겼다
const SETTINGS = [
  '모델 로더 대화상자에 두 가지 새로운 로딩 옵션이 추가되었습니다.',
  'Max Concurrent Predictions는 동시에 처리할 요청 수를 제한하는 파라미터이며, 기본값은 4입니다.',
  '이 제한을 초과하는 요청은 대기열에 들어갑니다.',
  'Unified KV Cache 옵션이 활성화되면 사전 할당된 자원이 각 동시 요청별로 하드 파티셔닝되지 않습니다.',
  '요청마다 다른 크기를 허용하며, 요청 간 자원을 고정된 분할 없이 동적으로 분배합니다.',
  '이 설정들은 메모리 사용량과 처리량에 영향을 주도록 설계된 것으로 보입니다.',
];
const SERVER = [
  'llmster 데몬을 시작하는 명령어는 lms daemon up입니다.',
  'llmster는 GUI 의존 없이 서버 네이티브로 패키징되었습니다.',
  '새로운 /v1/chat 엔드포인트는 stateful 방식으로 작동합니다.',
  '이전 응답 ID를 전달하여 대화를 이어갈 수 있으며, 이는 다단계 워크플로우를 구축하기 쉽게 합니다.',
  '권한 키(Permission keys)는 어떤 클라이언트가 접근할 수 있는지 제어하기 위해 도입되었습니다.',
  '앱의 Settings > Server 탭에서 생성 및 관리할 수 있습니다.',
];

describe('startsAsContinuation', () => {
  it('실측: 주어 없이 앞 문장의 대상을 잇는 문장', () => {
    expect(startsAsContinuation(SETTINGS[4])).toBe(true);
    expect(startsAsContinuation(SERVER[3])).toBe(true);
    expect(startsAsContinuation('이로 인해 요청마다 다른 크기를 허용하며, 동적으로 분배합니다.')).toBe(true);
  });
  it('연결어미 변형(~가며·~면서도·~해도·~므로·~는데·~지만·~고)도 이어짐 후보', () => {
    for (const t of [
      '대화를 이어가며 맥락을 유지합니다.',
      '요청을 받으면서도 순서를 유지합니다.',
      '이전 응답 ID를 전달해도 세션이 유지됩니다.',
      '자원을 공유하므로 메모리가 절약됩니다.',
      '요청을 나누어 처리하는데 순서는 보장됩니다.',
      '대기열 없이 바로 처리되지만 순서는 보장되지 않습니다.',
      '요청을 받고 결과를 돌려줍니다.',
    ]) expect(startsAsContinuation(t), t).toBe(true);
  });
  it("'고'로 끝나는 명사(보고·광고·최고·재고)로 시작하는 문장은 이어짐이 아니다", () => {
    for (const t of ['보고 내용을 정리합니다.', '광고 문구를 수정합니다.', '최고 기록을 세웠습니다.', '재고 현황을 확인합니다.']) {
      expect(startsAsContinuation(t), t).toBe(false);
      expect(isStrongContinuation(t), t).toBe(false);
    }
  });
  it('좁은 판정: 한글 목적어로 시작하는 단계 문장은 아니고, 실측 두 쌍(~마다·이전 …)은 계속 이어짐', () => {
    expect(isStrongContinuation('쿠버네티스를 설치하고 파드를 배포합니다.')).toBe(false);
    expect(isStrongContinuation('모델을 다운로드하고 서버를 시작합니다.')).toBe(false);
    expect(isStrongContinuation('컨테이너 이미지를 받고 서비스를 실행합니다.')).toBe(false); // 목적어 구 + 서술어 2개 이상 나열
    expect(isStrongContinuation(SETTINGS[4])).toBe(true);
    expect(isStrongContinuation(SERVER[3])).toBe(true);
  });
  it('[F#]/[S#] 표식을 뗀 뒤 판정한다(표식으로 시작해도 예외가 유지됨)', () => {
    expect(isStrongContinuation('[F1] Docker를 설치하고 컨테이너를 실행합니다.')).toBe(false);
    expect(isStrongContinuation('[S2] 서버에서 실행하고 결과를 확인합니다.')).toBe(false);
    expect(isStrongContinuation('[F1] 요청마다 다른 크기를 허용하며, 동적으로 분배합니다.')).toBe(true);
  });
  it('정상 문단 시작(주어·주제 있음, 문두 부사구, 자기 완결 문장)은 아니다', () => {
    for (const t of [
      ...SETTINGS.slice(0, 4),
      SETTINGS[5],
      SERVER[0], SERVER[1], SERVER[2], SERVER[4],
      '병렬 요청 기능은 llama.cpp의 연속 배치 구현을 채택하여 지원됩니다.',
      '외부 벤치마크 자료에 따르면, ROCm 백엔드는 Vulkan 대비 최대 100% 빠릅니다.',
      '0.4.0 이전 버전에서는 각 새 요청이 대기열에서 대기했습니다.',
      'Linux 및 Mac 환경에서 llmster를 설치하기 위해서는 스크립트를 실행해야 합니다.',
      '모델을 다운로드한 후 서버를 시작하면 됩니다.',
      '설치 후 곧바로 실행합니다.',
      '$ lms daemon up',
      'https://lmstudio.ai/blog/0.4.0',
    ]) expect(startsAsContinuation(t), t).toBe(false);
  });
});

describe('splitLongParagraphs: 이어짐 문장 앞에서 끊지 않는다 (원인 단계)', () => {
  it('실측 6문장(설정 절): 이어짐 문장이 앞 문장과 같은 문단', () => {
    const out = splitLongParagraphs([SETTINGS.map((t) => S(t))]);
    const paras = texts(out);
    expect(paras.flat()).toEqual(SETTINGS);
    for (const p of paras) expect(startsAsContinuation(p[0]) && paras.indexOf(p) > 0).toBe(false);
    const i = paras.findIndex((p) => p.includes(SETTINGS[4]));
    expect(paras[i].includes(SETTINGS[3])).toBe(true);
  });
  it('실측 6문장(서버 절): /v1/chat 문장과 이전 응답 ID 문장이 같은 문단', () => {
    const out = splitLongParagraphs([SERVER.map((t) => S(t))]);
    const paras = texts(out);
    expect(paras.flat()).toEqual(SERVER);
    const i = paras.findIndex((p) => p.includes(SERVER[3]));
    expect(paras[i].includes(SERVER[2])).toBe(true);
  });
  it('이어짐이 없는 5문장은 기존 균등 분할 그대로(3+2)', () => {
    const base = ['가는 나옵니다.', '나는 이어집니다.', '다는 끝납니다.', '라는 시작합니다.', '마는 끝입니다.'];
    expect(texts(splitLongParagraphs([base.map((t) => S(t))])).map((p) => p.length)).toEqual([3, 2]);
  });
  const lens = (paras: DraftSentence[][]) => paras.map((p) => p.length);
  const make = (n: number, cont: number[]) =>
    Array.from({ length: n }, (_, i) => S(cont.includes(i) ? `요청${i}마다 크기를 허용하며 분배합니다.` : `항목${i}는 설명입니다.`));
  it('문단 길이 상한 4 유지, 1문장 꼬리 없음: 연속 이어짐 10문장(3~8번째)', () => {
    const out = splitLongParagraphs([make(10, [3, 4, 5, 6, 7, 8])]);
    expect(out.flat()).toHaveLength(10);
    for (const l of lens(out)) { expect(l).toBeLessThanOrEqual(4); expect(l).toBeGreaterThanOrEqual(2); }
  });
  it('이어짐이 어디서 끊어도 피할 수 없으면 균등 분할 유지(5문장, 경계 후보 전부 이어짐 -> 3+2)', () => {
    // 모든 경계 후보가 이어짐이면 맞는 경계가 없다 -> 원래 균등 분할
    const out = splitLongParagraphs([make(5, [1, 2, 3, 4])]);
    expect(lens(out)).toEqual([3, 2]);
  });
  it('5문장 이어짐@3: 1문장 꼬리(4+1) 대신 허용 가능한 경계(2+3)를 고른다', () => {
    const out = splitLongParagraphs([make(5, [3])]);
    expect(lens(out)).toEqual([2, 3]);
  });
  it('7문장 이어짐@3: 4+2+1 같은 꼬리 없이 모든 문단 2~4문장, 이어짐 앞 경계 없음', () => {
    const out = splitLongParagraphs([make(7, [3])]);
    for (const l of lens(out)) { expect(l).toBeGreaterThanOrEqual(2); expect(l).toBeLessThanOrEqual(4); }
    expect(out.slice(1).every((p) => !startsAsContinuation(p[0].text))).toBe(true);
  });
  it('분할로 생긴 문단 첫 문장에만 splitStart 표식(첫 문단 제외)', () => {
    const out = splitLongParagraphs([make(6, [])]);
    expect(out[0][0].splitStart).toBeUndefined();
    expect(out.slice(1).every((p) => p[0].splitStart === true)).toBe(true);
    expect(out.flat().filter((x) => x.splitStart)).toHaveLength(out.length - 1);
  });
  it('QA 오탐 세트: 단계 문장 앞은 끊어도 되는 경계 후보를 피할 뿐 문장·순서 보존', () => {
    for (const t of PROBE_FP) {
      const para = [S('가는 설명입니다.'), S('나는 설명입니다.'), S('다는 설명입니다.'), S(t), S('라는 설명입니다.'), S('마는 설명입니다.')];
      const out = splitLongParagraphs([para]);
      expect(texts(out).flat(), t).toEqual(para.map((x) => x.text));
    }
  });
  it('parseSectionText→splitLongParagraphs 실측 본문 경로', () => {
    const raw = SERVER.join(' ');
    const paras = texts(splitLongParagraphs(parseSectionText(raw, new Set())));
    const i = paras.findIndex((p) => p.some((t) => t.startsWith('이전 응답 ID')));
    expect(paras[i].some((t) => t.startsWith('새로운 /v1/chat'))).toBe(true);
  });
});

describe('attachContinuationParagraphs: 이미 끊긴 문단 붙이기 (후처리)', () => {
  it('분할 출처(splitStart) 경계의 실측 두 쌍을 앞 문단으로 붙인다', () => {
    const r = attachContinuationParagraphs([
      [S(SETTINGS[0]), S(SETTINGS[3])],
      [Sp(SETTINGS[4]), S(SETTINGS[5]), S('바 문장입니다.')],
      [S(SERVER[2])],
      [Sp(SERVER[3]), S(SERVER[4]), S('사 문장입니다.')],
    ]);
    expect(texts(r.paragraphs)).toEqual([
      [SETTINGS[0], SETTINGS[3], SETTINGS[4]],
      [SETTINGS[5], '바 문장입니다.'],
      [SERVER[2], SERVER[3]],
      [SERVER[4], '사 문장입니다.'],
    ]);
    expect(r.moved).toBe(2);
  });
  it('분할 출처 경계에서 붙이면 1문장 꼬리가 남는 경우(분할 폴백)는 붙이지 않는다', () => {
    const paras = [[S(SETTINGS[0]), S(SETTINGS[3])], [Sp(SETTINGS[4]), S(SETTINGS[5])]];
    const r = attachContinuationParagraphs(paras);
    expect(texts(r.paragraphs)).toEqual(texts(paras));
    expect(r.moved).toBe(0);
  });
  it('삭제·병합으로 새로 문단 첫머리가 된 문장(eligible)은 강한 이어짐이면 붙이고 꼬리 규칙은 적용하지 않는다', () => {
    const paras = [[S(SETTINGS[0]), S(SETTINGS[3])], [S(SETTINGS[4]), S(SETTINGS[5])]];
    const none = attachContinuationParagraphs(paras);
    expect(none.moved).toBe(0); // 표식·허용 없으면 그대로
    const r = attachContinuationParagraphs(paras, { eligible: (x) => x.text === SETTINGS[4] });
    expect(texts(r.paragraphs)).toEqual([[SETTINGS[0], SETTINGS[3], SETTINGS[4]], [SETTINGS[5]]]);
    // 허용돼도 약한(단계) 문장은 붙이지 않는다
    const step = [[S('앞 문단 문장입니다.')], [S('Docker를 설치하고 컨테이너를 실행합니다.'), S('이미지는 받습니다.')]];
    expect(attachContinuationParagraphs(step, { eligible: () => true }).moved).toBe(0);
  });
  it('분할 출처가 아닌(LLM이 나눠 쓴) 문단은 이어짐처럼 보여도 그대로', () => {
    const paras = [[S(SETTINGS[0]), S(SETTINGS[3])], [S(SETTINGS[4]), S(SETTINGS[5])]];
    const r = attachContinuationParagraphs(paras);
    expect(texts(r.paragraphs)).toEqual(texts(paras));
    expect(r.moved).toBe(0);
  });
  it('QA 오탐 세트 14개: 분할 출처여도 단계·장면 문장은 붙이지 않고, 분할 출처가 아니면 모두 그대로', () => {
    for (const t of PROBE_FP) {
      expect(isStrongContinuation(t), t).toBe(false);
      const base = [[S('앞 문단 문장입니다.')], [S(t), S('이미지는 공개 레지스트리에서 받습니다.')]];
      expect(texts(attachContinuationParagraphs(base).paragraphs), t).toEqual(texts(base));
      const flagged = [[S('앞 문단 문장입니다.')], [Sp(t), S('이미지는 공개 레지스트리에서 받습니다.')]];
      expect(texts(attachContinuationParagraphs(flagged).paragraphs), t).toEqual(texts(flagged));
    }
  });
  it('이미지 줄 경계는 넘지 않는다', () => {
    const paras = [[S('(이미지: 스크린샷)')], [Sp('요청마다 다른 크기를 허용하며 분배합니다.')]];
    const r = attachContinuationParagraphs(paras);
    expect(texts(r.paragraphs)).toEqual(texts(paras));
    expect(r.moved).toBe(0);
  });
  it('붙이면 4문장 상한을 넘는 경우 붙이지 않는다', () => {
    const paras = [[S('가 문장입니다.'), S('나 문장입니다.'), S('다 문장입니다.'), S('라 문장입니다.')], [Sp('요청마다 다른 크기를 허용하며 분배합니다.'), S('마 문장입니다.'), S('바 문장입니다.')]];
    const r = attachContinuationParagraphs(paras);
    expect(texts(r.paragraphs)).toEqual(texts(paras));
    expect(r.moved).toBe(0);
    const three = [paras[0].slice(0, 3), paras[1]];
    expect(attachContinuationParagraphs(three).moved).toBe(1);
  });
  it('정상 문단 시작은 건드리지 않는다', () => {
    const paras = [[S(SERVER[2])], [S(SERVER[4]), S('앱의 Settings 탭에서 관리합니다.')], [S('외부 자료에 따르면, 성능은 다릅니다.')]];
    const r = attachContinuationParagraphs(paras);
    expect(texts(r.paragraphs)).toEqual(texts(paras));
    expect(r.moved).toBe(0);
  });
  it('코드 줄 문단 경계는 넘지 않는다', () => {
    const paras = [[S('$ lms daemon up', true)], [S(SERVER[3])], [S(SERVER[2])], [S('$ lms ls', true)]];
    expect(texts(attachContinuationParagraphs(paras).paragraphs)).toEqual(texts(paras));
  });
  it('섹션 첫 문단은 앞이 없어 그대로, 입력 배열은 불변', () => {
    const paras = [[Sp(SERVER[3])], [S(SERVER[4])]];
    const r = attachContinuationParagraphs(paras);
    expect(texts(r.paragraphs)).toEqual(texts(paras));
    expect(paras[0]).toHaveLength(1);
  });
});

describe('polishDraft: 문단 재구성 뒤에도 이어짐 문장이 붙는다', () => {
  it('섹션을 넘지 않고 섹션 안에서만 붙이며 report에 기록', () => {
    const d: Draft = {
      title: 't',
      sections: [
        { heading: 'A', factIds: [], paragraphs: [[S(SETTINGS[3])], [Sp(SETTINGS[4]), S(SETTINGS[5]), S('바 문장입니다.')]] },
        { heading: 'B', factIds: [], paragraphs: [[Sp(SERVER[3]), S(SERVER[4])]] },
      ],
    };
    expect(texts(polishDraft(d).draft.sections[0].paragraphs)).toHaveLength(2); // 옵션 없으면(검수 전) 문단 구조 불변
    const { draft, report } = polishDraft(d, { attachContinuations: true });
    expect(texts(draft.sections[0].paragraphs)).toEqual([[SETTINGS[3], SETTINGS[4]], [SETTINGS[5], '바 문장입니다.']]);
    // 삭제·병합 유래(attachEligible)도 polishDraft 경로로 붙는다
    const d2: Draft = { title: 't', sections: [{ heading: 'A', factIds: [], paragraphs: [[S(SETTINGS[3])], [S(SETTINGS[4]), S(SETTINGS[5]), S('바 문장입니다.')]] }] };
    expect(texts(polishDraft(d2, { attachContinuations: true }).draft.sections[0].paragraphs)).toHaveLength(2);
    expect(texts(polishDraft(d2, { attachContinuations: true }).draft.sections[0].paragraphs)[0]).toEqual([SETTINGS[3]]); // 표식·허용 없음 -> 그대로
    expect(texts(polishDraft(d2, { attachContinuations: true, attachEligible: () => true }).draft.sections[0].paragraphs)[0]).toEqual([SETTINGS[3], SETTINGS[4]]);
    expect(texts(draft.sections[1].paragraphs)).toEqual([[SERVER[3], SERVER[4]]]);
    expect(report.attachedContinuations).toBe(1);
  });
});

/** ai-social-foreign-unit: 키릴 단위(12Гб) 표준화 · 외국 문자 낱말 검출 · 수치 대조 (2cVsTG13o7s 실측 문장) */
import { describe, it, expect } from 'vitest';
import { cjkMixReasons, FOREIGN_MIX_PREFIX, foreignScriptReasons, isSoftReason, normalizeForeignUnits, normalizeForeignUnitsOutsideCode } from './quality.js';
import { applyDeterministicFixes, machineCheck, type ReviewReport } from './verify.js';
import { validateCards } from './facts.js';
import type { Draft } from './write-types.js';

// 실측: habr 원문 인용과 본문 문장
const QUOTE = 'Для GPT-OSS 20B, скорее всего проблемой является уже недостаток доступной видеопамяти, так как модель сама по себе уже занимает более 12Гб, от чего ее масштабирование ограничено потребительским железом.';
const SENT_BAD = 'GPT-OSS 20B 모델은 자체적으로 12Гб 이상의 비디오 메모리를 차지하여 소비자용 하드웨어에서의 확장이 제한됩니다.';
const SENT_OK = 'GPT-OSS 20B 모델은 자체적으로 12GB 이상의 비디오 메모리를 차지하여 소비자용 하드웨어에서의 확장이 제한됩니다.';

describe('normalizeForeignUnits', () => {
  it('수치 뒤 키릴 단위를 표준 단위로 바꾼다', () => {
    expect(normalizeForeignUnits('12Гб')).toBe('12GB');
    expect(normalizeForeignUnits('16 ГБ')).toBe('16 GB');
    expect(normalizeForeignUnits('512Мб, 64МБ')).toBe('512MB, 64MB');
    expect(normalizeForeignUnits('2 Тб')).toBe('2 TB');
    expect(normalizeForeignUnits('256кб')).toBe('256KB');
    expect(normalizeForeignUnits('3200МГц와 4.5ГГц')).toBe('3200MHz와 4.5GHz');
    expect(normalizeForeignUnits('5 тыс. 건')).toBe('5천 건');
  });
  it('수치 없는 낱말·다른 낱말의 일부는 건드리지 않는다', () => {
    expect(normalizeForeignUnits('Гб без числа')).toBe('Гб без числа');
    expect(normalizeForeignUnits('12Гбит')).toBe('12Гбит');
  });
  it('백틱 코드·URL 안은 바꾸지 않는다', () => {
    expect(normalizeForeignUnitsOutsideCode('`12Гб` 와 12Гб https://x.ru/12Гб')).toBe('`12Гб` 와 12GB https://x.ru/12Гб');
  });
});

describe('수치 대조(machineCheck)', () => {
  it('근거 원문이 12Гб여도 문장의 12GB는 통과한다(회귀: 기계 대조가 GB를 없다고 해 Гб로 되돌리던 문제)', () => {
    expect(machineCheck(SENT_OK, [QUOTE])).toEqual([]);
  });
  it('문장에 12Гб가 남아 있어도 같은 값으로 본다', () => {
    expect(machineCheck(SENT_BAD, [QUOTE])).toEqual([]);
  });
  it('값이 다르면 여전히 잡는다', () => {
    expect(machineCheck(SENT_OK.replace('12GB', '24GB'), [QUOTE]).join()).toContain('24');
  });
  it('원문 표기 256 KB 대조', () => {
    expect(machineCheck('캐시는 256KB입니다.', ['кэш 256 кб'])).toEqual([]);
  });
});

describe('외국 문자 낱말 검출', () => {
  it('단위만 있으면 위반이 아니다(결정적으로 치환되므로)', () => {
    expect(foreignScriptReasons(SENT_BAD)).toEqual([]);
  });
  it('그 밖의 키릴 낱말은 soft 위반으로 잡는다', () => {
    const r = cjkMixReasons('이 모델은 видеопамяти 용량이 커서 소비자용 하드웨어에서 제한됩니다.');
    expect(r).toHaveLength(1);
    expect(r[0]).toContain('видеопамяти');
    expect(isSoftReason(r[0])).toBe(true);
  });
  it('따옴표 인용·백틱·URL·한 글자 기호·한글 적은 문장은 제외', () => {
    expect(foreignScriptReasons('원문 제목은 "Большой бенчмарк" 이고 참고 자료로 붙입니다.')).toEqual([]);
    expect(foreignScriptReasons('`Гб` 단위 설명과 https://habr.com/ru/Большой 링크를 둡니다.')).toEqual([]);
    expect(foreignScriptReasons('지연은 5 μs 수준이며 Ω 단위도 씁니다.')).toEqual([]);
    expect(foreignScriptReasons('Большой бенчмарк')).toEqual([]);
  });
  it('그리스 낱말도 잡는다', () => {
    expect(foreignScriptReasons('이 방식은 ταχύτητα 면에서 유리하다고 합니다.')).toHaveLength(1);
  });
});

describe('회차 2 (QA 낮음 #1~#6)', () => {
  it('#1(회차3 #3로 변경) 숫자+단위는 따옴표 인용 안이어도 치환, 인용 속 단위 외 낱말은 보존', () => {
    expect(normalizeForeignUnitsOutsideCode('인용은 "12Гб"라고 쓰고 본문은 12Гб입니다.')).toBe('인용은 "12GB"라고 쓰고 본문은 12GB입니다.');
    expect(normalizeForeignUnitsOutsideCode('원문 «видеопамяти 12Гб» 표기')).toBe('원문 «видеопамяти 12GB» 표기');
    expect(foreignScriptReasons('원문 «видеопамяти 12Гб» 표기를 그대로 둡니다.')).toEqual([]);
  });
  it('#2 « » 인용은 외국 문자 위반이 아니다', () => {
    expect(foreignScriptReasons('원문에서 «видеопамяти»라고 말합니다.')).toEqual([]);
  });
  it('#3 수치-단위 사이 공백 여러 칸은 치환, 줄바꿈은 넘지 않는다', () => {
    expect(normalizeForeignUnits('12  Гб')).toBe('12  GB');
    expect(normalizeForeignUnits('12\tГб')).toBe('12\tGB');
    expect(normalizeForeignUnits('12\nГб')).toBe('12\nГб');
  });
  it('#4 soft 접두는 상수 하나', () => {
    expect(isSoftReason(`${FOREIGN_MIX_PREFIX} x`)).toBe(true);
    expect(foreignScriptReasons('이 모델은 видеопамяти 용량이 커서 제한됩니다.')[0].startsWith(FOREIGN_MIX_PREFIX)).toBe(true);
  });
  it('#5 아르메니아·조지아 문자도 검출', () => {
    expect(foreignScriptReasons('아르메니아어 հայերեն 낱말도 섞였습니다.')).toHaveLength(1);
    expect(foreignScriptReasons('조지아어 ქართული 낱말도 섞였습니다.')).toHaveLength(1);
  });
  it('#6 따옴표 없는 대문자 시작 고유명사는 위반이 아니고 소문자 일반어는 위반', () => {
    expect(foreignScriptReasons('국내에서는 Яндекс 브라우저도 비슷한 방식을 씁니다.')).toEqual([]);
    expect(foreignScriptReasons('이 모델은 видеопамяти 용량이 커서 제한됩니다.')).toHaveLength(1);
  });
});

describe('회차 3 (QA 낮음 #1~#5)', () => {
  it('#1 문장 첫 토큰·전체 대문자 약어·그리스 대문자는 검출, 문장 중간 Яндекс류는 제외', () => {
    expect(foreignScriptReasons('Видеопамяти 부족이 원인이라고 설명합니다.')).toHaveLength(1);
    expect(foreignScriptReasons('첫 문장입니다. Видеопамяти 부족이 원인입니다.')).toHaveLength(1);
    expect(foreignScriptReasons('메모리는 ОЗУ 용량이 중요하다고 합니다.')).toHaveLength(1);
    expect(foreignScriptReasons('이 방식은 Ταχύτητα 면에서 유리하다고 합니다.')).toHaveLength(1);
    expect(foreignScriptReasons('Яндекс 브라우저도 비슷한 방식을 씁니다.')).toHaveLength(1); // 문장 첫머리
    expect(foreignScriptReasons('국내에서는 Яндекс 브라우저도 비슷한 방식을 씁니다.')).toEqual([]);
  });
  it('#2 тыс 규칙은 тыс.·тысяч·тысяча·тысячи만', () => {
    expect(normalizeForeignUnits('5 тыс. 건')).toBe('5천 건');
    expect(normalizeForeignUnits('5 тысяч 건')).toBe('5천 건');
    expect(normalizeForeignUnits('3 тысячи')).toBe('3천');
    expect(normalizeForeignUnits('5 тысячелетий')).toBe('5 тысячелетий');
  });
  it('#4 키릴 확장·아랍 숫자·그리스 1~2자 기호', () => {
    expect(foreignScriptReasons('온도는 ٤٠ 도입니다 라고 합니다.')).toEqual([]);
    expect(foreignScriptReasons('식은 αβ 로 씁니다 라고 합니다.')).toEqual([]);
    expect(foreignScriptReasons('식은 α 와 β 를 씁니다 라고 합니다.')).toEqual([]);
    expect(foreignScriptReasons('문자 ꙁꙁ 가 섞여 있다고 합니다.')).toHaveLength(1);
  });
});

describe('applyDeterministicFixes — 본문의 12Гб', () => {
  it('문장·소제목은 12GB로 바꾸고 코드 줄은 그대로 둔다', () => {
    const draft: Draft = {
      title: '제목',
      sections: [{
        heading: '메모리 12Гб 기준', role: 'concept', factIds: [],
        paragraphs: [[
          { text: SENT_BAD, cardIds: [] },
          { text: 'echo 12Гб', cardIds: [], code: true } as any,
        ]],
      }],
    } as any;
    const review = { sentences: [{ sentence: SENT_BAD }] } as unknown as ReviewReport;
    applyDeterministicFixes(draft, review);
    expect(draft.sections[0].paragraphs[0][0].text).toBe(SENT_OK);
    expect(draft.sections[0].heading).toBe('메모리 12GB 기준');
    expect(draft.sections[0].paragraphs[0][1].text).toBe('echo 12Гб');
    expect(review.sentences[0].sentence).toBe(SENT_OK);
  });
});

describe('카드 단계', () => {
  it('claim의 키릴 단위는 표준화하고 quote는 원문 그대로 둔다', () => {
    const cards = validateCards([{ claim: '모델이 12Гб 이상을 차지한다.', quote: QUOTE }], QUOTE, { url: 'https://habr.com/en/articles/991282/', sourceTitle: 't', publishedAt: null });
    expect(cards).toHaveLength(1);
    expect(cards[0].claim).toBe('모델이 12GB 이상을 차지한다.');
    expect(cards[0].quote).toContain('12Гб');
  });
});

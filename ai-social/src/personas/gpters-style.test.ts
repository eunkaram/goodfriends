/**
 * gpters.org/b2b/blog 19편 조사(.agents/handoff/gpters-style-research.md)에서 가져온 문체 요소 —
 * 결과부터 도입(result-scope)·결론 문장형 소제목(statement)·결과+반전 제목(result-comma)·
 * 발견 기록형/사례 묶음형 틀(finding-log·case-blocks)·한계→확인 마무리(limits-recheck)·글쓴이 페르소나(writer).
 */
import { describe, it, expect } from 'vitest';
import {
  CLOSING_GUIDE, DEFAULT_BLOG_STYLE, FRAME_GUIDE, HEADING_GUIDE, INTRO_GUIDE, PERSONA_IDS, TITLE_GUIDE,
  loadBlogStyles, renderStyleBlock, renderWriterBlock, validateBlogStyle, type WriterPersona,
} from './blog-styles.js';

const styles = loadBlogStyles();
const WRITER_KEYS: (keyof WriterPersona)[] = ['identity', 'motive', 'lens', 'numbers', 'honesty', 'reader', 'avoid'];

describe('gpters 문체 요소', () => {
  it('새 선택지마다 안내 문구가 있고, 적어도 한 페르소나가 쓴다(전원 같지 않게)', () => {
    expect(INTRO_GUIDE['result-scope']).toContain('결과부터');
    expect(HEADING_GUIDE.statement).toContain('결론 문장형');
    expect(TITLE_GUIDE['result-comma']).toContain('쉼표');
    expect(FRAME_GUIDE['finding-log']).toContain('발견 기록형');
    expect(FRAME_GUIDE['case-blocks']).toContain('사례 묶음형');
    expect(CLOSING_GUIDE['limits-recheck']).toContain('한계');
    const all = PERSONA_IDS.map((id) => styles[id]);
    const uses = (pred: (s: (typeof all)[number]) => boolean) => all.filter(pred).length;
    expect(uses((s) => s.intro === 'result-scope')).toBeGreaterThanOrEqual(1);
    expect(uses((s) => s.headingStyle === 'statement')).toBeGreaterThanOrEqual(1);
    expect(uses((s) => s.titleStyle === 'result-comma')).toBeGreaterThanOrEqual(1);
    expect(uses((s) => s.closing === 'limits-recheck')).toBeGreaterThanOrEqual(1);
    for (const f of ['finding-log', 'case-blocks'] as const) expect(uses((s) => s.frames.includes(f)), f).toBeGreaterThanOrEqual(2);
    // 수렴 방지: gpters 요소를 모두가 쓰지는 않는다
    expect(uses((s) => s.headingStyle === 'statement')).toBeLessThan(PERSONA_IDS.length / 2);
    expect(uses((s) => s.intro === 'result-scope')).toBeLessThan(PERSONA_IDS.length / 2);
  });

  it('10명 모두 글쓴이 페르소나(writer 7항목)가 있고 서로 다르다', () => {
    for (const id of PERSONA_IDS) {
      const w = styles[id].writer;
      expect(w, id).toBeDefined();
      for (const k of WRITER_KEYS) expect(w![k].trim().length, `${id}.${k}`).toBeGreaterThan(5);
    }
    for (const k of WRITER_KEYS) expect(new Set(PERSONA_IDS.map((id) => styles[id].writer![k])).size, k).toBe(PERSONA_IDS.length);
  });

  it('글쓴이 페르소나는 직접 해 봤다는 경험을 주장하지 않고, 숫자는 자료 범위로 묶는다', () => {
    const claim = /(?:써\s*봤|해\s*봤|돌려\s*봤|만들어\s*봤|직접\s*(?:써|해)\s*(?:보니|본\s*결과))/;
    for (const id of PERSONA_IDS) {
      const w = styles[id].writer!;
      for (const k of WRITER_KEYS) expect(claim.test(w[k]), `${id}.${k}: ${w[k]}`).toBe(false);
      expect(/자료|문서|공지|원문|표기|카드|변경 로그|공개|기사/.test(w.numbers), `${id}.numbers`).toBe(true);
    }
  });

  it('합니다체·해요체 페르소나의 글쓴이 문장에 음슴체 끝맺음이 없다', () => {
    const eum = /(?:함|임|됨|씀|음|밝힘)$/;
    for (const id of PERSONA_IDS) {
      if (!['hapsyo', 'haeyo'].includes(styles[id].register)) continue;
      const w = styles[id].writer!;
      for (const k of ['motive', 'numbers', 'honesty', 'reader'] as const) expect(eum.test(w[k].trim()), `${id}.${k}: ${w[k]}`).toBe(false);
    }
  });

  it('문체 블록 앞에 글쓴이 페르소나가 붙고, 틀 안내가 들어간다', () => {
    const st = styles['gf-frontier'];
    const b = renderStyleBlock(st, 'finding-log');
    expect(b.startsWith('[글쓴이 페르소나')).toBe(true);
    expect(b).toContain(st.writer!.identity);
    expect(b).toContain('정확성 규칙이 항상 우선');
    expect(b).toContain('발견 기록형');
    expect(b.indexOf('[글쓴이 페르소나')).toBeLessThan(b.indexOf('[이 글의 문체'));
    expect(renderStyleBlock(DEFAULT_BLOG_STYLE, 'review')).not.toContain('[글쓴이 페르소나');
    expect(renderWriterBlock(st.writer!)).toContain('하지 않는 것:');
  });

  it('writer 필드가 틀리면 검증 실패', () => {
    const base = { ...DEFAULT_BLOG_STYLE };
    const w = styles['gf-qna'].writer!;
    expect(validateBlogStyle({ ...base, writer: w })).toEqual([]);
    expect(validateBlogStyle({ ...base, writer: { ...w, lens: '' } })).toContain('writer(7개 항목, 각 200자 이하)');
    expect(validateBlogStyle({ ...base, writer: { ...w, avoid: 'x'.repeat(201) } })).toContain('writer(7개 항목, 각 200자 이하)');
    expect(validateBlogStyle({ ...base, writer: 'nope' })).toContain('writer(7개 항목, 각 200자 이하)');
  });
});

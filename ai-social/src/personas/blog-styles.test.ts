import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_BLOG_STYLE, EMOJI_MAX, INTRO_GUIDE, TITLE_GUIDE, FRAMES, PERSONA_IDS, getBlogStyle, loadBlogStyles, pickFrame, renderStyleBlock, validateBlogStyle,
  type BlogStyle,
} from './blog-styles.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const agents: { id: string; tone: string; systemPrompt: string }[] = JSON.parse(fs.readFileSync(path.join(dir, 'content', 'goodfriends-agents.json'), 'utf8'));

describe('블로그 문체 프로필 10명 (content/blog-styles.json)', () => {
  const styles = loadBlogStyles();

  it('gf-qna … gf-creative 10명 모두 프로필이 있고 필드 검증을 통과한다', () => {
    expect(PERSONA_IDS).toHaveLength(10);
    for (const id of PERSONA_IDS) {
      expect(styles[id], id).toBeDefined();
      expect(validateBlogStyle(styles[id]), id).toEqual([]);
    }
    expect(Object.keys(styles).sort()).toEqual([...PERSONA_IDS].sort());
  });
  it('프로필 id는 실제 페르소나(goodfriends-agents.json)와 1:1이다', () => {
    expect(agents.map((a) => a.id).sort()).toEqual([...PERSONA_IDS].sort());
  });
  /** systemPrompt의 이모지·ㅋㅋ 지시를 절 단위로 읽어 {이모지, 웃음} 각각 금지(false)/허용(true)을 돌려준다. */
  function formatDirectives(prompt: string): { emoji?: boolean; laughter?: boolean } {
    const out: { emoji?: boolean; laughter?: boolean } = {};
    const lines = prompt.split('\n').filter((l) => /이모지|ㅋㅋ|ㅎㅎ|자모/.test(l));
    for (const frag of lines.join(' ').split(/[.,]|쓰고 /)) {
      const neg = /쓰지 않/.test(frag);
      if (/이모지/.test(frag)) out.emoji = !neg;
      if (/ㅋㅋ|ㅎㅎ|자모/.test(frag)) out.laughter = !neg;
    }
    return out;
  }
  it('말투·이모지·ㅋㅋ가 기존 페르소나 systemPrompt와 어긋나지 않는다(허용하면 프로필도 허용, 금지하면 0)', () => {
    const expectedRegister: Record<string, string> = {
      'gf-qna': 'hapsyo', 'gf-idea': 'haeyo', 'gf-free': 'haeyo', 'gf-frontier': 'hapsyo', 'gf-local': 'hapsyo',
      'gf-agents': 'hapsyo', 'gf-aiservice': 'haeyo', 'gf-coding': 'hapsyo', 'gf-automation': 'haeyo', 'gf-creative': 'haeyo',
    };
    for (const a of agents) {
      const st = styles[a.id];
      expect(st.register, a.id).toBe(expectedRegister[a.id]);
      const d = formatDirectives(a.systemPrompt);
      if (d.emoji === false) expect(st.emoji, `${a.id} 이모지(금지)`).toBe('none');
      if (d.emoji === true) expect(st.emoji, `${a.id} 이모지(허용)`).not.toBe('none');
      if (d.laughter === false) expect(st.laughter, `${a.id} ㅋㅋ(금지)`).toBe('none');
      if (d.laughter === true) expect(st.laughter, `${a.id} ㅋㅋ(허용)`).not.toBe('none');
      expect(a.tone, `${a.id} 음슴체 금지`).not.toMatch(/음슴체/);
      expect(st.register, `${a.id} 음슴체 금지`).not.toBe('eumseum');
      if (a.id === 'gf-local') expect(a.systemPrompt).not.toMatch(/음슴체다/);
      if (/합니다체/.test(a.tone)) expect(st.register).toBe('hapsyo');
      if (/해요체/.test(a.tone)) expect(st.register).toBe('haeyo');
      if (/백틱/.test(a.systemPrompt)) expect(st.inlineCode, `${a.id} 백틱`).toBe(true);
    }
  });
  it('"자주" 쓰는 페르소나(또치 이모지, 곰아저씨 ㅋㅋ)는 더 넉넉한 단계(light/some)', () => {
    expect(styles['gf-aiservice'].emoji).toBe('light');
    expect(styles['gf-free'].laughter).toBe('some');
  });
  it('한 프롬프트 안에 모순 지시가 없다: 페르소나 서식 습관이 있으면 우선순위 문장이 있고, 백틱 규칙은 프로필과 일치한다', async () => {
    const { buildComposeSystemPrompt } = await import('../writer/compose.js');
    for (const a of agents) {
      const st = styles[a.id];
      const sys = buildComposeSystemPrompt({ ...(a as any), name: a.id }, st, { title: 't', angle: 'a', lengthHint: 'medium', frame: st.frames[0], sections: [{ role: 'intro', size: 'short', purpose: 'p', factIds: ['F1'] }] });
      if (/이모지|ㅋㅋ|ㅎㅎ|백틱|번호|글머리표/.test(a.systemPrompt)) expect(sys, a.id).toContain('[서식 우선순위]');
      if (/백틱/.test(a.systemPrompt)) {
        expect(sys, a.id).not.toContain('백틱을 쓰지 마세요');
        expect(sys, a.id).toContain('백틱');
      } else {
        expect(sys, a.id).toContain('백틱을 쓰지 마세요');
      }
      expect((sys.match(/이모지는 글 전체에서|이모지는 쓰지 않습니다/g) ?? []).length, a.id).toBe(1);
    }
  });
  it('전개 틀: 6가지(조사 A~F)가 모두 쓰이고, 같은 틀을 모두가 쓰지 않는다(주 틀 분포)', () => {
    const primary = PERSONA_IDS.map((id) => styles[id].frames[0]);
    expect(new Set(primary).size).toBe(FRAMES.length);
    const used = new Set(PERSONA_IDS.flatMap((id) => styles[id].frames));
    expect([...used].sort()).toEqual([...FRAMES].sort());
    for (const id of PERSONA_IDS) expect(styles[id].frames.length).toBeGreaterThanOrEqual(2);
  });
  it('도입·소제목·마무리 방식이 페르소나마다 한 가지로 배분되어 있다(전원 동일 아님)', () => {
    for (const key of ['intro', 'headingStyle', 'closing'] as const) expect(new Set(PERSONA_IDS.map((id) => styles[id][key])).size).toBeGreaterThanOrEqual(3);
  });
  it('말버릇·의견 표지는 2~3개, 원문 블로그 문장을 그대로 담지 않는다(짧은 표지어)', () => {
    for (const id of PERSONA_IDS) {
      expect(styles[id].tics.length).toBeGreaterThanOrEqual(2);
      expect(styles[id].tics.length).toBeLessThanOrEqual(3);
      for (const t of [...styles[id].tics, ...styles[id].opinionMarkers]) expect(t.length).toBeLessThanOrEqual(40);
    }
  });
});

describe('validateBlogStyle', () => {
  const ok: BlogStyle = { ...DEFAULT_BLOG_STYLE };
  it('기본 문체는 유효하고, 필드가 틀리면 사유를 돌려준다', () => {
    expect(validateBlogStyle(ok)).toEqual([]);
    expect(validateBlogStyle({ ...ok, register: 'x' })).toContain('register');
    expect(validateBlogStyle({ ...ok, register: 'eumseum' })).toContain('register'); // 음슴체는 어떤 페르소나에도 허용하지 않는다
    for (const r of ['hapsyo', 'haeyo', 'da']) expect(validateBlogStyle({ ...ok, register: r })).toEqual([]);
    expect(validateBlogStyle({ ...ok, tics: ['하나'] })).toContain('tics(2~3개)');
    expect(validateBlogStyle({ ...ok, frames: ['review'] })).toContain('frames(서로 다른 2개 이상)');
    expect(validateBlogStyle({ ...ok, frames: ['review', 'review'] })).toContain('frames(서로 다른 2개 이상)');
    expect(validateBlogStyle({ ...ok, emoji: 'lots' })).toContain('emoji');
    expect(validateBlogStyle({ ...ok, closing: 'bye' })).toContain('closing');
    expect(validateBlogStyle(null)).not.toEqual([]);
  });
  it('잘못된 프로필 파일은 로드할 때 오류', () => {
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'blog-styles-')), 'bad.json');
    fs.writeFileSync(tmp, JSON.stringify({ 'gf-x': { register: 'nope' } }));
    expect(() => loadBlogStyles(tmp)).toThrow(/gf-x/);
    fs.rmSync(path.dirname(tmp), { recursive: true });
  });
});

describe('getBlogStyle / pickFrame / renderStyleBlock', () => {
  it('없는 페르소나는 기본 문체, 있으면 프로필', () => {
    expect(getBlogStyle('zzz')).toEqual(DEFAULT_BLOG_STYLE);
    expect(getBlogStyle('gf-local').register).toBe('hapsyo'); // 음슴체 금지(2026-11)
  });
  it('pickFrame은 같은 seed면 같은 틀, 프로필의 틀 안에서만 고르고, avoid를 피한다', () => {
    const st = getBlogStyle('gf-free');
    expect(pickFrame(st, 'https://x.example/a')).toBe(pickFrame(st, 'https://x.example/a'));
    const picks = new Set(Array.from({ length: 30 }, (_, i) => pickFrame(st, `https://x.example/${i}`)));
    expect([...picks].sort()).toEqual([...st.frames].sort()); // 틀이 번갈아 나온다(같은 틀 반복 방지)
    expect(pickFrame(st, 'seed', st.frames[0])).toBe(st.frames[1]);
  });
  it('프롬프트 블록에 말투·말버릇·이모지 허용·의견 표지·도입·소제목·제목·전개 틀·마무리가 들어간다', () => {
    const st = getBlogStyle('gf-aiservice');
    const b = renderStyleBlock(st, 'practice');
    for (const w of ['해요체', st.tics[0], `${EMOJI_MAX.light}개 이하`, '[서식 우선순위]', st.opinionMarkers[0], '도입:', '소제목:', '제목:', '입문 실습기형', '마무리:', '덧붙임:']) expect(b).toContain(w);
    expect(renderStyleBlock(getBlogStyle('gf-qna'), 'steps')).toContain('이모지는 쓰지 않습니다');
  });
  it('종결 어미 금지 목록이 말투별로 프롬프트에 들어간다(다른 말투로 새지 않게)', () => {
    expect(renderStyleBlock(getBlogStyle('gf-free'), 'practice')).toContain('"~합니다/~입니다/~됩니다/~습니다"');
    expect(renderStyleBlock(getBlogStyle('gf-local'), 'steps')).toContain('"~함/~임"으로 끝내지 마세요');
    expect(renderStyleBlock(getBlogStyle('gf-local'), 'steps')).toContain('[말투 우선순위]'); // 페르소나 지침(DB 사본)에 음슴체가 남아 있어도 종결 말투가 우선
    expect(renderStyleBlock(getBlogStyle('gf-agents'), 'review')).toContain('"~해요/~이에요/~거든요/~더라고요/~네요"');
  });
  it('gf-local 제목은 메모형(log)이 아니고, 도입·제목 안내에 읽기·따라가기 행위 예시가 없다', () => {
    expect(getBlogStyle('gf-local').titleStyle).not.toBe('log');
    for (const g of [INTRO_GUIDE['self-define'], TITLE_GUIDE.log]) {
      expect(g).not.toMatch(/읽고 정리한 메모|따라가 본 (?:기록|메모)/);
    }
    expect(INTRO_GUIDE['self-define']).not.toContain('읽고 정리한');
    expect(INTRO_GUIDE['self-define']).not.toContain('따라가 본');
  });
});

import { describe, it, expect } from 'vitest';
import { buildManualSelection, validateManualTopic, MAX_SEED_URLS } from './manual.js';
import type { Candidate } from './types.js';

describe('validateManualTopic', () => {
  it('topic·urls를 정리한다(공백 정규화, URL 해시 제거, 중복 제거)', () => {
    expect(validateManualTopic({ topic: '  에이전트   구조 정리 ', urls: ['https://github.com/acme/tool#readme', 'https://github.com/acme/tool'] })).toEqual({
      topic: '에이전트 구조 정리', urls: ['https://github.com/acme/tool'],
    });
  });
  it('오류: topic 없음·긴 topic·urls 없음·http 아님·잘못된 URL·너무 많음', () => {
    expect(validateManualTopic({ topic: '', urls: ['https://a.example'] })).toHaveProperty('error');
    expect(validateManualTopic({ topic: 'x'.repeat(301), urls: ['https://a.example'] })).toHaveProperty('error');
    expect(validateManualTopic({ topic: 't', urls: [] })).toHaveProperty('error');
    expect(validateManualTopic({ topic: 't' })).toHaveProperty('error');
    expect(validateManualTopic({ topic: 't', urls: ['ftp://a.example/x'] })).toHaveProperty('error');
    expect(validateManualTopic({ topic: 't', urls: ['nope'] })).toHaveProperty('error');
    expect(validateManualTopic({ topic: 't', urls: [1] })).toHaveProperty('error');
    expect(validateManualTopic({ topic: 't', urls: Array.from({ length: MAX_SEED_URLS + 1 }, (_, i) => `https://a.example/${i}`) })).toHaveProperty('error');
  });
});

describe('validateManualTopic allowRepeat', () => {
  const base = { topic: 't', urls: ['https://a.example/x'] };
  it('true만 결과에 남고 false·미지정은 생략(기본 false)', () => {
    expect(validateManualTopic({ ...base, allowRepeat: true })).toMatchObject({ allowRepeat: true });
    expect(validateManualTopic({ ...base, allowRepeat: false })).not.toHaveProperty('allowRepeat');
    expect(validateManualTopic(base)).not.toHaveProperty('allowRepeat');
  });
  it('boolean이 아니면 오류', () => {
    for (const v of ['true', 1, null, {}]) expect(validateManualTopic({ ...base, allowRepeat: v })).toHaveProperty('error');
  });
});

describe('buildManualSelection', () => {
  const cand = (title: string, url: string): Candidate => ({ title, url, sourceId: 'rss:x', publishedAt: null });
  it('첫 seed가 topic(제목=주제 설명), 나머지 seed가 related, registry는 관련도 순 보충 후보(seed URL 제외)', async () => {
    const collect = async () => [cand('Weather report', 'https://n.example/1'), cand('Tool agents guide', 'https://n.example/2'), cand('x', 'https://github.com/acme/tool')];
    const sel = await buildManualSelection('agents', { topic: 'Tool 에이전트 구조', urls: ['https://github.com/acme/tool', 'https://b.example/doc'] }, collect);
    expect(sel.topic).toMatchObject({ title: 'Tool 에이전트 구조', url: 'https://github.com/acme/tool', sourceId: 'manual:seed' });
    expect(sel.related.map((c) => c.url)).toEqual(['https://b.example/doc']);
    expect(sel.rest.map((c) => c.url)).toEqual(['https://n.example/2', 'https://n.example/1']);
    expect(sel.category).toBe('agents');
  });
  it('registry 수집이 실패해도 seed만으로 진행한다', async () => {
    const logs: string[] = [];
    const sel = await buildManualSelection('agents', { topic: 't', urls: ['https://a.example/x'] }, async () => { throw new Error('boom'); }, (m) => logs.push(m));
    expect(sel.rest).toEqual([]);
    expect(logs.join()).toContain('boom');
  });
});

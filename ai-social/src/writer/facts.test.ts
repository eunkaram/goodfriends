import { describe, it, expect, vi } from 'vitest';
import { buildResearchBundle, chunkText, extractFactsFromArticle, mentionsSubject, normalizeWs, parseFactResponse, subjectTerms, validateCards, type FactLlm } from './facts.js';
import type { ArticleContent, Candidate } from './types.js';
import type { TopicSelection } from './topic.js';
import { config } from '../config.js';

const TEXT = 'Ollama 0.5 adds an MLX backend for Apple silicon.\nIt reduces   memory usage\nby about a third on M-series chips. Release notes list 12 fixes.';
const article = (url = 'https://a.test/1', text = TEXT): ArticleContent => ({
  url,
  title: `Title ${url}`,
  text,
  publishedAt: '2026-11-18T00:00:00.000Z',
  siteName: 'Site',
  images: ['https://a.test/i.png'],
  ogImage: null,
});
const cand = (n: number, sourceId = `s:${n}`): Candidate => ({ title: `Cand ${n}`, url: `https://a.test/${n}`, sourceId, publishedAt: null });
const reply = (facts: { claim: string; quote: string }[]) => JSON.stringify({ facts });
const GOOD = { claim: 'MLX 백엔드가 추가됨', quote: 'Ollama 0.5 adds an MLX backend for Apple silicon.' };

describe('helpers', () => {
  it('normalizeWs collapses whitespace', () => {
    expect(normalizeWs('  a \n\t b  ')).toBe('a b');
  });
  it('parseFactResponse handles fences, array root, garbage', () => {
    expect(parseFactResponse('```json\n{"facts":[{"claim":"c","quote":"q"}]}\n```')).toEqual([{ claim: 'c', quote: 'q' }]);
    expect(parseFactResponse('[{"claim":"c","quote":"q"},{"claim":"","quote":"q"}]')).toEqual([{ claim: 'c', quote: 'q' }]);
    expect(parseFactResponse('Sure! here: {"facts":[{"claim":"c","quote":"q"}]} done')).toEqual([{ claim: 'c', quote: 'q' }]);
    expect(parseFactResponse('not json at all')).toBeNull();
    expect(parseFactResponse('{"other":1}')).toBeNull();
  });
  it('chunkText: 0 이하·NaN 크기여도 무한 루프 없이 끝난다', () => {
    for (const size of [0, -5, Number.NaN]) {
      const chunks = chunkText('x'.repeat(30), size);
      expect(chunks.join('')).toBe('x'.repeat(30));
      expect(chunks.length).toBeGreaterThan(0);
    }
  });
  it('chunkText splits on paragraphs and hard-splits overlong ones', () => {
    const chunks = chunkText('aaaa\nbbbb\ncccc', 10);
    expect(chunks).toEqual(['aaaa\nbbbb', 'cccc']);
    expect(chunkText('x'.repeat(25), 10)).toHaveLength(3);
  });
});

describe('validateCards', () => {
  const meta = { url: 'https://a.test/1', sourceTitle: 'T', publishedAt: null };
  it('keeps quotes found after whitespace normalization, discards fabricated/short/duplicate ones', () => {
    const cards = validateCards(
      [
        GOOD,
        { claim: 'c2', quote: 'It reduces memory usage by about a third on M-series chips.' }, // original has newline/extra spaces
        { claim: 'c3', quote: 'Ollama 0.5 doubles throughput on every GPU.' }, // fabricated
        { claim: 'c4', quote: 'Release' }, // too short
        { claim: 'c5', quote: 'Ollama 0.5 adds an MLX backend   for Apple silicon.' }, // duplicate of GOOD after normalization
      ],
      TEXT,
      meta
    );
    expect(cards.map((c) => c.claim)).toEqual(['MLX 백엔드가 추가됨', 'c2']);
    expect(cards[0]).toMatchObject({ url: meta.url, sourceTitle: 'T', publishedAt: null });
  });
});

describe('extractFactsFromArticle', () => {
  it('passes jsonMode + longTimeoutMs to the LLM and returns validated cards', async () => {
    const chat = vi.fn().mockResolvedValue(reply([GOOD, { claim: 'x', quote: 'invented sentence that is absent' }]));
    const cards = await extractFactsFromArticle(article(), { llm: { chat } });
    expect(cards).toHaveLength(1);
    const [, jsonMode, options] = chat.mock.calls[0];
    expect(jsonMode).toBe(true);
    expect(options.timeoutMs).toBe(config.llm.longTimeoutMs);
  });
  it('respects an explicit timeout override', async () => {
    const chat = vi.fn().mockResolvedValue(reply([]));
    await extractFactsFromArticle(article(), { llm: { chat }, timeoutMs: 1234 });
    expect(chat.mock.calls[0][2].timeoutMs).toBe(1234);
  });
  it('splits long text into chunks (one call each, capped) and validates against the whole text', async () => {
    const long = Array.from({ length: 10 }, (_, i) => `Paragraph ${i} ` + 'w'.repeat(80)).join('\n');
    const chat = vi.fn().mockResolvedValue(reply([]));
    await extractFactsFromArticle(article('https://a.test/l', long), { llm: { chat } }, { chunkChars: 200, maxChunks: 3 });
    expect(chat).toHaveBeenCalledTimes(3);
  });
  it('survives unparsable replies and LLM errors (no throw, no cards)', async () => {
    const logs: string[] = [];
    const chat = vi.fn().mockResolvedValueOnce('garbage').mockRejectedValueOnce(new Error('timeout'));
    const long = 'p1 ' + 'a'.repeat(100) + '\n' + 'p2 ' + 'b'.repeat(100);
    const cards = await extractFactsFromArticle(article('https://a.test/e', long), { llm: { chat }, log: (m) => logs.push(m) }, { chunkChars: 110 });
    expect(cards).toEqual([]);
    expect(logs.some((l) => l.includes('파싱 실패'))).toBe(true);
    expect(logs.some((l) => l.includes('호출 실패'))).toBe(true);
  });
});

describe('buildResearchBundle', () => {
  const selection = (topic: Candidate, related: Candidate[], rest: Candidate[] = []): TopicSelection => ({ category: 'local', topic, related, rest });
  const okLlm = (): FactLlm => ({ chat: vi.fn().mockResolvedValue(reply([GOOD])) });
  const fetchOk = async (url: string) => article(url);

  it('builds a bundle from topic + related (3+ sources) with cards tagged by source', async () => {
    const r = await buildResearchBundle(selection(cand(1), [cand(2), cand(3)]), { llm: okLlm(), fetchArticle: fetchOk });
    expect(r.bundle?.category).toBe('local');
    expect(r.bundle?.topic.url).toBe('https://a.test/1');
    expect(r.bundle?.sources.map((s) => s.url)).toEqual(['https://a.test/1', 'https://a.test/2', 'https://a.test/3']);
    expect(r.bundle?.sources[0].images).toEqual(['https://a.test/i.png']);
    expect(r.bundle?.facts.map((f) => f.url)).toEqual(['https://a.test/1', 'https://a.test/2', 'https://a.test/3']);
  });

  it('supplements from rest (other source ids first) when fewer than 3 are usable', async () => {
    const rest = [cand(4, 's:1'), cand(5, 's:new')];
    const fetched: string[] = [];
    const r = await buildResearchBundle(selection(cand(1), [], rest), {
      llm: okLlm(),
      fetchArticle: async (u) => {
        fetched.push(u);
        // 보충 후보는 주제 대상 이름("Cand")을 말하는 관련 출처로 둔다(관련성 검사 통과용 픽스처)
        return article(u, `Cand notes. ${TEXT}`);
      },
    });
    expect(r.bundle?.sources).toHaveLength(3);
    expect(fetched).toEqual(['https://a.test/1', 'https://a.test/5', 'https://a.test/4']); // s:new before the repeat of s:1
  });

  it('abandons the topic when fewer than 3 sources are usable', async () => {
    const r = await buildResearchBundle(selection(cand(1), [cand(2)], [cand(3)]), {
      llm: okLlm(),
      fetchArticle: async (u) => (u.endsWith('/3') ? null : article(u)),
    });
    expect(r.bundle).toBeNull();
    expect(r.reason).toContain('2건 < 3건');
  });

  it('does not count sources whose cards were all discarded by quote validation', async () => {
    const llm: FactLlm = { chat: vi.fn().mockResolvedValue(reply([{ claim: 'x', quote: 'this sentence is not in the article at all' }])) };
    const r = await buildResearchBundle(selection(cand(1), [cand(2), cand(3)]), { llm, fetchArticle: fetchOk });
    expect(r.bundle).toBeNull();
  });

  it('abandons when the topic source itself yields nothing even if others work', async () => {
    const r = await buildResearchBundle(selection(cand(1), [cand(2), cand(3)], [cand(4)]), {
      llm: okLlm(),
      fetchArticle: async (u) => (u.endsWith('/1') ? null : article(u)),
    });
    expect(r.bundle).toBeNull();
    expect(r.reason).toContain('주제');
  });

  it('caps at 8 sources and survives LLM failure on one source', async () => {
    const related = Array.from({ length: 9 }, (_, i) => cand(i + 2));
    const chat = vi.fn().mockRejectedValueOnce(new Error('x')); // 주제 원문의 청크 1개 → LLM 호출 1번이 실패
    chat.mockResolvedValue(reply([GOOD]));
    const r = await buildResearchBundle(selection(cand(1), related), { llm: { chat }, fetchArticle: fetchOk });
    // topic's single chunk call fails -> topic unusable -> abandoned
    expect(r.bundle).toBeNull();
    const r2 = await buildResearchBundle(selection(cand(1), related), { llm: okLlm(), fetchArticle: fetchOk });
    expect(r2.bundle?.sources).toHaveLength(8);
  });

  it('falls back to the candidate publishedAt for cards when the article has no date', async () => {
    const dated = { ...cand(1), publishedAt: '2026-11-15T00:00:00.000Z' };
    const r = await buildResearchBundle(selection(dated, [cand(2), cand(3)]), {
      llm: okLlm(),
      fetchArticle: async (u) => ({ ...article(u), publishedAt: null }),
    });
    expect(r.bundle?.facts[0].publishedAt).toBe('2026-11-15T00:00:00.000Z');
    expect(r.bundle?.sources[0].publishedAt).toBe('2026-11-15T00:00:00.000Z');
  });

  it('passes candidate hints (summary) to fetchArticle', async () => {
    const fa = vi.fn(async (u: string, _hint?: unknown) => article(u));
    await buildResearchBundle(selection({ ...cand(1), summary: 'S' }, [cand(2), cand(3)]), { llm: okLlm(), fetchArticle: fa });
    expect(fa.mock.calls[0][1]).toMatchObject({ title: 'Cand 1', summary: 'S' });
  });
});

describe('사실 카드 추출량 (ai-social-blog-quality)', () => {
  // 서로 다른 문장 N개를 가진 긴 원문(청크 8개 이상)
  const sentence = (i: number) => `Sentence number ${i} explains design detail ${i} of the system in depth.`;
  const longText = Array.from({ length: 240 }, (_, i) => sentence(i)).join('\n');
  const echoLlm = (log: string[] = []): FactLlm => ({
    chat: vi.fn(async (messages: any[]) => {
      log.push(messages[0].content);
      const chunk: string = messages[1].content;
      const lines = [...chunk.matchAll(/Sentence number (\d+) explains/g)].slice(0, 20).map((m) => ({ claim: `문장 ${m[1]}`, quote: sentence(Number(m[1])) }));
      return JSON.stringify({ facts: lines });
    }),
  });

  it('기본값: 청크 8개까지 처리하고 원문당 카드 16장까지 보관(예전 4청크·6장)', async () => {
    const llm = echoLlm();
    const cards = await extractFactsFromArticle(article('https://a.test/long', longText), { llm }, { chunkChars: 1000 });
    expect((llm.chat as any).mock.calls).toHaveLength(8);
    expect(cards).toHaveLength(16);
  });
  it('옵션으로 줄일 수 있고, 프롬프트는 청크당 8개 요청 + 설명 재료(정의·절차·제약) 유도', async () => {
    const prompts: string[] = [];
    const llm = echoLlm(prompts);
    const cards = await extractFactsFromArticle(article('https://a.test/long', longText), { llm }, { chunkChars: 1000, maxChunks: 2, maxFactsPerSource: 40, maxFactsPerChunk: 5 });
    expect((llm.chat as any).mock.calls).toHaveLength(2);
    expect(prompts[0]).toContain('최대 5개');
    expect(prompts[0]).toContain('설치·사용 절차');
    expect(cards.length).toBeLessThanOrEqual(40);
  });
  it('topicOptional: 첫 후보(주제) 원문이 실패해도 다른 원문으로 번들을 만든다(수동 주제 지정)', async () => {
    const selection: TopicSelection = { category: 'agents', topic: cand(1), related: [cand(2)], rest: [] };
    const fetchArticleFn = async (u: string) => (u.endsWith('/1') ? null : article(u));
    const llm: FactLlm = { chat: vi.fn().mockResolvedValue(reply([GOOD])) };
    const strict = await buildResearchBundle(selection, { llm, fetchArticle: fetchArticleFn }, { minSources: 1 });
    expect(strict.bundle).toBeNull();
    const loose = await buildResearchBundle(selection, { llm, fetchArticle: fetchArticleFn }, { minSources: 1, topicOptional: true });
    expect(loose.bundle?.sources.map((s) => s.url)).toEqual(['https://a.test/2']);
  });
});

describe('주제 관련성 검사 (ai-social-topic-title-echo)', () => {
  const REASON_README = 'Reason Network is an open source messaging layer. Messages land straight in the open session.';
  const PI_DASH = 'Pi Dash coordinated 26 Muse Code agents across 5 developer machines to rewrite the backend in Rust.';
  const fact = (quote: string) => reply([{ claim: '사실', quote }]);

  it('subjectTerms: 수동 주제 설명의 영문 이름과 GitHub owner/repo 별칭을 뽑고 일반어는 뺀다', () => {
    const terms = subjectTerms({ title: 'Reason Network README 구조와 한계', url: 'https://github.com/reason-machines/reason-network' });
    const flat = terms.map((t) => t.join(' ').toLowerCase());
    expect(flat).toContain('reason network');
    expect(flat).toContain('reason machines');
    expect(flat.some((t) => t.includes('readme'))).toBe(false);
    expect(subjectTerms({ title: '에이전트 통신 도구 조사' })).toEqual([]);
  });
  it('mentionsSubject: 하이픈·공백 표기 차이는 허용하고 다른 대상 글은 거절, 이름 없으면 판정 안 함', () => {
    const terms = [['Reason', 'Network']];
    expect(mentionsSubject('install reason-network now', terms)).toBe(true);
    expect(mentionsSubject('The Reason  Network daemon', terms)).toBe(true);
    expect(mentionsSubject(PI_DASH, terms)).toBe(false);
    expect(mentionsSubject(PI_DASH, [])).toBe(true);
  });
  it('subjectTerms: 출처 제목 전체·버전 숫자를 필수 이름으로 쓰지 않는다(QA 예시)', () => {
    const t1 = subjectTerms({ title: 'Reason Machines Opens a Secret Backchannel So Coding Agents Talk Directly' });
    expect(t1).toEqual([['Reason', 'Machines', 'Opens']]);
    expect(mentionsSubject('The backchannel from Reason Machines keeps agent sessions in sync.', t1)).toBe(true);
    const t2 = subjectTerms({ title: 'Ollama 0.12 릴리스' });
    expect(t2).toEqual([['Ollama', '0.12']]);
    expect(mentionsSubject('Ollama runs locally on macOS.', t2)).toBe(true);
    const t3 = subjectTerms({ title: 'OpenAI releases GPT-5.1 with better reasoning' });
    expect(t3).toEqual([['OpenAI'], ['GPT', '5.1']]);
    expect(mentionsSubject('GPT-5.1 is now available in the API.', t3)).toBe(true);
    expect(subjectTerms({ title: 'Reason Network (구조와 한계)' })).toEqual([['Reason', 'Network']]);
  });
  it('주제 이름 추출·언급 판정: 일반어 뒤 이름, 3낱말 이름, 버전, 수동 topic', () => {
    const ol = subjectTerms({ title: '로컬 LLM Ollama로 시작하기' });
    expect(ol).toEqual([['Ollama']]);
    expect(mentionsSubject('Ollama runs locally.', ol)).toBe(true);
    const cc = subjectTerms({ title: 'Claude Code CLI 설치' });
    expect(cc).toEqual([['Claude', 'Code', 'CLI']]);
    expect(mentionsSubject('Anthropic released Claude Code updates', cc)).toBe(true);
    expect(mentionsSubject('Anthropic released Claude updates', cc)).toBe(false);
    const g = subjectTerms({ title: 'GPT-5.1 릴리스' });
    expect(mentionsSubject('GPT-4o pricing drops to 1 dollar.', g)).toBe(false);
    expect(mentionsSubject('GPT-5.1 is now available', g)).toBe(true);
    expect(mentionsSubject('GPT is popular', g)).toBe(true); // 버전 없는 이름 단독 언급
    const man = subjectTerms({ title: 'Ollama v0.12.3 로컬 LLM 설정 가이드 (초보용)' }, { manual: true });
    expect(man).toEqual([['Ollama', 'v0.12.3']]);
    expect(mentionsSubject('Ollama 0.12.3 notes', man)).toBe(true);
    expect(mentionsSubject('Ollama 0.9 notes', man)).toBe(false);
  });
  it('mentionsSubject: 일반어 이름은 두 낱말이 인접한 구일 때만 언급(흩어진 낱말은 아님)', () => {
    const terms = [['Reason', 'Network']];
    expect(mentionsSubject('For this reason, the network layer matters.', terms)).toBe(false);
    expect(mentionsSubject('For this reason. Network effects matter.', terms)).toBe(false);
    expect(mentionsSubject('Reason-Network and REASON NETWORK both work', terms)).toBe(true);
  });
  it('자동 모드 related가 대상 이름을 말하지 않아도 제외하지 않고 배경 출처로 표시한다(제목 유사도 선별이라 오탐 위험)', async () => {
    const topic: Candidate = { title: 'Reason Machines Opens a Secret Backchannel', url: 'https://a.test/1', sourceId: 'rss:a', publishedAt: null };
    const rel: Candidate = { title: 'Backchannel for agents', url: 'https://b.test/2', sourceId: 'rss:b', publishedAt: null };
    const rel2: Candidate = { title: 'Reason Machines news', url: 'https://c.test/3', sourceId: 'rss:c', publishedAt: null };
    const llm: FactLlm = { chat: vi.fn().mockResolvedValue(fact(REASON_README.split('. ')[0] + '.')) };
    const texts: Record<string, string> = { 'https://a.test/1': REASON_README, 'https://b.test/2': REASON_README, 'https://c.test/3': `Reason Machines ${REASON_README}` };
    const res = await buildResearchBundle({ category: 'agents', topic, related: [rel, rel2], rest: [] }, { llm, fetchArticle: async (u) => ({ ...article(u, texts[u]), title: 'x' }) }, { minSources: 3 });
    expect(res.bundle?.sources.map((x) => [x.url, !!x.background])).toEqual([['https://a.test/1', false], ['https://b.test/2', true], ['https://c.test/3', false]]);
    expect(res.bundle?.offTopic).toEqual([{ url: 'https://b.test/2', title: 'x', kept: true }]);
  });
  it('보충 출처가 주제 대상을 다루지 않으면(Pi Dash) 사실 카드·원문에서 제외되고 LLM 추출도 하지 않는다', async () => {
    const topic: Candidate = { title: 'Reason Network 구조와 한계', url: 'https://github.com/reason-machines/reason-network', sourceId: 'manual:seed', publishedAt: null };
    const related: Candidate = { title: 'Reason Machines backchannel', url: 'https://alpha.test/reason', sourceId: 'manual:seed', publishedAt: null };
    const rest = [{ title: 'Pi Dash experiment', url: 'https://airepublic.test/pi-dash', sourceId: 'rss:x', publishedAt: null }];
    const failing: Candidate = { title: 'magica', url: 'https://magica.test/x', sourceId: 'manual:seed', publishedAt: null }; // 요청 URL 하나가 실패 → 보충 후보를 끌어온다
    const selection: TopicSelection = { category: 'agents', topic, related: [related, failing], rest };
    const texts: Record<string, string> = { [topic.url]: REASON_README, [related.url]: `${REASON_README} More.`, [rest[0].url]: PI_DASH };
    const llm: FactLlm = { chat: vi.fn().mockImplementation(async (m: any) => fact(m[1].content.includes('Pi Dash') ? PI_DASH : REASON_README.split('. ')[0] + '.')) };
    const res = await buildResearchBundle(selection, { llm, fetchArticle: async (u) => (u === failing.url ? null : { ...article(u, texts[u]), title: u === rest[0].url ? 'Pi Dash experiment' : 'Reason Network' }) }, { minSources: 2, topicOptional: true });
    expect(res.bundle?.sources.map((s) => s.url)).toEqual([topic.url, related.url]);
    expect(res.bundle?.facts.some((f) => f.quote.includes('Pi Dash'))).toBe(false);
    expect(res.bundle?.offTopic?.map((x) => x.url)).toEqual([rest[0].url]);
    expect((llm.chat as any).mock.calls.every((c: any) => !c[0][1].content.includes('Pi Dash experiment'))).toBe(true);
  });
  it('manual 모드: 소문자 topic 이름이 그대로 이름이 된다(GitHub 별칭 없이 뉴스 seed만 있어도 Pi Dash 제외)', async () => {
    const T = 'reason network (an open-source peer-to-peer network and message bus from Reason Machines)';
    expect(subjectTerms({ title: T }, { manual: true }).map((t) => t.join(' '))).toContain('reason network');
    expect(subjectTerms({ title: T, url: 'https://alphasignal.ai/news/x' }, { manual: true }).map((t) => t.join(' '))).toContain('reason network');
    expect(mentionsSubject('REASON-NETWORK is a bus.', subjectTerms({ title: T }, { manual: true }))).toBe(true);
    const topic: Candidate = { title: T, url: 'https://alphasignal.ai/news/reason', sourceId: 'manual:seed', publishedAt: null };
    const failing: Candidate = { title: T, url: 'https://magica.test/x', sourceId: 'manual:seed', publishedAt: null };
    const rest = [{ title: 'Pi Dash experiment', url: 'https://airepublic.test/pi-dash', sourceId: 'rss:x', publishedAt: null }];
    const selection: TopicSelection = { category: 'agents', topic, related: [failing], rest };
    const texts: Record<string, string> = { [topic.url]: REASON_README, [rest[0].url]: PI_DASH };
    const llm: FactLlm = { chat: vi.fn().mockImplementation(async (m: any) => fact(m[1].content.includes('Pi Dash') ? PI_DASH : REASON_README.split('. ')[0] + '.')) };
    const logs: string[] = [];
    const res = await buildResearchBundle(selection, { llm, log: (m) => logs.push(m), fetchArticle: async (u) => (u === failing.url ? null : { ...article(u, texts[u]), title: u === rest[0].url ? 'Pi Dash experiment' : 'Reason Network' }) }, { minSources: 1 });
    expect(res.bundle?.sources.map((s) => s.url)).toEqual([topic.url]);
    expect(res.bundle?.offTopic?.map((x) => x.url)).toEqual([rest[0].url]);
    expect(res.bundle?.subjectFilter).toBeUndefined();
    expect(logs.some((l) => l.includes('subject-filter-off'))).toBe(false);
  });

  it('manual 이름이 소문자 한 낱말 일반어("network")뿐이면 필터를 끄고 subject-filter-off로 표시한다', async () => {
    expect(subjectTerms({ title: 'network' }, { manual: true })).toEqual([]);
    expect(subjectTerms({ title: 'Network' }, { manual: true })).toEqual([['Network']]);
    expect(subjectTerms({ title: 'ollama' }, { manual: true })).toEqual([['ollama']]);
    const topic: Candidate = { title: 'network (something)', url: 'https://a.test/1', sourceId: 'manual:seed', publishedAt: null };
    const logs: string[] = [];
    const res = await buildResearchBundle({ category: 'agents', topic, related: [], rest: [] }, { llm: { chat: vi.fn().mockResolvedValue(reply([GOOD])) }, log: (m) => logs.push(m), fetchArticle: async (u) => article(u) }, { minSources: 1 });
    expect(res.bundle?.subjectFilter).toBe('subject-filter-off');
    expect(logs.some((l) => l.includes('subject-filter-off'))).toBe(true);
  });

  it('lenient 별칭: repo 이름이 흔한 일반어 1낱말(network·app·tool)이면 별칭으로 쓰지 않는다', () => {
    for (const repo of ['network', 'app', 'tool', 'Network']) expect(subjectTerms({ title: '한글 주제', url: `https://github.com/x/${repo}` })).toEqual([]);
    expect(subjectTerms({ title: '한글 주제', url: 'https://github.com/x/reason-network' }).map((t) => t.join(' '))).toContain('reason network');
    expect(subjectTerms({ title: '한글 주제', url: 'https://github.com/x/ollama' })).toEqual([['ollama']]);
  });

  it('관련 출처가 1곳만 남아 minSources 미만이면 폐기 사유에 제외한 출처를 적는다', async () => {
    const topic: Candidate = { title: 'Reason Network', url: 'https://a.test/1', sourceId: 'manual:seed', publishedAt: null };
    const selection: TopicSelection = { category: 'agents', topic, related: [], rest: [{ title: 'Pi Dash', url: 'https://b.test/2', sourceId: 'rss:x', publishedAt: null }] };
    const llm: FactLlm = { chat: vi.fn().mockResolvedValue(fact(REASON_README.split('. ')[0] + '.')) };
    const res = await buildResearchBundle(selection, { llm, fetchArticle: async (u) => ({ ...article(u, u.endsWith('/1') ? REASON_README : PI_DASH), title: u.endsWith('/1') ? 'Reason Network' : 'Pi Dash' }) }, { minSources: 2 });
    expect(res.bundle).toBeNull();
    expect(res.reason).toContain('주제 대상을 다루지 않아 제외한 출처 1건');
  });
});

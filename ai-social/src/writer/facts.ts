import { config } from '../config.js';
import type { ChatMessage, ChatOptions } from '../llm/llm-client.js';
import type { ArticleContent, Candidate, FactCard, ResearchBundle, ResearchSource } from './types.js';
import type { FetchArticleHint } from './fetch-article.js';
import type { TopicSelection } from './topic.js';
import { normalizeForeignUnits, quotesEquivalent } from './quality.js';

/** LlmClient 호환(테스트에서 모킹). */
export interface FactLlm {
  chat(messages: ChatMessage[], jsonMode?: boolean, options?: ChatOptions): Promise<string>;
}

export interface FactsDeps {
  llm: FactLlm;
  fetchArticle: (url: string, hint?: FetchArticleHint) => Promise<ArticleContent | null>;
  /** LLM 호출 타임아웃(ms). 기본 config.llm.longTimeoutMs. */
  timeoutMs?: number;
  log?: (msg: string) => void;
}

export interface FactsOptions {
  minSources?: number; // 3
  maxSources?: number; // 8
  chunkChars?: number; // 6000
  /** 원문 청크 처리 상한. 기본 8(60,000자 원문 상한 ≈ 10청크 중 앞 48,000자). 예전 4(24,000자)는 긴 README·문서의 뒷부분을 놓쳤다 */
  maxChunks?: number; // 8
  /** 청크 하나에서 요청할 사실 수. 기본 8 */
  maxFactsPerChunk?: number; // 8
  /** 원문 하나당 보관할 사실 카드 상한. 기본 16(예전 6) — 상세한 글에 필요한 재료 */
  maxFactsPerSource?: number; // 16
  /** true면 주제(첫 후보) 원문이 실패해도 다른 원문으로 진행한다(수동 주제 지정: seed 중 하나만 성공해도 됨) */
  topicOptional?: boolean;
  /** 원문 가져오기 시도 횟수 상한(보충 포함). 기본 14 */
  maxAttempts?: number;
}

/** 주제 대상 이름으로 쓰지 않는 일반어(소문자). 이것만으로 "주제를 다룬다"고 보지 않는다. */
const GENERIC_TERMS = new Set([
  'readme', 'docs', 'doc', 'documentation', 'github', 'gitlab', 'huggingface', 'com', 'www', 'http', 'https', 'html', 'md', 'blob', 'tree', 'main', 'master',
  'the', 'and', 'for', 'with', 'how', 'what', 'why', 'new', 'show', 'ask', 'from', 'into', 'about', 'using', 'use', 'via',
  'ai', 'llm', 'api', 'agent', 'agents', 'model', 'models', 'open', 'source', 'tool', 'tools', 'guide', 'blog', 'post', 'web', 'app',
  'release', 'released', 'launch', 'update', 'version', 'introducing', 'announcing', 'paper',
]);

const GIT_HOSTS = /(?:^|\.)(?:github\.com|gitlab\.com|huggingface\.co)$/;

/** 너무 흔해서 단독 1낱말로는 대상 이름·별칭 구실을 못 하는 낱말(필터가 사실상 무력화되므로 쓰지 않는다). */
const COMMON_SINGLE = new Set([
  'network', 'networks', 'app', 'apps', 'tool', 'tools', 'server', 'client', 'core', 'lib', 'library', 'cli', 'sdk', 'framework', 'platform',
  'project', 'demo', 'docs', 'data', 'system', 'agent', 'agents', 'model', 'models', 'code', 'chat', 'bot', 'hub', 'kit', 'studio', 'cloud',
  'web', 'site', 'test', 'example', 'examples', 'starter', 'template', 'engine', 'service', 'api', 'ai', 'llm', 'open', 'source', 'node', 'base',
]);

/** 한 낱말(버전 제외)짜리 이름이 흔한 일반어인가. */
function isWeakSingle(p: string[], lowercaseOnly: boolean): boolean {
  const names = p.filter((t) => !VERSION_TOKEN.test(t));
  if (names.length !== 1) return false;
  const w = names[0];
  if (lowercaseOnly && w !== w.toLowerCase()) return false;
  return COMMON_SINGLE.has(w.toLowerCase()) || GENERIC_TERMS.has(w.toLowerCase());
}

const VERSION_TOKEN = /^v?\d+(?:\.\d+)*[a-z]?$/i;

/**
 * 문자열에서 대상 이름 구(영문 고유명 덩어리)를 뽑는다(낱말 수 제한 없음, 버전 토큰은 이름 뒤에 붙여 둔다).
 * 괄호 앞만 보고, 소문자 낱말·일반어에서 덩어리를 끊는다. 자동 모드는 위치와 상관없이 라틴 덩어리를 뽑되, 덩어리 안에서 일반어 뒤에 오는 이름("로컬 LLM Ollama")도 제목 앞 이름으로 인정한다.
 * manual(수동 요청 topic)이면 사용자가 쓴 이름이므로 한 낱말·중간 위치도 모두 인정. URL의 owner·repo는 lenient로 소문자도 이름으로 쓴다.
 * 한 낱말짜리 덩어리는 제목 맨 앞이거나 고유명다울 때(CamelCase·대문자 약어·숫자 섞임)만 인정.
 */
function latinPhrases(text: string, mode: 'auto' | 'manual' | 'lenient' = 'auto'): string[][] {
  const out: string[][] = [];
  const lenient = mode === 'lenient';
  const manual = mode === 'manual';
  const head = text.split(/[(（\[]/)[0];
  let first = true;
  for (const m of head.matchAll(/[A-Za-z0-9][A-Za-z0-9.+#]*(?:[ _-]+[A-Za-z0-9][A-Za-z0-9.+#]*)*/g)) {
    const raw = m[0].split(/[ _-]+/).map((t) => t.replace(/[.]+$/, '')).filter(Boolean);
    // 덩어리를 소문자 시작 낱말에서 끊는다(일반어는 끊는 말로 보고 버린다). 버전 토큰은 이름 뒤에서만 붙인다.
    const runs: { toks: string[]; lead: boolean }[] = [];
    let cur: string[] = [];
    let onlyGenericBefore = true; // 이 덩어리에서 지금까지 일반어·버전만 나왔는가
    let curLead = false;
    const flush = () => {
      if (cur.length) runs.push({ toks: cur, lead: curLead });
      cur = [];
    };
    for (const t of raw) {
      if (VERSION_TOKEN.test(t)) {
        if (cur.length) cur.push(t);
        continue;
      }
      if ((!lenient && !manual && /^[a-z]/.test(t) && !/[A-Z0-9]/.test(t.slice(1))) || GENERIC_TERMS.has(t.toLowerCase())) {
        flush();
        if (!GENERIC_TERMS.has(t.toLowerCase())) onlyGenericBefore = false;
        continue;
      }
      if (cur.length === 0) curLead = onlyGenericBefore;
      cur.push(t);
      onlyGenericBefore = false;
    }
    flush();
    for (const run of runs) {
      const names = run.toks.filter((t) => !VERSION_TOKEN.test(t) && t.length >= 3);
      if (names.length === 0) continue;
      // 이름 낱말 사이에 끼어든 짧은 토큰(2자 이하)은 버리되 버전은 마지막 이름 뒤에 둔다
      const lastName = run.toks.map((t, i) => (!VERSION_TOKEN.test(t) && t.length >= 3 ? i : -1)).reduce((x, y) => Math.max(x, y), -1);
      const toks = run.toks.filter((t, i) => (VERSION_TOKEN.test(t) ? i > lastName : t.length >= 3));
      const lone = runs.length === 1;
      // 두 낱말 이상 이름은 제목 맨 앞 덩어리이거나 구두점으로 홀로 떨어진 덩어리일 때만(문장 중간의 "Secret Backchannel" 같은 구는 이름이 아니다)
      const multiOk = lenient || manual || first || lone;
      const distinctive = lenient || manual || (names.length >= 2 && multiOk) || /[a-z][A-Z]|^[A-Z]{3,}$|\d/.test(names[0]) || ((first || run.lead) && (raw[0] === run.toks[0] || run.lead));
      if (distinctive) {
        if (multiOk) out.push(toks);
        else {
          const one = names[0];
          const v = toks[toks.indexOf(one) + 1];
          out.push(v && VERSION_TOKEN.test(v) ? [one, v] : [one]);
        }
      }
      first = false;
    }
  }
  return out;
}

/**
 * 글 주제 대상 이름(별칭 포함) 후보: 요청 주제 제목(괄호 앞)의 영문 이름, GitHub/GitLab/HF 주제 URL의 owner·repo.
 * 이름 구는 낱말 수 제한 없이, 버전 토큰은 이름 뒤에 붙여 둔다(GPT-5.1 → ['GPT','5.1']).
 * opts.manual: 수동 요청 topic이면 사용자가 쓴 이름이므로 위치·낱말 수·한 낱말 제한 없이 모두 인정.
 * 한글뿐인 주제 등 이름을 못 뽑으면 빈 배열(= 관련성 검사를 하지 않는다).
 */
export function subjectTerms(topic: { title: string; url?: string }, opts: { manual?: boolean } = {}): string[][] {
  // manual: 소문자 한 낱말 일반어("network")만 있으면 너무 흔해 이름으로 쓰지 않는다(필터 꺼짐 → 호출부가 표시).
  const phrases = latinPhrases(topic.title, opts.manual ? 'manual' : 'auto').filter((p) => !(opts.manual && isWeakSingle(p, true)));
  if (topic.url) {
    try {
      const u = new URL(topic.url);
      if (GIT_HOSTS.test(u.hostname)) {
        const [owner, repo] = u.pathname.split('/').filter(Boolean);
        for (const seg of [owner, repo]) if (seg) phrases.push(...latinPhrases(seg, 'lenient').filter((p) => !isWeakSingle(p, false)));
      }
    } catch { /* URL이 아니면 건너뜀 */ }
  }
  const seen = new Set<string>();
  return phrases.filter((p) => {
    const k = p.join(' ').toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SEP = '[\\s_-]*';
const norm = (v: string) => v.toLowerCase().replace(/^v/, '');

/**
 * 원문(제목+본문)이 주제 대상을 직접 다루는가(대소문자 무시, 낱말 사이 공백·하이픈·밑줄 허용 — "Reason Network"는 "reason-network"도 인정하지만 "for this reason, the network layer"처럼 흩어져 있으면 아님).
 *  - 이름 낱말(버전 제외)이 인접한 구로 나오면 인정. 3낱말 이상이면 첫 2낱말 인접이거나 약어가 아닌 이웃 낱말 2개 인접이면 인정.
 *  - 이름에 버전 토큰이 있으면: 이름 뒤에 같은 버전이 오거나 버전이 없는 이름 단독 언급만 인정(다른 버전 "GPT-4o"는 불인정).
 * terms가 비어 있으면(이름을 못 뽑음) 판정하지 않고 true.
 */
export function mentionsSubject(text: string, terms: string[][]): boolean {
  if (terms.length === 0) return true;
  return terms.some((toks) => {
    const names = toks.filter((t) => !VERSION_TOKEN.test(t));
    const version = toks.find((t) => VERSION_TOKEN.test(t));
    if (names.length === 0) return false;
    const phrases: string[][] = [names.length <= 2 ? names : names.slice(0, 2)];
    if (names.length >= 3) {
      for (let i = 0; i + 1 < names.length; i++) {
        if (![names[i], names[i + 1]].some((t) => /^[A-Z]{2,5}$/.test(t))) phrases.push([names[i], names[i + 1]]);
      }
    }
    return phrases.some((ph) => {
      const re = new RegExp(`(?<![A-Za-z0-9])${ph.map(escRe).join(SEP)}(?![A-Za-z0-9])`, 'gi');
      for (const m of text.matchAll(re)) {
        if (!version) return true;
        const after = /^[\s_-]*(v?\d+(?:\.\d+)*[a-z]?)(?![A-Za-z0-9])/i.exec(text.slice(m.index! + m[0].length));
        if (!after || norm(after[1]) === norm(version)) return true;
      }
      return false;
    });
  });
}

export interface FactsResult {
  bundle: ResearchBundle | null;
  /** bundle이 null일 때 사유 */
  reason?: string;
}

const MIN_QUOTE_CHARS = 12;
export const DEFAULT_MAX_CHUNKS = 8;
export const DEFAULT_MAX_FACTS_PER_CHUNK = 8;
export const DEFAULT_MAX_FACTS_PER_SOURCE = 16;

/** 공백 정규화(연속 공백·개행 → 한 칸, 양끝 제거) + 유니코드 NFC. */
export function normalizeWs(s: string): string {
  return s.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** 문단 경계 우선으로 chunkChars 이하 조각으로 분할. 한 문단이 더 길면 글자 수로 자른다. */
export function chunkText(text: string, chunkChars = 6000): string[] {
  // 0 이하·NaN이면 아래 `i += chunkChars`가 제자리걸음(무한 루프)이 된다 → 하한을 둔다.
  chunkChars = Number.isFinite(chunkChars) ? Math.max(1, Math.floor(chunkChars)) : 6000;
  const chunks: string[] = [];
  let cur = '';
  const push = () => {
    if (cur.trim()) chunks.push(cur.trim());
    cur = '';
  };
  for (const para of text.split(/\n+/)) {
    if (para.length > chunkChars) {
      push();
      for (let i = 0; i < para.length; i += chunkChars) chunks.push(para.slice(i, i + chunkChars));
      continue;
    }
    if (cur.length + para.length + 1 > chunkChars) push();
    cur += `${para}\n`;
  }
  push();
  return chunks;
}

/** LLM 응답 → {claim, quote}[]. 코드펜스·배열 루트 허용. 파싱 불가면 null. */
export function parseFactResponse(raw: string): { claim: string; quote: string }[] | null {
  let s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  let data: any;
  try {
    data = JSON.parse(s);
  } catch {
    const m = s.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (!m) return null;
    try {
      data = JSON.parse(m[0]);
    } catch {
      return null;
    }
  }
  const arr = Array.isArray(data) ? data : Array.isArray(data?.facts) ? data.facts : null;
  if (!arr) return null;
  const out: { claim: string; quote: string }[] = [];
  for (const f of arr) {
    if (typeof f?.claim === 'string' && typeof f?.quote === 'string' && f.claim.trim() && f.quote.trim()) {
      out.push({ claim: f.claim.trim(), quote: f.quote.trim() });
    }
  }
  return out;
}

/** quote가 원문(공백 정규화 후)에 실제로 포함되는 카드만 남긴다. 너무 짧은 quote·중복 quote도 버린다. */
export function validateCards(
  cards: { claim: string; quote: string }[],
  articleText: string,
  meta: { url: string; sourceTitle: string; publishedAt: string | null }
): FactCard[] {
  const haystack = normalizeWs(articleText);
  const seen = new Set<string>();
  const out: FactCard[] = [];
  for (const raw of cards) {
    // claim(한국어 정리문)에 원문 키릴 단위가 그대로 들어오면 표준 단위로(12Гб→12GB). quote는 원문 그대로 둔다
    const c = { ...raw, claim: normalizeForeignUnits(raw.claim) };
    const quote = normalizeWs(c.quote);
    if (quote.length < MIN_QUOTE_CHARS || seen.has(quote) || !haystack.includes(quote)) continue;
    // 같은 원문 문장을 근거로 한 중복 카드(quote가 거의 같거나 한쪽이 다른 쪽에 통째로 들어 있음)는 하나로 합친다.
    // 더 긴 quote(정보가 많은 쪽)를 남기고, 포함 관계가 아니면 먼저 나온 카드를 남긴다.
    const dupIdx = out.findIndex((o) => quotesEquivalent(o.quote, quote));
    if (dupIdx >= 0) {
      if (quote.length > out[dupIdx].quote.length) {
        seen.delete(out[dupIdx].quote);
        seen.add(quote);
        out[dupIdx] = { claim: c.claim, quote, url: meta.url, sourceTitle: meta.sourceTitle, publishedAt: meta.publishedAt };
      }
      continue;
    }
    seen.add(quote);
    out.push({ claim: c.claim, quote, url: meta.url, sourceTitle: meta.sourceTitle, publishedAt: meta.publishedAt });
  }
  return out;
}

function buildMessages(article: ArticleContent, chunk: string, idx: number, total: number, maxFacts: number): ChatMessage[] {
  return [
    {
      role: 'system',
      content:
        '당신은 원문에서 검증 가능한 사실만 뽑는 리서치 보조입니다. 반드시 JSON만 출력하세요.\n' +
        `형식: {"facts":[{"claim":"한국어 한 문장으로 정리한 사실","quote":"원문에서 글자 그대로 복사한 문장"}]}\n` +
        `규칙: quote는 아래 원문에 있는 문장을 한 글자도 바꾸지 말고 그대로 복사(번역·요약·말줄임 금지, 원문 언어 유지). ` +
        `claim은 quote가 직접 뒷받침하는 내용만, 원문에 없는 추측·평가·수치 금지. 설명 글의 재료가 되도록 개념·정의, 동작 방식, 설치·사용 절차(명령·설정 이름), 설계 이유, 제약·주의점, 비교 내용을 골고루 포함해 중요한 사실 최대 ${maxFacts}개. 사실이 없으면 {"facts":[]}.`,
    },
    {
      role: 'user',
      content: `[제목] ${article.title}\n[URL] ${article.url}\n[원문 ${idx + 1}/${total}]\n${chunk}`,
    },
  ];
}

/** 원문 하나 → 검증된 사실 카드. LLM 오류·파싱 실패는 해당 청크만 건너뛴다(예외 없음). */
export async function extractFactsFromArticle(article: ArticleContent, deps: Omit<FactsDeps, 'fetchArticle'>, opts: FactsOptions = {}): Promise<FactCard[]> {
  const maxFacts = opts.maxFactsPerSource ?? DEFAULT_MAX_FACTS_PER_SOURCE;
  const perChunk = opts.maxFactsPerChunk ?? DEFAULT_MAX_FACTS_PER_CHUNK;
  const chunks = chunkText(article.text, Math.max(50, opts.chunkChars ?? 6000)).slice(0, opts.maxChunks ?? DEFAULT_MAX_CHUNKS);
  const raw: { claim: string; quote: string }[] = [];
  for (let i = 0; i < chunks.length; i++) {
    try {
      const reply = await deps.llm.chat(buildMessages(article, chunks[i], i, chunks.length, perChunk), true, {
        timeoutMs: deps.timeoutMs ?? config.llm.longTimeoutMs,
        maxTokens: 3072,
      });
      const parsed = parseFactResponse(reply);
      if (!parsed) {
        deps.log?.(`[facts] LLM JSON 파싱 실패: ${article.url} (chunk ${i + 1})`);
        continue;
      }
      raw.push(...parsed);
    } catch (err: any) {
      deps.log?.(`[facts] LLM 호출 실패: ${article.url} (chunk ${i + 1}): ${err?.message ?? err}`);
    }
  }
  const cards = validateCards(raw, article.text, {
    url: article.url,
    sourceTitle: article.title,
    publishedAt: article.publishedAt,
  });
  if (cards.length < raw.length) deps.log?.(`[facts] quote 검증으로 ${raw.length - cards.length}건 폐기: ${article.url}`);
  return cards.slice(0, maxFacts);
}

/**
 * 주제+관련 후보의 원문을 가져와 사실 카드를 만든다. 원문 사용 가능한 소스(본문 확보 + 검증된 카드 1개 이상)가
 * minSources(3) 미만이면 이번 주제를 포기(bundle=null). 부족하면 selection.rest에서 다른 소스 우선으로 보충.
 * 주제 자신의 원문이 사용 불가여도 포기한다(주제를 뒷받침하는 원문이 없으므로).
 */
export async function buildResearchBundle(selection: TopicSelection, deps: FactsDeps, opts: FactsOptions = {}): Promise<FactsResult> {
  const minSources = opts.minSources ?? 3;
  const maxSources = opts.maxSources ?? 8;
  const maxAttempts = opts.maxAttempts ?? 14;
  const target = Math.min(maxSources, Math.max(minSources, 1 + selection.related.length));

  const primary: Candidate[] = [selection.topic, ...selection.related];
  // 보충 큐: 이미 쓰는 소스와 다른 sourceId를 먼저
  const used = new Set(primary.map((c) => c.sourceId));
  const supplement = [...selection.rest].sort((a, b) => Number(used.has(a.sourceId)) - Number(used.has(b.sourceId)));
  const queue = [...primary, ...supplement];

  const sources: ResearchSource[] = [];
  const facts: FactCard[] = [];
  const offTopic: NonNullable<ResearchBundle['offTopic']> = [];
  let attempts = 0;
  let topicOk = false;
  // 주제 대상 이름: 주제 원문과 사용자가 직접 준 수동 seed는 검사하지 않고, 관련 후보(related)·보충 후보(rest)가 대상을 직접 다루는지 본다.
  const terms = subjectTerms(selection.topic, { manual: selection.topic.sourceId === 'manual:seed' });

  const subjectFilterOff = terms.length === 0;
  if (subjectFilterOff) deps.log?.(`[facts] 주제 대상 이름·별칭을 못 뽑아 관련성 필터가 꺼짐(subject-filter-off): ${selection.topic.title}`);

  for (const cand of queue) {
    if (sources.length >= target || attempts >= maxAttempts) break;
    attempts++;
    const article = await deps.fetchArticle(cand.url, { title: cand.title, summary: cand.summary, publishedAt: cand.publishedAt });
    if (!article) {
      deps.log?.(`[facts] 원문 가져오기 실패: ${cand.url}`);
      continue;
    }
    // 주제 원문·사용자가 직접 준 수동 seed는 검사하지 않는다. 그 밖의 후보가 대상 이름을 한 번도 말하지 않으면:
    //  - 보충 후보(rest): 다른 대상의 사례라 사실 카드·원문으로 쓰지 않고 제외한다.
    //  - 관련 후보(related, 자동 모드는 제목 유사도 선별이라 이름 겹침이 약해 오탐 위험): 제외하지 않고 배경 출처로 표시만 한다(카드 프롬프트에 표시).
    let background = false;
    if (cand !== selection.topic && cand.sourceId !== 'manual:seed' && !mentionsSubject(`${article.title}\n${article.text}`, terms)) {
      const entry = { url: article.url || cand.url, title: article.title || cand.title };
      if (primary.includes(cand)) {
        deps.log?.(`[facts] 주제 대상 이름이 없는 관련 출처(배경으로 표시): ${cand.url}`);
        offTopic.push({ ...entry, kept: true });
        background = true;
      } else {
        deps.log?.(`[facts] 주제 대상을 다루지 않는 출처 제외: ${cand.url}`);
        offTopic.push(entry);
        continue;
      }
    }
    const cards = await extractFactsFromArticle(
      { ...article, title: article.title || cand.title, publishedAt: article.publishedAt ?? cand.publishedAt },
      deps,
      opts
    );
    if (cards.length === 0) continue;
    if (cand === selection.topic) topicOk = true;
    sources.push({
      url: article.url || cand.url,
      title: article.title || cand.title,
      text: article.text,
      images: article.images,
      ogImage: article.ogImage,
      siteName: article.siteName,
      publishedAt: article.publishedAt ?? cand.publishedAt,
      sourceId: cand.sourceId,
      ...(article.commands?.length ? { commands: article.commands } : {}),
      ...(background ? { background: true } : {}),
    });
    facts.push(...cards);
  }

  if (!topicOk && !opts.topicOptional) return { bundle: null, reason: '주제 원문에서 검증된 사실을 얻지 못함' };
  if (sources.length === 0) return { bundle: null, reason: '사용 가능한 원문이 없음' };
  if (sources.length < minSources) {
    const dropped = offTopic.filter((x) => !x.kept);
    return { bundle: null, reason: `사용 가능한 원문 ${sources.length}건 < ${minSources}건${dropped.length > 0 ? ` (주제 대상을 다루지 않아 제외한 출처 ${dropped.length}건: ${dropped.map((x) => x.url).join(', ')})` : ''}` };
  }
  return { bundle: { category: selection.category, topic: selection.topic, sources, facts, ...(offTopic.length > 0 ? { offTopic } : {}), ...(subjectFilterOff ? { subjectFilter: 'subject-filter-off' as const } : {}) } };
}

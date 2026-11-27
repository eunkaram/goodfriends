/**
 * ai-social-version-anchor: 제품 버전 없이 쓰인 "빌드 N"/"Build N"에 근거 출처의 제품 버전을 붙인다.
 * 실측(LM Studio 0.4.2 changelog): "MLX 엔진의 경우 빌드 2에서 ..." — 같은 제품의 0.4.0 글에도 "Build 2" 절이 따로 있어 버전 없이는 모호.
 * 사실 카드 quote는 절 본문("Build 2" 절의 항목)만 담아 버전이 떨어지고, 버전은 출처 URL·제목에만 남는다.
 * 결정적 규칙(LLM 호출 없음): 문장의 근거 출처 중 원문에 같은 "Build N"이 있는 출처의 버전이 하나로 특정될 때만 보강한다.
 */
import type { ResearchSource } from './types.js';

export interface BuildVersionSource {
  url: string;
  title: string;
  /** 출처 원문(없으면 ''). "Build N"이 실제로 나오는지 대조한다 */
  text: string;
  /** 이 출처에서 나온 근거 카드의 quote(버전 문자열이 근거 본문에 있는지 확인에 쓴다) */
  quotes?: string[];
}

const VERSION_RE = /(?<![\d.])v?(\d+\.\d+(?:\.\d+)?)(?![\d.]*\d)/g;

/** URL 경로·제목에서 제품 버전 후보를 뽑는다(원문 본문은 보지 않는다 — 본문에는 다른 버전이 섞인다) */
export function versionsOfSource(src: Pick<BuildVersionSource, 'url' | 'title'>): string[] {
  const out = new Set<string>();
  let path = src.url;
  try { path = new URL(src.url).pathname; } catch { /* URL이 아니면 통째로 */ }
  for (const s of [path, src.title]) for (const m of s.matchAll(VERSION_RE)) out.add(m[1]);
  return [...out];
}

function buildPositions(text: string, n: string): number[] {
  return [...text.matchAll(new RegExp(`\\bBuild\\s*${n}(?!\\d)`, 'gi'))].map((m) => m.index!);
}

/** 문장에서 드문 토큰(식별자·고유명·버전 숫자)을 소문자로 뽑는다. "Build N" 자체는 뺀다 */
function rareTokens(sentence: string): string[] {
  const s = sentence.replace(/(?:빌드|Build)\s*\d+/gi, ' ');
  const out = new Set<string>();
  for (const m of s.matchAll(/\d+(?:\.\d+)+|[A-Za-z][A-Za-z0-9_]*(?:[.\-][A-Za-z0-9_]+)*/g)) {
    const t = m[0].toLowerCase();
    if (t.length >= 3 || /\d/.test(t)) out.add(t);
  }
  return [...out];
}

/** 이 출처의 "Build N" 절(다음 Build 헤더 전까지, 최대 4000자)에 문장의 드문 토큰이 몇 종류 나오는지(절이 여럿이면 최댓값) */
function sectionScore(src: BuildVersionSource, n: string, tokens: string[]): number {
  let best = 0;
  for (const at of buildPositions(src.text, n)) {
    const rest = src.text.slice(at + 5, at + 4000);
    const next = rest.search(/\bBuild\s*\d+/i);
    const win = (next >= 0 ? rest.slice(0, next) : rest).toLowerCase();
    best = Math.max(best, tokens.filter((t) => win.includes(t)).length);
  }
  return best;
}

/** 넣을 버전 문자열이 근거 본문(출처 text 또는 카드 quote)에 실제로 나오는가 — 기계 대조(버전 토큰)가 같은 증거로 보므로 */
function versionInBody(v: string, src: BuildVersionSource): boolean {
  const re = new RegExp(`(?<![\\d.])${v.replace(/\./g, '\\.')}(?![\\d]|\\.\\d)`);
  return re.test(src.text) || (src.quotes ?? []).some((q) => re.test(q));
}

/**
 * 근거 출처들에서 "Build N" 절을 가진 출처의 버전을 정한다. 후보 출처가 하나면 그 버전,
 * 여럿이면 문장의 드문 토큰이 "Build N" 절에 가장 많이(1개 이상, 유일 최다) 나오는 출처의 버전. 동점·0이면 null.
 */
export function resolveBuildVersion(n: string, sources: BuildVersionSource[], sentence = ''): string | null {
  const cands: { version: string; src: BuildVersionSource }[] = [];
  for (const s of sources) {
    if (buildPositions(s.text, n).length === 0) continue;
    const vs = versionsOfSource(s);
    if (vs.length === 0) continue;
    // 한 출처에서 후보가 여럿이면 가장 구체적인(긴) 것 하나만 — 0.4 와 0.4.2 가 같이 나오면 0.4.2
    const best = vs.reduce((a, b) => (b.length > a.length ? b : a));
    if (vs.some((v) => v !== best && !best.startsWith(`${v}.`))) return null;
    cands.push({ version: best, src: s });
  }
  if (cands.length === 0) return null;
  // 후보가 하나여도 내용 대조는 필수: "Build N" 절에 문장의 드문 토큰이 1개 이상 있어야 한다(없으면 같은 번호의 무관한 절일 수 있다)
  const tokens = rareTokens(sentence);
  const scored = cands
    .map((c) => ({ c, score: sectionScore(c.src, n, tokens) }))
    .sort((a, b) => b.score - a.score);
  if (scored[0].score < 1) return null;
  // 다른 버전이 같은 점수 이상이면 특정 불가(같은 버전의 다른 출처는 경쟁자가 아니다)
  if (scored.some((x) => x.c.version !== scored[0].c.version && x.score >= scored[0].score)) return null;
  const win = scored.filter((x) => x.c.version === scored[0].c.version);
  return win.some((x) => versionInBody(x.c.version, x.c.src)) ? scored[0].c.version : null;
}

/** 백틱 코드·URL 조각은 건드리지 않고 나머지에서만 고친다 */
const PROTECTED_RE = /`[^`]*`|https?:\/\/\S+/g;
const BUILD_RE = /(?<![\p{L}\d])(빌드|Build)\s*(\d+)(?!\d)/gu;
/** 바로 앞에 제품 버전이 이미 있다: "0.4.2 빌드 2", "v0.4.2의 빌드 2", "0.4.2 버전 빌드 2" */
const VERSION_BEFORE_RE = /v?\d+\.\d+(?:\.\d+)?\s*(?:버전|version)?\s*(?:에서의|에서|의|이후|이전|부터|까지|에는|에도|에|은|는)?\s*$/i;
/** 빌드 번호 뒤에 수량 단위가 바로 붙으면 빌드 번호가 아니라 횟수·개수("빌드 2회") */
const COUNT_AFTER_RE = /^\s*(?:번째|회|개|번|차|건|배(?![가-힣])|명|곳|가지|단계)/;

export interface BuildAnchorChange { build: string; version: string }

export function anchorBuildVersion(text: string, sources: BuildVersionSource[]): { text: string; changes: BuildAnchorChange[] } {
  if (sources.length === 0 || !/(빌드|Build)\s*\d/i.test(text)) return { text, changes: [] };
  const changes: BuildAnchorChange[] = [];
  const spans: [number, number][] = [];
  for (const m of text.matchAll(PROTECTED_RE)) spans.push([m.index!, m.index! + m[0].length]);
  let out = '';
  let last = 0;
  for (const m of text.matchAll(BUILD_RE)) {
    const at = m.index!;
    if (spans.some(([a, b]) => at >= a && at < b)) continue;
    if (VERSION_BEFORE_RE.test(text.slice(Math.max(0, at - 24), at))) continue;
    if (COUNT_AFTER_RE.test(text.slice(at + m[0].length))) continue;
    // 같은 문장 앞쪽에 이미 제품 버전이 있으면(0.4.2 … 빌드 2) 중복해서 넣지 않는다
    if (sources.some((s) => versionsOfSource(s).some((v) => new RegExp(`(?<![\\d.])v?${v.replace(/\./g, '\\.')}(?!\\d|\\.\\d)`).test(text.slice(0, at))))) continue;
    const version = resolveBuildVersion(m[2], sources, text);
    if (!version) continue;
    out += `${text.slice(last, at)}${version} ${m[0]}`;
    last = at + m[0].length;
    changes.push({ build: m[0], version });
  }
  if (changes.length === 0) return { text, changes };
  return { text: out + text.slice(last), changes };
}

/** 문장의 근거(카드·출처 번호·절 카드)에 해당하는 출처 목록. 근거 표시가 하나도 없으면 빈 배열(보강하지 않는다). */
export function evidenceSourcesOf(
  refs: { cards: { url: string; quote: string }[]; srcNos: number[] },
  sources: ResearchSource[]
): BuildVersionSource[] {
  const out = new Map<string, BuildVersionSource>();
  const add = (s: ResearchSource): BuildVersionSource => {
    let e = out.get(s.url);
    if (!e) out.set(s.url, (e = { url: s.url, title: s.title, text: s.text, quotes: [] }));
    return e;
  };
  for (const c of refs.cards) {
    const s = sources.find((x) => x.url === c.url);
    if (s) add(s).quotes!.push(c.quote);
  }
  for (const n of refs.srcNos) {
    const s = sources[n - 1];
    if (s) add(s);
  }
  return [...out.values()];
}

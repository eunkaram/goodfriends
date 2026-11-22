/**
 * 수동 주제 지정: seed URL을 원문으로 우선 쓰고, 부족하면 카테고리 registry 후보로 보충한다.
 * (CLI `npm run draft -- --category … --topic … --url …`와 대시보드 `POST /api/write/:agentId`가 공유한다.)
 */
import { titleSimilarity, relatedness, type TopicSelection } from './topic.js';
import type { Candidate } from './types.js';

export interface ManualTopic {
  /** 사람이 적은 주제 설명 */
  topic: string;
  /** seed URL(http/https). 1~MAX_SEED_URLS개 */
  urls: string[];
  /** 운영자가 같은 주제 재작성을 명시 요청: 제목 앞 12자 중복 검사(자기 passed 초안·최근 게시 발췌)만 생략(기본 false). 자동 세션은 쓰지 않는다. */
  allowRepeat?: boolean;
}

export const MAX_SEED_URLS = 5;
export const MAX_TOPIC_CHARS = 300;

/** 입력 검증. 올바르면 정리된 값, 아니면 {error}. */
export function validateManualTopic(input: { topic?: unknown; urls?: unknown; allowRepeat?: unknown }): ManualTopic | { error: string } {
  if (input.allowRepeat !== undefined && typeof input.allowRepeat !== 'boolean') return { error: 'allowRepeat는 boolean이어야 합니다' };
  const topic = typeof input.topic === 'string' ? input.topic.replace(/\s+/g, ' ').trim() : '';
  if (!topic) return { error: 'topic(주제 설명)이 필요합니다' };
  if (topic.length > MAX_TOPIC_CHARS) return { error: `topic은 ${MAX_TOPIC_CHARS}자 이하여야 합니다` };
  const rawUrls = Array.isArray(input.urls) ? input.urls : [];
  const urls: string[] = [];
  for (const v of rawUrls) {
    if (typeof v !== 'string') return { error: 'urls는 문자열 배열이어야 합니다' };
    let u: URL;
    try {
      u = new URL(v.trim());
    } catch {
      return { error: `올바른 URL이 아닙니다: ${v}` };
    }
    if (!/^https?:$/.test(u.protocol)) return { error: `http/https URL만 가능합니다: ${v}` };
    u.hash = '';
    const href = u.href;
    if (!urls.includes(href)) urls.push(href);
  }
  if (urls.length === 0) return { error: 'seed URL이 1개 이상 필요합니다' };
  if (urls.length > MAX_SEED_URLS) return { error: `seed URL은 최대 ${MAX_SEED_URLS}개입니다` };
  return input.allowRepeat === true ? { topic, urls, allowRepeat: true } : { topic, urls };
}

/** seed → TopicSelection. 첫 seed가 topic, 나머지 seed가 related, registry 후보(주제 관련도 순)가 rest(보충용). */
export async function buildManualSelection(
  category: string,
  manual: ManualTopic,
  collect: (category: string) => Promise<Candidate[]>,
  log?: (msg: string) => void
): Promise<TopicSelection> {
  const seeds: Candidate[] = manual.urls.map((url, i) => ({
    title: i === 0 ? manual.topic : `${manual.topic} (참고 ${i + 1})`,
    url,
    sourceId: 'manual:seed',
    publishedAt: null,
  }));
  let rest: Candidate[] = [];
  try {
    const seen = new Set(manual.urls);
    // URL 경로의 단어(예: ollama/ollama)도 주제 단서로 쓴다
    const hint = `${manual.topic} ${manual.urls.map((u) => { try { return new URL(u).pathname.replace(/[/_-]+/g, ' '); } catch { return ''; } }).join(' ')}`;
    rest = (await collect(category))
      .filter((c) => !seen.has(c.url))
      .map((c) => ({ c, score: Math.max(relatedness(hint, c.title), titleSimilarity(hint, c.title) * 0.8) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((x) => x.c);
  } catch (err) {
    log?.(`[manual] registry 보충 후보 수집 실패(seed만 사용): ${(err as Error)?.message ?? err}`);
  }
  return { category, topic: seeds[0], related: seeds.slice(1), rest };
}

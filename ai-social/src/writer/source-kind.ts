/**
 * 출처 종류 판별과 본문 속 "출처 종류 지칭 표현"(릴리스 노트·README·모델 카드·논문·공식 블로그·문서·기사) 대조.
 * 종류는 URL·소스 id로 기계 판별한다. 근거 카드의 실제 종류와 표현이 맞지 않으면 위반.
 */
import type { CardRef } from './write-types.js';

export type SourceKind = 'release-notes' | 'readme' | 'model-card' | 'dataset-card' | 'paper' | 'blog' | 'docs' | 'news' | 'discussion' | 'repo' | 'article';

export const SOURCE_KIND_LABEL: Record<SourceKind, string> = {
  'release-notes': '릴리스 노트',
  readme: 'README',
  'model-card': '모델 카드',
  'dataset-card': '데이터셋 카드',
  paper: '논문',
  blog: '블로그 글',
  docs: '공식 문서',
  news: '뉴스 기사',
  discussion: '커뮤니티 토론',
  repo: '저장소 페이지',
  article: '웹 문서(종류 불명)',
};

const HF_RESERVED = new Set(['papers', 'blog', 'docs', 'datasets', 'spaces', 'collections', 'learn', 'models', 'organizations', 'posts', 'api', 'join', 'login', 'settings', 'tasks', 'chat', 'pricing', 'enterprise']);

export function detectSourceKind(url: string, sourceId = ''): SourceKind {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'article';
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const segs = u.pathname.split('/').filter(Boolean);
  const path = u.pathname.toLowerCase();

  if (/(^|\.)arxiv\.org$/.test(host) || host === 'openreview.net' || host === 'aclanthology.org') return 'paper';
  if (host === 'huggingface.co' || host === 'hf.co') {
    if (segs[0] === 'papers') return 'paper';
    if (segs[0] === 'blog') return 'blog';
    if (segs[0] === 'docs') return 'docs';
    if (segs[0] === 'datasets') return 'dataset-card';
    if (segs.length >= 2 && !HF_RESERVED.has(segs[0])) return 'model-card';
    return 'article';
  }
  if (host === 'github.com') {
    if (segs.length >= 3 && segs[2] === 'releases') return 'release-notes';
    if (segs.length >= 2 && (segs.length === 2 || /^readme/i.test(segs[segs.length - 1]))) return 'readme';
    return 'repo';
  }
  if (host === 'raw.githubusercontent.com') return /readme/i.test(path) ? 'readme' : 'repo';
  if (host === 'news.ycombinator.com') return 'discussion';
  if (sourceId.startsWith('github:') && /release/.test(path)) return 'release-notes';
  if (host.startsWith('docs.') || /\/docs?(\/|$)/.test(path)) return 'docs';
  if (/\/blog(s)?(\/|$)/.test(path) || host.startsWith('blog.') || host.endsWith('blog.google') || host.endsWith('googleblog.com')) return 'blog';
  if (sourceId.startsWith('rss:')) return 'blog'; // 공식 블로그 RSS(소스 레지스트리)가 가져온 글
  if (/\/news(\/|$)/.test(path)) return 'news';
  return 'article';
}

export function cardSourceKind(c: CardRef): SourceKind {
  return c.sourceKind ?? detectSourceKind(c.card.url, c.sourceId ?? '');
}

/** 본문에서 출처 종류를 지칭하는 표현 → 그 표현이 가리키는 종류. */
const MENTION_PATTERNS: { kind: SourceKind; re: RegExp }[] = [
  { kind: 'release-notes', re: /릴리[스즈]\s*노트|릴리[스즈]\s*공지|release\s*notes?|change\s*log|변경\s*(?:로그|내역|사항\s*문서)/i },
  { kind: 'readme', re: /README|리드미/i },
  { kind: 'model-card', re: /모델\s*카드|model\s*card/i },
  // 초록(색)·abstract class처럼 다른 뜻으로 쓰인 표현은 논문 지칭이 아니다
  { kind: 'paper', re: /논문|초록(?![색빛불])|\bpaper\b|\babstract\b(?!\s*(?:class|classes|method|methods|type|types|syntax|factory|interface|base|keyword|data))/i },
  { kind: 'blog', re: /공식\s*블로그|블로그\s*(?:글|포스트|게시물)|\bblog\s*post\b/i },
  { kind: 'docs', re: /공식\s*문서|문서(?!화|를\s*쓰|\s*작성)|\bdocs?\b|documentation/i },
  // 기사: 뉴스 기사 뜻일 때만(엔지니어·운전 "기사", "기사님/기사들"은 제외)
  { kind: 'news', re: /(?:뉴스|관련|해당|이|그|위|원|최근|언론)\s?기사(?!님|단|들)|(?<![가-힣])기사(?:에\s?따르면|에서는?|에는|를\s?(?:보면|읽|참고|인용)|의\s?(?:내용|제목)|\s?(?:내용|제목|링크))|(?:관련|해당|언론|외신|최근)\s?보도|보도(?:에|된|자료|했|를|가|는|들|내용)/i },
];

/** 표현 종류 → 근거 카드의 실제 종류 중 이것이면 맞는 것으로 인정. */
const COMPATIBLE: Record<SourceKind, SourceKind[]> = {
  'release-notes': ['release-notes', 'article'], // 종류 불명(article)은 릴리스 글일 수 있어 허용
  readme: ['readme'],
  'model-card': ['model-card'],
  'dataset-card': ['dataset-card'],
  paper: ['paper', 'article'], // 학회·저널 사이트는 URL로 구분되지 않아 종류 불명(article)을 허용
  blog: ['blog', 'article'],
  // "문서"는 포괄적 표현: 토론·뉴스만 아니면 인정
  docs: ['docs', 'readme', 'model-card', 'dataset-card', 'release-notes', 'repo', 'article', 'paper', 'blog'],
  news: ['news', 'article'],
  discussion: ['discussion'],
  repo: ['repo', 'readme'],
  article: ['article'],
};

export function findSourceKindMentions(text: string): { kind: SourceKind; match: string }[] {
  const out: { kind: SourceKind; match: string }[] = [];
  for (const { kind, re } of MENTION_PATTERNS) {
    const m = re.exec(text);
    if (m) out.push({ kind, match: m[0] });
  }
  return out;
}

/**
 * 한 항목(문장·소제목·제목)의 출처 종류 표현이 근거 카드(cards)의 실제 종류와 맞는지 검사한다.
 * 위반 사유 목록(비면 통과). 근거 카드가 하나도 없는데 출처 종류를 말하면 그것도 위반.
 */
export function sourceKindViolations(text: string, cards: CardRef[]): string[] {
  const mentions = findSourceKindMentions(text);
  if (mentions.length === 0) return [];
  const actual = [...new Set(cards.map(cardSourceKind))];
  const out: string[] = [];
  for (const m of mentions) {
    if (actual.length === 0) {
      out.push(`출처 종류 표현 "${m.match}"을(를) 근거 카드 없이 사용`);
      continue;
    }
    if (!actual.some((k) => COMPATIBLE[m.kind].includes(k))) {
      out.push(`출처 종류 표현 불일치: "${m.match}"인데 근거 출처의 실제 종류는 ${actual.map((k) => SOURCE_KIND_LABEL[k]).join('/')}`);
    }
  }
  return out;
}

/** 글이 실제로 인용한 출처 종류 전체(사용 횟수 1 이상). 도입·결론의 출처 표기 문구가 이 중 하나와 맞아야 한다. */
export function usedSourceKinds(usage: Map<SourceKind, number>): SourceKind[] {
  return [...usage].filter(([, n]) => n > 0).map(([k]) => k);
}

/** 마커 없는 문장(도입·결론 등)의 출처 종류 표현이 글이 실제로 인용한 출처 종류와 맞는지. 위반 사유 목록(비면 통과). 인용된 출처가 없으면 검사하지 않는다. */
export function attributionViolations(text: string, used: SourceKind[]): string[] {
  if (used.length === 0) return [];
  const out: string[] = [];
  for (const m of findSourceKindMentions(text)) {
    if (used.some((k) => COMPATIBLE[m.kind].includes(k))) continue;
    out.push(`출처 종류 표현 불일치(글의 주 출처): "${m.match}"라고 썼지만 이 글이 실제로 인용한 출처는 ${used.map((k) => SOURCE_KIND_LABEL[k]).join('/')} — 그 종류로 쓰거나 "자료에서는"처럼 종류를 빼세요`);
  }
  return out;
}

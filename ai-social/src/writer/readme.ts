/**
 * GitHub 저장소 URL(github.com/owner/repo) → README 원문. 무인증.
 * 1) REST API `GET /repos/{owner}/{repo}/readme`(Accept: application/vnd.github.raw+json) — 브랜치·파일명을 몰라도 된다.
 *    저장소 릴리스 소스(sources/github.ts)와 같은 무인증 API이며 레이트리밋은 시간당 60회.
 * 2) 실패하면 raw.githubusercontent.com/{owner}/{repo}/HEAD/README.md — 이쪽은 robots.txt를 확인한 뒤에만 가져온다.
 * 마크다운은 플레인 텍스트로 정리한다(명령어·코드 줄은 설치·사용 설명의 재료라 남긴다).
 */
import type { RobotsChecker } from './robots.js';
import type { HttpClient } from './sources/http.js';
import { MAX_ARTICLE_CHARS, MIN_ARTICLE_CHARS } from './fetch-article.js';
import type { ArticleContent } from './types.js';

const RESERVED_OWNERS = new Set([
  'orgs', 'topics', 'settings', 'marketplace', 'sponsors', 'features', 'about', 'login', 'join', 'pricing', 'explore',
  'collections', 'trending', 'notifications', 'issues', 'pulls', 'search', 'enterprise', 'apps', 'customer-stories', 'readme', 'security',
]);

export interface GithubRepoRef {
  owner: string;
  repo: string;
}

/** 저장소 루트(또는 /tree/<ref> 루트) URL이면 {owner, repo}, 아니면 null(이슈·릴리스·blob 등은 일반 페이지로 취급). */
export function parseGithubRepoUrl(url: string): GithubRepoRef | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || u.hostname.toLowerCase().replace(/^www\./, '') !== 'github.com') return null;
  const segs = u.pathname.split('/').filter(Boolean);
  if (segs.length < 2) return null;
  if (segs.length > 2 && !(segs[2] === 'tree' && segs.length <= 4)) return null;
  const owner = segs[0];
  const repo = segs[1].replace(/\.git$/, '');
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]*)$/.test(owner) || RESERVED_OWNERS.has(owner.toLowerCase())) return null;
  if (!/^[A-Za-z0-9._-]+$/.test(repo) || repo === '.' || repo === '..') return null;
  return { owner, repo };
}

const BADGE_RE = /shields\.io|badge|travis-ci|circleci|codecov|coveralls|github\.com\/[^/]+\/[^/]+\/(?:actions|workflows)|img\.shields|star-history|contrib\.rocks|visitor/i;

/** README 마크다운 → 플레인 텍스트 + 본문 이미지(절대 URL, 배지 제외). */
export function readmeToPlainText(md: string, rawBase: string): { text: string; title: string; images: string[] } {
  const images: string[] = [];
  const addImage = (src: string) => {
    try {
      const abs = new URL(src.trim(), rawBase).href;
      if (/^https?:/.test(abs) && !BADGE_RE.test(abs) && !/\.svg(\?|$)/i.test(abs) && !images.includes(abs)) images.push(abs);
    } catch {
      /* 무시 */
    }
  };
  let s = md.replace(/\r/g, '').replace(/^---\n[\s\S]*?\n---\n/, '').replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi, (_m, src) => {
    addImage(src);
    return '';
  });
  s = s.replace(/!\[[^\]]*\]\(\s*([^)\s]+)[^)]*\)/g, (_m, src) => {
    addImage(src);
    return '';
  });
  const lines: string[] = [];
  let title = '';
  let inFence = false;
  for (const raw of s.split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    let line = raw.trimEnd();
    if (!inFence) {
      line = line
        .replace(/<\/?[a-z][^>]*>/gi, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
        .replace(/^\s*\[[^\]]+\]:\s+\S+.*$/, '')
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^\s*>\s?/, '')
        .replace(/^\s*[-*+]\s+/, '')
        .replace(/\*\*|__|~~/g, '')
        .replace(/`/g, '');
      if (/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes('|')) continue;
      if (/^\s*\|.*\|\s*$/.test(line)) line = line.trim().slice(1, -1).split('|').map((c) => c.trim()).filter(Boolean).join(', ');
      if (!title) {
        const h = /^\s{0,3}#\s+(.+?)\s*#*\s*$/.exec(raw);
        if (h) title = h[1].replace(/<\/?[a-z][^>]*>/gi, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '').trim();
      }
    }
    lines.push(line.replace(/[ \t]+/g, ' ').trim());
  }
  const text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text, title, images };
}

async function getMarkdown(http: HttpClient, url: string, headers: Record<string, string>): Promise<string | null> {
  try {
    const res = await http.request(url, headers);
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

/** GitHub 저장소 URL이 아니거나 README를 못 가져오면 null(호출부가 일반 페이지 가져오기로 넘어간다). 예외 없음. */
export async function fetchGithubReadme(url: string, deps: { http: HttpClient; robots: RobotsChecker }): Promise<ArticleContent | null> {
  const ref = parseGithubRepoUrl(url);
  if (!ref) return null;
  const { owner, repo } = ref;
  let md = await getMarkdown(deps.http, `https://api.github.com/repos/${owner}/${repo}/readme`, { Accept: 'application/vnd.github.raw+json' });
  if (!md) {
    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/README.md`;
    try {
      if (typeof deps.robots?.isAllowed !== 'function' || !(await deps.robots.isAllowed(rawUrl))) return null;
    } catch {
      return null;
    }
    md = await getMarkdown(deps.http, rawUrl, { Accept: 'text/plain' });
  }
  if (!md || md.trim().startsWith('<!DOCTYPE')) return null;
  const { text, title, images } = readmeToPlainText(md, `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/`);
  if (text.length < MIN_ARTICLE_CHARS) return null;
  return {
    url: `https://github.com/${owner}/${repo}`,
    title: `${title || repo} README`,
    text: text.slice(0, MAX_ARTICLE_CHARS),
    publishedAt: null,
    siteName: 'GitHub',
    images: images.slice(0, 12),
    ogImage: null,
  };
}

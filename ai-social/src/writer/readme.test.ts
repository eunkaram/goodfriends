import { describe, it, expect } from 'vitest';
import { fetchGithubReadme, parseGithubRepoUrl, readmeToPlainText } from './readme.js';
import { RobotsChecker } from './robots.js';
import { HttpClient } from './sources/http.js';

describe('parseGithubRepoUrl', () => {
  it('저장소 루트·/tree/<ref>·.git·쿼리를 인식한다', () => {
    expect(parseGithubRepoUrl('https://github.com/acme/tool')).toEqual({ owner: 'acme', repo: 'tool' });
    expect(parseGithubRepoUrl('https://github.com/acme/tool/')).toEqual({ owner: 'acme', repo: 'tool' });
    expect(parseGithubRepoUrl('https://www.github.com/acme/tool.git?tab=readme-ov-file')).toEqual({ owner: 'acme', repo: 'tool' });
    expect(parseGithubRepoUrl('https://github.com/acme/tool/tree/main')).toEqual({ owner: 'acme', repo: 'tool' });
  });
  it('릴리스·이슈·조직·기능 페이지, 다른 호스트는 null(일반 페이지로 처리)', () => {
    expect(parseGithubRepoUrl('https://github.com/acme/tool/releases/tag/v1')).toBeNull();
    expect(parseGithubRepoUrl('https://github.com/acme/tool/issues/1')).toBeNull();
    expect(parseGithubRepoUrl('https://github.com/acme')).toBeNull();
    expect(parseGithubRepoUrl('https://github.com/orgs/foo/people')).toBeNull();
    expect(parseGithubRepoUrl('https://gitlab.com/a/b')).toBeNull();
    expect(parseGithubRepoUrl('not a url')).toBeNull();
  });
});

const MD = `---
title: x
---
# Tool

[![CI](https://img.shields.io/badge/ci-pass.svg)](https://github.com/a/b/actions)
<img src="docs/logo.png" width="100">
![diagram](./docs/arch.png)

Get up and running with large language models. Tool runs models locally and exposes a REST API on port 11434.

## Install

\`\`\`bash
curl -fsSL https://example.com/install.sh | sh
tool start llama3
\`\`\`

| Model | Size |
| --- | --- |
| Llama 3 | 4.7GB |

- See the [docs](https://docs.example.com) for **details**.
<!-- hidden comment -->
`;

describe('readmeToPlainText', () => {
  const r = readmeToPlainText(MD, 'https://raw.githubusercontent.com/acme/tool/HEAD/');
  it('제목·본문을 플레인 텍스트로: 마크다운 기호·배지·주석·표 구분선 제거, 코드 줄(명령어)은 유지', () => {
    expect(r.title).toBe('Tool');
    expect(r.text).toContain('Get up and running with large language models.');
    expect(r.text).toContain('curl -fsSL https://example.com/install.sh | sh');
    expect(r.text).toContain('tool start llama3');
    expect(r.text).toContain('Llama 3, 4.7GB');
    expect(r.text).toContain('See the docs for details.');
    expect(r.text).not.toMatch(/```|\*\*|<!--|\]\(|---/);
    expect(r.text).not.toContain('shields.io');
  });
  it('이미지: 상대경로는 raw URL로 절대화, 배지·svg 제외', () => {
    expect(r.images).toEqual(['https://raw.githubusercontent.com/acme/tool/HEAD/docs/logo.png', 'https://raw.githubusercontent.com/acme/tool/HEAD/docs/arch.png']);
  });
});

function makeDeps(routes: Record<string, () => Response>, calls: string[] = []) {
  const fetchImpl = async (u: string) => {
    calls.push(u);
    for (const [prefix, h] of Object.entries(routes)) if (u.startsWith(prefix)) return h();
    return new Response('', { status: 404 });
  };
  const http = new HttpClient({ fetchImpl: fetchImpl as any, hostMinGapMs: {} });
  return { http, robots: new RobotsChecker(http), calls };
}
const LONG_MD = `# Tool\n\n${'This tool does something useful for developers who run local models. '.repeat(6)}`;

describe('fetchGithubReadme', () => {
  it('REST API로 README를 가져온다(무인증, raw Accept) → 저장소 URL·"… README" 제목·GitHub 사이트명', async () => {
    const calls: string[] = [];
    const headers: Record<string, string>[] = [];
    const fetchImpl = async (u: string, init?: RequestInit) => {
      calls.push(u);
      headers.push((init?.headers ?? {}) as Record<string, string>);
      return new Response(LONG_MD, { status: 200 });
    };
    const http = new HttpClient({ fetchImpl: fetchImpl as any, hostMinGapMs: {} });
    const a = await fetchGithubReadme('https://github.com/o/r', { http, robots: new RobotsChecker(http) });
    expect(calls).toEqual(['https://api.github.com/repos/o/r/readme']);
    expect(headers[0].Accept).toContain('raw');
    expect(headers[0].Authorization).toBeUndefined();
    expect(a).toMatchObject({ url: 'https://github.com/o/r', title: 'Tool README', siteName: 'GitHub', publishedAt: null });
    expect(a!.text).toContain('does something useful');
  });
  it('API가 실패하면 raw.githubusercontent.com을 robots 확인 후 가져온다', async () => {
    const d = makeDeps({
      'https://api.github.com': () => new Response('rate limited', { status: 403 }),
      'https://raw.githubusercontent.com/robots.txt': () => new Response('User-agent: *\nAllow: /\n'),
      'https://raw.githubusercontent.com/o/r/HEAD/README.md': () => new Response(LONG_MD),
    });
    const a = await fetchGithubReadme('https://github.com/o/r', d);
    expect(a?.title).toBe('Tool README');
    expect(d.calls.some((c) => c.endsWith('/robots.txt'))).toBe(true);
  });
  it('raw 경로가 robots로 막히면 가져오지 않고 null', async () => {
    const d = makeDeps({
      'https://api.github.com': () => new Response('x', { status: 404 }),
      'https://raw.githubusercontent.com/robots.txt': () => new Response('User-agent: *\nDisallow: /\n'),
    });
    expect(await fetchGithubReadme('https://github.com/o/r', d)).toBeNull();
    expect(d.calls.some((c) => c.includes('/HEAD/README.md'))).toBe(false);
  });
  it('저장소 URL이 아니면 네트워크 없이 null, 너무 짧은 README도 null', async () => {
    const d = makeDeps({});
    expect(await fetchGithubReadme('https://example.com/a/b', d)).toBeNull();
    expect(d.calls).toEqual([]);
    const short = makeDeps({ 'https://api.github.com': () => new Response('# hi') });
    expect(await fetchGithubReadme('https://github.com/o/r', short)).toBeNull();
  });
});

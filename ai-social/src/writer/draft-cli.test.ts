import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../db/database.js';
import type { AgentPersona } from '../types.js';
import { parseDraftArgs, runDraftCli } from './draft-cli.js';
import { RobotsChecker } from './robots.js';
import { WriterService } from './service.js';
import { Mutex } from './mutex.js';
import { HttpClient } from './sources/http.js';
import { mockLlm, persona } from './write-fixtures.js';

describe('parseDraftArgs', () => {
  it('--category <slug> / --category=<slug>', () => {
    expect(parseDraftArgs(['--category', 'qna'])).toEqual({ category: 'qna', publish: false });
    expect(parseDraftArgs(['--category=local'])).toEqual({ category: 'local', publish: false });
  });
  it('값이 없으면 오류', () => {
    expect(parseDraftArgs([])).toHaveProperty('error');
    expect(parseDraftArgs(['--category'])).toHaveProperty('error');
    expect(parseDraftArgs(['--category', '--x'])).toHaveProperty('error');
  });
});

describe('runDraftCli', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'draft-cli-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('해당 카테고리 페르소나로 드라이런 1회: drafts에 저장하고 요약을 출력, 게시 콜백 없음', async () => {
    const db = openDatabase(dir);
    const http = new HttpClient({ fetchImpl: async () => new Response('', { status: 404 }), hostMinGapMs: {} });
    const pickTopic = vi.fn(async () => null);
    const service = new WriterService(db, { db, llm: mockLlm(() => '{}'), http, robots: new RobotsChecker(http), steps: { pickTopic } }, new Mutex());
    const produce = vi.spyOn(service, 'produce');
    const lines: string[] = [];
    const personas = [{ ...persona, enabled: true, preferredCategories: ['local'] }, { ...persona, id: 'other', preferredCategories: ['qna'] }] as unknown as AgentPersona[];

    const code = await runDraftCli(['--category', 'local'], { personas, service, out: (l) => lines.push(l) });
    expect(produce).toHaveBeenCalledTimes(1);
    expect(produce.mock.calls[0][0].id).toBe('p1');
    expect(produce.mock.calls[0][2]).toEqual({ dryRun: true }); // 게시 콜백이 없다
    expect(service.drafts.list()).toHaveLength(1);
    expect(code).toBe(1); // 폐기(no-topic)
    expect(lines.join('\n')).toContain('폐기');
    expect(lines.join('\n')).toContain('게시되지 않았습니다');
    db.close();
  });

  it('담당 페르소나가 없거나 인자가 틀리면 파이프라인을 돌리지 않는다', async () => {
    const service = { produce: vi.fn() } as unknown as WriterService;
    const out = vi.fn();
    expect(await runDraftCli(['--category', 'nope'], { personas: [{ ...persona, preferredCategories: ['qna'] } as unknown as AgentPersona], service, out })).toBe(2);
    expect(await runDraftCli([], { personas: [], service, out })).toBe(2);
    expect(service.produce).not.toHaveBeenCalled();
  });
});

describe('parseDraftArgs — 주제 지정', () => {
  it('--topic + --url(여러 번) + --publish', () => {
    const r = parseDraftArgs(['--category', 'agents', '--topic', '에이전트 구조 정리', '--url', 'https://github.com/acme/tool', '--url=https://b.example/doc', '--publish']);
    expect(r).toEqual({ category: 'agents', manual: { topic: '에이전트 구조 정리', urls: ['https://github.com/acme/tool', 'https://b.example/doc'] }, publish: true });
    expect(parseDraftArgs(['--category=agents', '--topic=주제', '--url=https://a.example/x'])).toEqual({ category: 'agents', manual: { topic: '주제', urls: ['https://a.example/x'] }, publish: false });
  });
  it('topic과 url은 함께 있어야 하고, URL은 http(s)여야 한다', () => {
    expect(parseDraftArgs(['--category', 'agents', '--topic', '주제'])).toHaveProperty('error');
    expect(parseDraftArgs(['--category', 'agents', '--url', 'https://a.example'])).toHaveProperty('error');
    expect(parseDraftArgs(['--category', 'agents', '--topic', '주제', '--url', 'ftp://x'])).toHaveProperty('error');
    expect(parseDraftArgs(['--category', 'agents', '--topic', '--url', 'https://a.example'])).toHaveProperty('error');
    expect(parseDraftArgs(['--category', 'agents', '--topic', '주제', '--url'])).toHaveProperty('error');
  });
  it('주제 없이 --publish만 있어도 파싱된다(게시 여부는 실행 시 dryRun 규칙으로)', () => {
    expect(parseDraftArgs(['--category', 'qna', '--publish'])).toEqual({ category: 'qna', publish: true });
  });
});

describe('runDraftCli — 주제 지정 실행과 게시 규칙', () => {
  const personas = [{ ...persona, enabled: true, preferredCategories: ['agents'] }] as unknown as AgentPersona[];
  const outcome = (status: 'passed' | 'discarded') => ({
    draft: { id: 'draft-1' },
    result: { status, title: '제목', topic: { title: 't', url: 'https://a.example/x' }, reasons: status === 'passed' ? [] : ['인용된 서로 다른 출처(도메인)가 1곳 < 2곳'], sources: [], facts: [], images: [], imageRejections: [], imageReport: { candidates: 0, attached: 0, rejected: 0, sourcesWithImages: 0, sourcesTotal: 2, note: '이미지 후보 0개: 출처 2건 중 0건에만 이미지가 있고' }, review: null, llmCalls: 3, elapsedMs: 1000 },
    published: status === 'passed' ? { ok: true, id: 'post-9' } : null,
  });
  const argv = ['--category', 'agents', '--topic', '주제', '--url', 'https://a.example/x', '--publish'];

  it('DRY_RUN=켜짐: --publish여도 게시 콜백 없이(dryRun:true) produce, manual 전달, 무시 안내 출력', async () => {
    const produce = vi.fn(async (..._a: any[]) => outcome('passed'));
    const publisherFor = vi.fn();
    const lines: string[] = [];
    await runDraftCli(argv, { personas, service: { produce } as any, dryRun: true, publisherFor, out: (l) => lines.push(l) });
    expect(publisherFor).not.toHaveBeenCalled();
    expect(produce.mock.calls[0][2]).toEqual({ dryRun: true });
    expect(produce.mock.calls[0][3]).toMatchObject({ manual: { topic: '주제', urls: ['https://a.example/x'] } });
    expect(lines.join('\n')).toContain('--publish를 무시합니다');
  });
  it('--allow-repeat: manual.allowRepeat=true로 전달, 없으면 생략, 수동 주제 없이 단독 사용은 오류', async () => {
    const produce = vi.fn(async (..._a: any[]) => outcome('passed'));
    await runDraftCli([...argv, '--allow-repeat'], { personas, service: { produce } as any, dryRun: true, out: () => {} });
    expect(produce.mock.calls[0][3].manual.allowRepeat).toBe(true);
    await runDraftCli(argv, { personas, service: { produce } as any, dryRun: true, out: () => {} });
    expect(produce.mock.calls[1][3].manual.allowRepeat).toBeUndefined();
    expect(parseDraftArgs(['--category', 'agents', '--allow-repeat'])).toHaveProperty('error');
  });
  it('DRY_RUN=꺼짐 + --publish: 게시 콜백을 만들어 넘긴다', async () => {
    const produce = vi.fn(async (..._a: any[]) => outcome('passed'));
    const publish = vi.fn(async () => ({ ok: true, id: 'p' }));
    const lines: string[] = [];
    const code = await runDraftCli(argv, { personas, service: { produce } as any, dryRun: false, publisherFor: async () => publish, out: (l) => lines.push(l) });
    expect(produce.mock.calls[0][2]).toMatchObject({ dryRun: false, publish });
    expect(code).toBe(0);
    expect(lines.join('\n')).toContain('게시됨: post-9');
  });
  it('DRY_RUN=꺼짐이어도 --publish가 없으면 게시하지 않는다', async () => {
    const produce = vi.fn(async (..._a: any[]) => ({ ...outcome('passed'), published: null }));
    await runDraftCli(argv.slice(0, -1), { personas, service: { produce } as any, dryRun: false, publisherFor: async () => (async () => ({ ok: true })) as any, out: () => {} });
    expect(produce.mock.calls[0][2]).toEqual({ dryRun: true });
  });
  it('게시 준비(로그인·카테고리)에 실패하면 produce를 돌리지 않고 종료 코드 2', async () => {
    const produce = vi.fn();
    expect(await runDraftCli(argv, { personas, service: { produce } as any, dryRun: false, publisherFor: async () => null, out: () => {} })).toBe(2);
    expect(produce).not.toHaveBeenCalled();
  });
  it('폐기 시 사유와 이미지 0장 원인을 요약에 출력', async () => {
    const produce = vi.fn(async (..._a: any[]) => outcome('discarded'));
    const lines: string[] = [];
    expect(await runDraftCli(argv, { personas, service: { produce } as any, dryRun: true, out: (l) => lines.push(l) })).toBe(1);
    const text = lines.join('\n');
    expect(text).toContain('1곳 < 2곳');
    expect(text).toContain('이미지  : 이미지 후보 0개');
  });
});

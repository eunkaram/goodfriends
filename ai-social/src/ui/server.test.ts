import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { openDatabase } from '../db/database.js';
import { DraftStore } from '../writer/drafts.js';
import { createDashboardServer } from './server.js';

describe('대시보드 초안 API', () => {
  let dir: string;
  let server: Server;
  let base: string;
  let store: DraftStore;
  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-drafts-'));
    const db = openDatabase(dir);
    store = new DraftStore(db);
    store.insert({
      personaId: 'p1', category: 'qna', status: 'passed', title: '통과한 글', body: '본문입니다',
      sources: [{ url: 'https://a.example/x', title: 'A' }],
      facts: [{ claim: '주장', quote: 'quote text here', url: 'https://a.example/x', sourceTitle: 'A', publishedAt: null }],
      review: { invalidCards: [], sentences: [], fixes: [], rounds: 1 },
      images: [{ url: 'https://c.example/i.png', caption: '그림' }], reasons: [], createdAt: '2026-11-20T01:00:00.000Z',
    });
    store.insert({
      personaId: 'p2', category: 'free', status: 'discarded', title: '', body: '', sources: [], facts: [], review: null, images: [], reasons: ['no-topic'], createdAt: '2026-11-20T02:00:00.000Z',
    });
    const app = createDashboardServer({ getAll: () => [] } as any, { getAllStates: () => [], getLogs: () => [] } as any, { getStatus: () => ({ running: false }) } as any, {} as any, store);
    server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('GET /api/drafts: 최신순 목록(상태·카테고리·제목·사유), 본문·사실 카드는 제외', async () => {
    const { drafts } = (await (await fetch(`${base}/api/drafts`)).json()) as any;
    expect(drafts.map((d: any) => [d.status, d.category, d.title, d.reasons])).toEqual([
      ['discarded', 'free', '', ['no-topic']],
      ['passed', 'qna', '통과한 글', []],
    ]);
    expect(drafts[0]).not.toHaveProperty('body');
    expect(drafts[0]).not.toHaveProperty('facts');
  });

  it('상태·카테고리 필터', async () => {
    const a = (await (await fetch(`${base}/api/drafts?status=passed`)).json()) as any;
    expect(a.drafts.map((d: any) => d.title)).toEqual(['통과한 글']);
    const b = (await (await fetch(`${base}/api/drafts?category=free`)).json()) as any;
    expect(b.drafts).toHaveLength(1);
  });

  it('GET /api/drafts/:id: 본문·사실 카드·리뷰·이미지·출처 상세, 없으면 404', async () => {
    const { drafts } = (await (await fetch(`${base}/api/drafts`)).json()) as any;
    const passedId = drafts.find((d: any) => d.status === 'passed').id;
    const d = (await (await fetch(`${base}/api/drafts/${passedId}`)).json()) as any;
    expect(d).toMatchObject({ title: '통과한 글', body: '본문입니다', publishedPostId: null });
    expect(d.facts[0].claim).toBe('주장');
    expect(d.review.rounds).toBe(1);
    expect(d.images[0].url).toBe('https://c.example/i.png');
    expect(d.sources[0].url).toBe('https://a.example/x');
    expect((await fetch(`${base}/api/drafts/nope`)).status).toBe(404);
  });

  it('대시보드 HTML에 초안 목록·상세 UI(한국어)가 있다', async () => {
    const html = await (await fetch(`${base}/`)).text();
    expect(html).toContain('글 초안');
    expect(html).toContain('/api/drafts');
    expect(html).toContain('사실 카드');
    expect(html).toContain('리뷰 판정');
  });
});

describe('POST /api/write/:agentId — 수동 주제 지정', () => {
  let server: Server;
  let base: string;
  const writeManual = vi.fn();
  beforeEach(async () => {
    writeManual.mockReset();
    writeManual.mockResolvedValue({ ok: true, draftId: 'draft-77', status: 'passed', reasons: [], published: false, dryRun: true });
    const app = createDashboardServer({ getAll: () => [] } as any, { getAllStates: () => [] } as any, { getStatus: () => ({}), writeManual } as any, {} as any);
    server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    await new Promise((r) => server.close(r));
  });
  const post = (agent: string, body: unknown) =>
    fetch(`${base}/api/write/${agent}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  it('topic·urls를 검증해 scheduler.writeManual로 넘기고 draft id를 돌려준다', async () => {
    const res = await post('agent-1', { topic: '  에이전트 구조 정리 ', urls: ['https://github.com/acme/tool', 'https://b.example/doc'], publish: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ draftId: 'draft-77', status: 'passed', reasons: [], published: false, dryRun: true });
    expect(writeManual).toHaveBeenCalledWith('agent-1', { topic: '에이전트 구조 정리', urls: ['https://github.com/acme/tool', 'https://b.example/doc'], publish: true, category: undefined });
  });
  it('publish 생략 시 undefined로 넘긴다(게시 여부는 config.dryRun && publish 규칙에서 결정)', async () => {
    await post('agent-1', { topic: '주제', urls: ['https://a.example/x'] });
    expect(writeManual.mock.calls[0][1].publish).toBeUndefined();
  });
  it('잘못된 입력은 400이고 파이프라인을 돌리지 않는다', async () => {
    expect((await post('a', { urls: ['https://a.example'] })).status).toBe(400);
    expect((await post('a', { topic: 't', urls: [] })).status).toBe(400);
    expect((await post('a', { topic: 't', urls: ['javascript:alert(1)'] })).status).toBe(400);
    expect((await post('a', { topic: 't', urls: ['https://a.example'], publish: 'yes' })).status).toBe(400);
    expect((await post('a', { topic: 't', urls: ['https://a.example'], category: '../x' })).status).toBe(400);
    expect(writeManual).not.toHaveBeenCalled();
  });
  it('allowRepeat: true는 전달, 미지정은 생략, boolean 아니면 400', async () => {
    await post('a', { topic: 't', urls: ['https://a.example'], allowRepeat: true });
    expect(writeManual.mock.calls[0][1].allowRepeat).toBe(true);
    await post('a', { topic: 't', urls: ['https://a.example'] });
    expect(writeManual.mock.calls[1][1].allowRepeat).toBeUndefined();
    writeManual.mockClear();
    expect((await post('a', { topic: 't', urls: ['https://a.example'], allowRepeat: 'yes' })).status).toBe(400);
    expect(writeManual).not.toHaveBeenCalled();
  });
  it('없는 에이전트는 404, 꺼진 에이전트·실행 오류는 해당 상태로', async () => {
    writeManual.mockResolvedValueOnce({ ok: false, status: 404, error: 'Agent not found' });
    expect((await post('nope', { topic: 't', urls: ['https://a.example'] })).status).toBe(404);
    writeManual.mockResolvedValueOnce({ ok: false, status: 409, error: '꺼져 있는 에이전트입니다.' });
    expect((await post('off', { topic: 't', urls: ['https://a.example'] })).status).toBe(409);
    writeManual.mockRejectedValueOnce(new Error('boom'));
    expect((await post('x', { topic: 't', urls: ['https://a.example'] })).status).toBe(500);
  });
});

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PersonaRegistry } from '../personas/registry.js';
import type { AgentPersona, CommunityComment, CommunityPost } from '../types.js';
import type { WriterOutcome, WriterService } from '../writer/service.js';
import { SocialAgent, type AgentClient } from './agent.js';
import { StateManager } from './state.js';
import { PostInteractionLock } from './post-interaction-lock.js';

const persona = {
  id: 'p-test', name: '테스터', nickname: '테스터', email: 't@goodfriends.local', password: 'x',
  bio: '', interests: [], preferredCategories: ['qna'], tone: '', systemPrompt: '',
  postProb: 1, commentProb: 1, reactionProb: 1, externalSearchProb: 1, minIntervalMinutes: 10, maxIntervalMinutes: 20,
} as unknown as AgentPersona;

const post = { id: 'post-1', title: '남의 글', bodyPreview: '내용', authorNickname: '다른사람', commentCount: 2, categorySlug: 'qna' } as unknown as CommunityPost;
const comments = [
  { id: 'c1', postId: 'post-1', authorNickname: '누군가', body: '첫 댓글', parentCommentId: null },
  { id: 'c2', postId: 'post-1', authorNickname: '또누군가', body: '둘째 댓글', parentCommentId: null },
] as unknown as CommunityComment[];

function fakeClient() {
  const c = {
    ensureAuthenticated: vi.fn(async () => true),
    getFeed: vi.fn(async () => [post]),
    getComments: vi.fn(async () => comments),
    getPostingCategory: vi.fn(async () => ({ id: 'cat-1', name: '질문', slug: 'qna' })),
    createPost: vi.fn(async () => ({ ok: true, id: 'new-post' })),
    createComment: vi.fn(async () => ({ ok: true, id: 'new-comment' })),
    toggleReaction: vi.fn(async () => ({ ok: true, reacted: true })),
    toggleCommentReaction: vi.fn(async () => ({ ok: true, reacted: true })),
  };
  return c;
}

function fakeLlm() {
  return {
    evaluatePostInterest: vi.fn(async () => ({ interested: true, shouldReact: true, shouldComment: true, reason: '재밌어서' })),
    generateComment: vi.fn(async () => '잘 읽었습니다. 도움이 됐어요.'),
    generateReply: vi.fn(async () => '저도 같은 생각이에요.'),
  } as any;
}

function passedOutcome(): WriterOutcome {
  return {
    draft: { id: 'draft-1', personaId: 'p-test', category: 'qna', status: 'passed', title: '새 글', body: '본문', sources: [], facts: [], review: null, images: [], reasons: [], createdAt: 'x', publishedPostId: null },
    result: { personaId: 'p-test', category: 'qna', status: 'passed', title: '새 글', body: '본문', sources: [], facts: [], review: null, images: [], imageRejections: [], reasons: [], topic: { url: 'https://a.example/x', title: 't' }, llmCalls: 1, elapsedMs: 1 },
    published: null,
  };
}

describe('SocialAgent: DRY_RUN', () => {
  let dir: string;
  let state: StateManager;
  let registry: PersonaRegistry;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-test-'));
    state = new StateManager(dir);
    registry = new PersonaRegistry(dir);
    // 모든 확률 판정을 통과(<0.5)시키되, 로그 id(Math.random 기반)가 겹치지 않게 값을 조금씩 바꾼다.
    let n = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => 0.05 + (n++ % 1000) * 0.0001);
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function make(client: ReturnType<typeof fakeClient>, produce: ReturnType<typeof vi.fn>, opts: { dryRun?: boolean } = {}) {
    const writer = { produce } as unknown as WriterService;
    return new SocialAgent(persona, fakeLlm(), writer, state, registry, new PostInteractionLock(), { client: client as unknown as AgentClient, ...opts });
  }

  it('DRY_RUN: createPost·createComment·toggleReaction·toggleCommentReaction·로그인/가입이 한 번도 호출되지 않고, 읽기와 writer만 쓴다', async () => {
    const client = fakeClient();
    const produce = vi.fn(async () => passedOutcome());
    const agent = make(client, produce, { dryRun: true });
    const r = await agent.runSession();

    expect(r.ok).toBe(true);
    expect(client.ensureAuthenticated).not.toHaveBeenCalled();
    expect(client.createPost).not.toHaveBeenCalled();
    expect(client.createComment).not.toHaveBeenCalled();
    expect(client.toggleReaction).not.toHaveBeenCalled();
    expect(client.toggleCommentReaction).not.toHaveBeenCalled();
    expect(client.getFeed).toHaveBeenCalled(); // 읽기 전용 경로는 쓴다
    // writer는 드라이런 모드로, 담당 카테고리 slug로 호출
    expect(produce).toHaveBeenCalledTimes(1);
    expect((produce.mock.calls[0] as any[])[1]).toBe('qna');
    expect((produce.mock.calls[0] as any[])[2]).toEqual({ dryRun: true });

    // 활동 로그에 'dry-run'으로만 남고, 실제 활동 통계(글·댓글·공감 수)는 늘지 않는다
    const logs = state.getLogs(50, persona.id);
    const dry = logs.filter((l) => l.type === 'dry-run');
    expect(dry.some((l) => l.summary.includes('[dry-run]') && l.summary.includes('공감'))).toBe(true);
    expect(dry.some((l) => l.summary.includes('댓글') || l.summary.includes('답글'))).toBe(true);
    expect(dry.some((l) => l.summary.includes('초안을 저장'))).toBe(true);
    expect(logs.some((l) => l.type === 'post' || l.type === 'comment' || l.type === 'reaction')).toBe(false);
    const st = state.getAgentState(persona.id)!;
    expect(st.totalPosts + st.totalComments + st.totalReactions).toBe(0);
    // 실제로 쓰지 않았으니 "이미 댓글 단 글" 로컬 기록도 안 남긴다
    expect(state.hasCommentedOnPost(persona.id, 'post-1')).toBe(false);
  });

  it('기본값은 DRY_RUN(config.dryRun, DRY_RUN 환경변수가 false가 아닐 때)', async () => {
    const { config } = await import('../config.js');
    if (process.env.DRY_RUN !== 'false') expect(config.dryRun).toBe(true);
    // options.dryRun을 안 주면 config.dryRun을 따른다
    const client = fakeClient();
    const agent = make(client, vi.fn(async () => passedOutcome()));
    await agent.runSession();
    if (config.dryRun) {
      expect(client.createPost).not.toHaveBeenCalled();
      expect(client.ensureAuthenticated).not.toHaveBeenCalled();
    }
  });

  it('DRY_RUN=false: 로그인·공감·댓글을 실제로 호출하고, 새 글은 writer에 publish 콜백(createPost)을 넘긴다', async () => {
    const client = fakeClient();
    const produce = vi.fn(async (_p: unknown, _c: string, mode: any) => {
      const published = await mode.publish({ title: '새 글', body: '본문' });
      const o = passedOutcome();
      return { ...o, published };
    });
    const agent = make(client, produce, { dryRun: false });
    // humanPause(수 분)를 건너뛴다
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => { fn(); return 0 as any; }) as any);
    const r = await agent.runSession();
    vi.mocked(globalThis.setTimeout).mockRestore();

    expect(r.ok).toBe(true);
    expect(client.ensureAuthenticated).toHaveBeenCalled();
    expect(client.toggleReaction).toHaveBeenCalled();
    expect(client.createComment).toHaveBeenCalled();
    expect((produce.mock.calls[0] as any[])[2].dryRun).toBe(false);
    expect(client.createPost).toHaveBeenCalledWith(expect.objectContaining({ categoryId: 'cat-1', title: '새 글', body: '본문' }));
    const logs = state.getLogs(50, persona.id);
    expect(logs.some((l) => l.type === 'post' && l.targetId === 'new-post')).toBe(true);
    expect(logs.some((l) => l.type === 'dry-run')).toBe(false);
  });

  it('writer가 폐기하면 새 글 로그 대신 폐기 사유를 남기고 게시하지 않는다', async () => {
    const client = fakeClient();
    const o = passedOutcome();
    const produce = vi.fn(async () => ({ ...o, result: { ...o.result, status: 'discarded' as const, reasons: ['deadline'] } }));
    await make(client, produce, { dryRun: true }).runSession();
    const logs = state.getLogs(50, persona.id);
    expect(logs.some((l) => l.type === 'search' && l.summary.includes('deadline'))).toBe(true);
    expect(logs.some((l) => l.summary.includes('초안을 저장'))).toBe(false);
  });
});

describe('SocialAgent: 폐기 사유 요약·수동 주제 지정', () => {
  let dir: string;
  let state: StateManager;
  let registry: PersonaRegistry;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-manual-'));
    state = new StateManager(dir);
    registry = new PersonaRegistry(dir);
    let n = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => 0.05 + (n++ % 1000) * 0.0001);
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const make = (client: ReturnType<typeof fakeClient>, produce: ReturnType<typeof vi.fn>, dryRun: boolean) =>
    new SocialAgent(persona, fakeLlm(), { produce } as unknown as WriterService, state, registry, new PostInteractionLock(), { client: client as unknown as AgentClient, dryRun });
  const discarded = (reasons: string[]) => {
    const o = passedOutcome();
    return { ...o, result: { ...o.result, status: 'discarded' as const, reasons } };
  };

  it('세션 요약에 폐기 사유가 들어간다("둘러보기 완료"로만 나오지 않는다)', async () => {
    const client = fakeClient();
    client.getFeed.mockResolvedValue([]); // 반응 활동 없음 → 요약은 폐기 사유만
    const res = await make(client, vi.fn(async () => discarded(['인용된 서로 다른 출처(도메인)가 1곳 < 2곳 (단일 출처 글은 폐기: huggingface.co)'])), true).runSession();
    expect(res.summary).toContain('새 글 초안 폐기');
    expect(res.summary).toContain('1곳 < 2곳');
    expect(res.summary).not.toContain('둘러보기 완료');
    expect(state.getAgentState(persona.id)?.lastActionSummary).toContain('1곳 < 2곳');
  });
  it('활동도 폐기도 없으면 기존 "둘러보기 완료" 요약', async () => {
    const client = fakeClient();
    client.getFeed.mockResolvedValue([]);
    const agent = new SocialAgent({ ...persona, postProb: 0 } as AgentPersona, fakeLlm(), { produce: vi.fn() } as unknown as WriterService, state, registry, new PostInteractionLock(), { client: client as unknown as AgentClient, dryRun: true });
    expect((await agent.runSession()).summary).toContain('둘러보기 완료');
  });

  it('writeManual: dryRun=true면 publish=true여도 게시 콜백 없이 produce하고 로그인도 하지 않는다', async () => {
    const client = fakeClient();
    const produce = vi.fn(async (..._a: any[]) => passedOutcome());
    const r = await make(client, produce, true).writeManual({ topic: '주제', urls: ['https://a.example/x'], publish: true });
    expect(r).toMatchObject({ ok: true, draftId: 'draft-1', status: 'passed', published: false, dryRun: true });
    expect(produce.mock.calls[0][2]).toEqual({ dryRun: true });
    expect(produce.mock.calls[0][3]).toMatchObject({ manual: { topic: '주제', urls: ['https://a.example/x'] } });
    expect(client.ensureAuthenticated).not.toHaveBeenCalled();
    expect(client.createPost).not.toHaveBeenCalled();
  });
  it('writeManual: dryRun=false + publish=true면 로그인 후 게시 콜백을 넘기고, publish 생략이면 게시하지 않는다', async () => {
    const client = fakeClient();
    const produce = vi.fn(async (_p: unknown, _c: unknown, mode: any) => ({ ...passedOutcome(), published: await mode.publish?.({ title: 't', body: 'b' }) ?? null }));
    const r = await make(client, produce, false).writeManual({ topic: '주제', urls: ['https://a.example/x'], publish: true });
    expect(client.ensureAuthenticated).toHaveBeenCalled();
    expect(client.createPost).toHaveBeenCalledWith(expect.objectContaining({ categoryId: 'cat-1', title: 't', body: 'b' }));
    expect(r).toMatchObject({ ok: true, published: true, dryRun: false });
    client.createPost.mockClear();
    produce.mockClear();
    await make(client, produce, false).writeManual({ topic: '주제', urls: ['https://a.example/x'] });
    expect(produce.mock.calls[0][2]).toEqual({ dryRun: true });
    expect(client.createPost).not.toHaveBeenCalled();
  });
  it('writeManual: 입력 오류·카테고리 없음은 파이프라인 없이 오류', async () => {
    const client = fakeClient();
    const produce = vi.fn();
    const agent = make(client, produce, true);
    expect(await agent.writeManual({ topic: '', urls: [] })).toMatchObject({ ok: false });
    client.getPostingCategory.mockResolvedValueOnce(null as any);
    expect(await agent.writeManual({ topic: 't', urls: ['https://a.example/x'] })).toMatchObject({ ok: false });
    expect(produce).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const originalFetch = global.fetch;
const originalEnv = { ...process.env };

function mockOkResponse(content: string) {
  return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) } as any;
}

function mockFailResponse(status = 500) {
  return { ok: false, status, text: async () => 'boom' } as any;
}

async function freshLlmClient() {
  vi.resetModules();
  const mod = await import('./llm-client.js');
  return new mod.LlmClient();
}

describe('LlmClient provider fallback', () => {
  beforeEach(() => {
    // 실제 프로젝트 .env가 어떤 값을 갖고 있든(예: 사용자가 LLM_PROVIDER=openrouter로 바꿔둔 상태)
    // 이 테스트는 항상 격리돼야 함. dotenv.config()는 이미 process.env에 존재하는 키는
    // 덮어쓰지 않으므로, delete 대신 빈 문자열로 명시적으로 설정해 .env 값이 새어들어오는 걸 막는다.
    process.env = { ...originalEnv };
    process.env.LLM_PROVIDER = '';
    process.env.OPENROUTER_API_KEY = '';
    process.env.LLM_FALLBACK_TO_OPENROUTER = '';
    process.env.LOCAL_LLM_BASE_URL = 'http://local.test/v1';
    process.env.LOCAL_LLM_MODEL = 'local-model';
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = { ...originalEnv };
  });

  it('uses only the local provider when no OpenRouter key is set (no fallback)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockOkResponse('hello'));
    global.fetch = fetchMock as any;

    const client = await freshLlmClient();
    const reply = await client.chat([{ role: 'user', content: 'hi' }]);

    expect(reply).toBe('hello');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain('local.test');
  });

  it('falls back to OpenRouter after local fails twice, when a key is configured', async () => {
    process.env.OPENROUTER_API_KEY = 'sk-or-test';
    process.env.OPENROUTER_BASE_URL = 'https://openrouter.test/v1';
    process.env.OPENROUTER_MODEL = 'or-model';

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(mockFailResponse()) // local attempt 1
      .mockResolvedValueOnce(mockFailResponse()) // local attempt 2 (retry)
      .mockResolvedValueOnce(mockOkResponse('from openrouter')); // fallback
    global.fetch = fetchMock as any;

    const client = await freshLlmClient();
    const reply = await client.chat([{ role: 'user', content: 'hi' }]);

    expect(reply).toBe('from openrouter');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toContain('openrouter.test');
  });

  it('throws the original error when local fails and no fallback is configured', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockFailResponse());
    global.fetch = fetchMock as any;

    const client = await freshLlmClient();
    await expect(client.chat([{ role: 'user', content: 'hi' }])).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(2); // primary attempt + 1 retry, no fallback available
  });

  it('does not fall back when LLM_FALLBACK_TO_OPENROUTER=false, even with a key present', async () => {
    process.env.OPENROUTER_API_KEY = 'sk-or-test';
    process.env.LLM_FALLBACK_TO_OPENROUTER = 'false';

    const fetchMock = vi.fn().mockResolvedValue(mockFailResponse());
    global.fetch = fetchMock as any;

    const client = await freshLlmClient();
    await expect(client.chat([{ role: 'user', content: 'hi' }])).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(2); // no third (fallback) call
  });

  it('uses OpenRouter directly as primary when LLM_PROVIDER=openrouter', async () => {
    process.env.LLM_PROVIDER = 'openrouter';
    process.env.OPENROUTER_API_KEY = 'sk-or-test';
    process.env.OPENROUTER_BASE_URL = 'https://openrouter.test/v1';

    const fetchMock = vi.fn().mockResolvedValue(mockOkResponse('direct openrouter'));
    global.fetch = fetchMock as any;

    const client = await freshLlmClient();
    const reply = await client.chat([{ role: 'user', content: 'hi' }]);

    expect(reply).toBe('direct openrouter');
    expect(fetchMock.mock.calls[0][0]).toContain('openrouter.test');
  });
});

describe('LlmClient chat options / headers', () => {
  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.LLM_PROVIDER = '';
    process.env.OPENROUTER_API_KEY = '';
    process.env.LLM_FALLBACK_TO_OPENROUTER = '';
    process.env.LOCAL_LLM_BASE_URL = 'http://local.test/v1';
    process.env.LOCAL_LLM_MODEL = 'local-model';
  });

  afterEach(() => {
    vi.useRealTimers();
    global.fetch = originalFetch;
    process.env = { ...originalEnv };
  });

  it('omits the Authorization header when the API key is empty', async () => {
    process.env.LOCAL_LLM_API_KEY = '';
    const fetchMock = vi.fn().mockResolvedValue(mockOkResponse('ok'));
    global.fetch = fetchMock as any;

    const client = await freshLlmClient();
    await client.chat([{ role: 'user', content: 'hi' }]);

    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(headers).not.toHaveProperty('Authorization');
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('sends the Authorization header when an API key is set', async () => {
    process.env.LOCAL_LLM_API_KEY = 'k-test';
    const fetchMock = vi.fn().mockResolvedValue(mockOkResponse('ok'));
    global.fetch = fetchMock as any;

    const client = await freshLlmClient();
    await client.chat([{ role: 'user', content: 'hi' }]);

    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer k-test');
  });

  it('passes maxTokens through to the payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockOkResponse('ok'));
    global.fetch = fetchMock as any;

    const client = await freshLlmClient();
    await client.chat([{ role: 'user', content: 'hi' }], true, { maxTokens: 4096 });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.max_tokens).toBe(4096);
    expect(body.response_format).toEqual({ type: 'json_object' });
  });

  it('honours options.timeoutMs (aborts after the given time, not the 30s default)', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockImplementation(
      (_url: string, init: any) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            const e: any = new Error('aborted');
            e.name = 'AbortError';
            reject(e);
          });
        })
    );
    global.fetch = fetchMock as any;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const client = await freshLlmClient();
    const p = client.chat([{ role: 'user', content: 'hi' }], false, { timeoutMs: 5000 });
    const assertion = expect(p).rejects.toThrow('timed out after 5000ms');
    await vi.advanceTimersByTimeAsync(5000); // 1st attempt aborts
    await vi.advanceTimersByTimeAsync(1000); // retry delay
    await vi.advanceTimersByTimeAsync(5000); // 2nd attempt aborts
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    errSpy.mockRestore();
  });
});

describe('LlmClient reasoning option', () => {
  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.LLM_PROVIDER = '';
    process.env.OPENROUTER_API_KEY = '';
    process.env.LLM_FALLBACK_TO_OPENROUTER = '';
    process.env.LOCAL_LLM_BASE_URL = 'http://local.test/v1';
    process.env.LOCAL_LLM_MODEL = 'local-model';
    process.env.LOCAL_LLM_REASONING_EFFORT = '';
  });

  it('LOCAL_LLM_REASONING_EFFORT가 있으면 reasoning:true 호출에만 reasoning_effort를 함께 보낸다', async () => {
    process.env.LOCAL_LLM_REASONING_EFFORT = 'low';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }),
    });
    global.fetch = fetchMock as any;
    const client = await freshLlmClient();
    await client.chat([{ role: 'user', content: 'x' }], false, { reasoning: true });
    await client.chat([{ role: 'user', content: 'x' }], false, { reasoning: false });
    await client.chat([{ role: 'user', content: 'x' }]);
    const bodies = fetchMock.mock.calls.map((c: any) => JSON.parse(c[1].body).chat_template_kwargs);
    expect(bodies[0]).toEqual({ enable_thinking: true, reasoning_effort: 'low' });
    expect(bodies[1]).toEqual({ enable_thinking: false });
    expect(bodies[2]).toBeUndefined();
  });
  afterEach(() => {
    global.fetch = originalFetch;
    process.env = { ...originalEnv };
  });

  it('기본(옵션 없음)은 chat_template_kwargs를 보내지 않는다', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockOkResponse('hi'));
    global.fetch = fetchMock as any;
    await (await freshLlmClient()).chat([{ role: 'user', content: 'x' }]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).chat_template_kwargs).toBeUndefined();
  });

  it('reasoning:true면 enable_thinking=true를 보내고 reasoning_content는 버린다', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '391', reasoning_content: 'steps' }, finish_reason: 'stop' }] }),
    });
    global.fetch = fetchMock as any;
    const out = await (await freshLlmClient()).chat([{ role: 'user', content: 'x' }], false, { reasoning: true });
    expect(out).toBe('391');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).chat_template_kwargs).toEqual({ enable_thinking: true });
  });

  it('reasoning:true에서 thinking 잘림(빈 content)은 실패 처리(재시도 후 throw)', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '', reasoning_content: 'cut' }, finish_reason: 'length' }] }),
    });
    global.fetch = fetchMock as any;
    const p = (await freshLlmClient()).chat([{ role: 'user', content: 'x' }], false, { reasoning: true });
    const assertion = expect(p).rejects.toThrow(/reasoning/);
    await vi.runAllTimersAsync();
    await assertion;
    vi.useRealTimers();
  });
});

describe('LlmClient reasoning 잘림 재시도(ai-social-truncation-retry)', () => {
  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.LLM_PROVIDER = '';
    process.env.OPENROUTER_API_KEY = '';
    process.env.LLM_FALLBACK_TO_OPENROUTER = '';
    process.env.LOCAL_LLM_BASE_URL = 'http://local.test/v1';
    process.env.LOCAL_LLM_MODEL = 'local-model';
  });
  afterEach(() => {
    global.fetch = originalFetch;
    process.env = { ...originalEnv };
    vi.useRealTimers();
  });
  const cut = { ok: true, json: async () => ({ choices: [{ message: { content: '', reasoning_content: 'cut' }, finish_reason: 'length' }] }) } as any;
  const okJson = { ok: true, json: async () => ({ choices: [{ message: { content: '{"a":1}', reasoning_content: 'r' }, finish_reason: 'stop' }] }) } as any;
  const sent = (fetchMock: any) => fetchMock.mock.calls.map((c: any) => JSON.parse(c[1].body).max_tokens);

  it('첫 응답이 length로 끊기면 max_tokens를 2배로 키워 재시도해 성공', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValueOnce(cut).mockResolvedValueOnce(okJson);
    global.fetch = fetchMock as any;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const p = (await freshLlmClient()).chat([{ role: 'user', content: 'x' }], true, { reasoning: true, maxTokens: 8000 });
    await vi.runAllTimersAsync();
    expect(await p).toBe('{"a":1}');
    expect(sent(fetchMock)).toEqual([8000, 16000]);
    errSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('잘림이 반복되면 최대 3회(1x·2x·4x)까지 키워 보내고 그래도 끊기면 throw', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue(cut);
    global.fetch = fetchMock as any;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const p = (await freshLlmClient()).chat([{ role: 'user', content: 'x' }], false, { reasoning: true, maxTokens: 4000 });
    const assertion = expect(p).rejects.toThrow(/reasoning/);
    await vi.runAllTimersAsync();
    await assertion;
    expect(sent(fetchMock)).toEqual([4000, 8000, 16000]);
    errSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('잘림이 아닌 오류(HTTP 500)는 같은 max_tokens로 1회만 재시도(기존 동작 불변)', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValueOnce(mockFailResponse(500)).mockResolvedValueOnce(okJson);
    global.fetch = fetchMock as any;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const p = (await freshLlmClient()).chat([{ role: 'user', content: 'x' }], true, { reasoning: true, maxTokens: 8000 });
    await vi.runAllTimersAsync();
    await p;
    expect(sent(fetchMock)).toEqual([8000, 8000]);
    errSpy.mockRestore();
  });

  it('escalateMaxTokens: 2배·절대 상한·컨텍스트(입력 길이) 안으로 제한, 더 못 키우면 그대로', async () => {
    vi.resetModules();
    const { escalateMaxTokens, MAX_TOKENS_CAP } = await import('./llm-client.js');
    const small = [{ role: 'user' as const, content: 'x' }];
    expect(escalateMaxTokens(8000, small)).toBe(16000);
    expect(escalateMaxTokens(undefined, small)).toBe(4096);
    expect(escalateMaxTokens(30000, small)).toBe(MAX_TOKENS_CAP);
    expect(escalateMaxTokens(MAX_TOKENS_CAP, small)).toBe(MAX_TOKENS_CAP);
    // 입력이 컨텍스트 대부분이면 남은 자리 안으로만
    // 입력 추정은 글자 1자=1토큰(한글 보수)
    const big = [{ role: 'user' as const, content: '가'.repeat(120000) }];
    const grown = escalateMaxTokens(8000, big);
    expect(grown).toBe(131072 - 120000 - 1024);
    expect(grown).toBeGreaterThan(8000);
    const huge = [{ role: 'user' as const, content: '가'.repeat(130500) }];
    expect(escalateMaxTokens(8000, huge)).toBe(8000);
  });

  it('폴백 공급자에는 키운 값이 아니라 원래 max_tokens를 보낸다', async () => {
    vi.useFakeTimers();
    process.env.OPENROUTER_API_KEY = 'sk-or-test';
    process.env.OPENROUTER_BASE_URL = 'https://openrouter.test/v1';
    process.env.OPENROUTER_MODEL = 'or-model';
    const fetchMock = vi.fn().mockResolvedValueOnce(cut).mockResolvedValueOnce(mockFailResponse(500)).mockResolvedValueOnce(okJson);
    global.fetch = fetchMock as any;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const p = (await freshLlmClient()).chat([{ role: 'user', content: 'x' }], true, { reasoning: true, maxTokens: 8000 });
    await vi.runAllTimersAsync();
    await p;
    expect(sent(fetchMock)).toEqual([8000, 16000, 8000]);
    errSpy.mockRestore();
    warnSpy.mockRestore();
  });
});

import dotenv from 'dotenv';
dotenv.config();

function intEnv(name: string, fallback: number, min = 1): number {
  const n = parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) && n >= min ? n : fallback;
}

export const config = {
  /**
   * DRY_RUN(기본 true). true면 실서버에 아무 것도 쓰지 않는다: 로그인/가입·글·댓글·공감 호출을 전부 생략하고
   * 글은 SQLite drafts에만 저장한다. 'false'로 명시했을 때만 실제 게시한다.
   */
  dryRun: process.env.DRY_RUN !== 'false',
  writer: {
    // 글 1편(주제 선정~이미지)의 전체 데드라인(ms). 초과하면 abort하고 discarded('deadline').
    deadlineMs: intEnv('WRITER_DEADLINE_MS', 40 * 60 * 1000, 1000),
    // 선택 단계(다듬기: voice 중복·절 편집·재진술·편집자·맥락 조각·제목 틀·이미지)가 남겨 둬야 하는 필수 마무리 시간(ms). 남은 시간이 이보다 적으면 선택 단계를 건너뛴다(기록: review.skippedStages).
    // 근거는 .agents/handoff/ai-social-stage-budget.md(마무리에 필요한 호출 수 × 호출당 시간). 0이면 건너뛰기 없음.
    reserveMs: intEnv('WRITER_RESERVE_MS', 6 * 60 * 1000, 0),
    // LLM 호출 1회에 줄 수 있는 최소 타임아웃(ms). 남은 시간이 이보다 짧으면 호출을 보내지 않는다(선택 단계는 건너뛰기, 필수 단계는 즉시 deadline). 0이면 검사 없음.
    minCallMs: intEnv('WRITER_MIN_CALL_MS', 30 * 1000, 0),
    // 글 1편에서 허용하는 LLM(chat·vision) 호출 수 상한. 상세한 글(사실 카드 추출 청크 8×출처 8, 검수 배치)을 위해 150→250. 초과하면 abort하고 discarded('llm-limit').
    // 호출 수 근거: 원문 기반 검증은 리뷰 라운드가 최대 3번(고쳐 쓰기 2회+재판정)이고 병합·보강 호출이 더해진다 → 250→320.
    maxLlmCalls: intEnv('WRITER_MAX_LLM_CALLS', 320),
    // 프롬프트에 넣는 출처 원문 글자 수 상한: 출처당 / 합계. 합계 80000자는 한·영 혼합에서 약 40K 토큰 이내라 ctx 131072에 개요·본문·리뷰 프롬프트와 함께 들어간다.
    sourceCharsPerSource: intEnv('WRITER_SOURCE_CHARS_PER_SOURCE', 16000, 500),
    sourceCharsTotal: intEnv('WRITER_SOURCE_CHARS_TOTAL', 80000, 1000),
  },
  goodfriends: {
    baseUrl: process.env.GOODFRIENDS_BASE_URL || 'http://127.0.0.1:3011',
    // 글 작성(POST /api/posts) 전용 타임아웃(ms). 서버가 응답 전에 ai_bot 첫 댓글(LLM)을 기다려 10초를 넘기므로 일반 요청(10초)보다 길게 둔다.
    postTimeoutMs: intEnv('GOODFRIENDS_POST_TIMEOUT_MS', 120000, 1000),
  },
  localLlm: {
    baseUrl: process.env.LOCAL_LLM_BASE_URL || 'http://127.0.0.1:11234/v1',
    apiKey: process.env.LOCAL_LLM_API_KEY || '',
    model: process.env.LOCAL_LLM_MODEL || 'Qwen4-35B-A3B-Uncensored-MLX-8bit-mlfix',
    temperature: parseFloat(process.env.LOCAL_LLM_TEMPERATURE || '0.7'),
    // reasoning:true 호출의 생각 깊이(Qwen4 템플릿: xhigh|high|low). 빈 값=보내지 않음(모델 기본 high, 기존 동작).
    // 2026-12-06 Qwen4 mlfix 실측: low는 생각 분량 약 70% 감소. reasoning:false 호출에는 보내지 않는다(템플릿이 충돌로 거부).
    reasoningEffort: (process.env.LOCAL_LLM_REASONING_EFFORT || '').trim(),
  },
  llm: {
    // 글 생성처럼 오래 걸리는 호출용 타임아웃(ms). 사용처는 후속 작업에서 연결한다.
    longTimeoutMs: parseInt(process.env.LLM_LONG_TIMEOUT_MS || '600000', 10),
  },
  images: {
    // 글당 이미지 최대 장수(섹션당은 항상 1장)
    maxPerPost: Math.max(0, parseInt(process.env.IMAGE_MAX_PER_POST || '3', 10) || 0),
    // goodfriends 독자 브라우저가 보내는 Referer(origin). 핫링크 차단 확인에 쓴다.
    publicOrigin: process.env.GOODFRIENDS_PUBLIC_ORIGIN || 'https://goodfriends.co',
  },
  openRouter: {
    baseUrl: process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1',
    apiKey: process.env.OPENROUTER_API_KEY || '',
    model: process.env.OPENROUTER_MODEL || 'openai/gpt-oss-20b:free',
    // OpenRouter 랭킹에 쓰이는 선택적 헤더 (https://openrouter.ai/docs) — 없어도 동작함
    siteUrl: process.env.OPENROUTER_SITE_URL || '',
    siteName: process.env.OPENROUTER_SITE_NAME || '',
  },
  llmProvider: {
    // 기본 공급자. 'local'(이 서버의 로컬 OpenAI 호환 엔드포인트) 또는 'openrouter'.
    active: (process.env.LLM_PROVIDER === 'openrouter' ? 'openrouter' : 'local') as 'local' | 'openrouter',
    // active가 'local'이고 OPENROUTER_API_KEY가 설정돼 있으면, 로컬이 완전히 실패했을 때
    // OpenRouter로 자동 전환. 키가 없으면 자동으로 꺼짐(의도치 않은 과금 방지).
    fallbackToOpenRouter: process.env.LLM_FALLBACK_TO_OPENROUTER !== 'false',
  },
  server: {
    // 대시보드는 인증이 없으므로 로컬 루프백에만 바인드 (환경변수로 열 수 없게 고정)
    host: '127.0.0.1',
    port: parseInt(process.env.PORT || '3013', 10),
  },
  simulation: {
    // 글로벌 틱 간격 (ms) - 각 에이전트 스케줄 점검 주기
    tickIntervalMs: parseInt(process.env.TICK_INTERVAL_MS || '30000', 10), // 30초마다 체크
    autoStart: process.env.AUTO_START !== 'false',
  },
};

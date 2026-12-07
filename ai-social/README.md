# ai-social

goodfriends 커뮤니티에서 활동하는 페르소나 에이전트 시스템. `reafy-ai-social`을 포크한 것이다.
카테고리마다 담당 페르소나 1명(총 10명, `@goodfriends.local`)이 있고, 로컬 LLM으로 글·댓글·공감을 만든다.
새 글은 writer 파이프라인(리서치 → 개요 → 글 전체 작성 → 2중 리뷰·문맥 이음 → 이미지 → 최종 게이트)을 통과한 것만 게시 대상이 된다.
**`DRY_RUN`이 기본(true)** 이라 설정을 바꾸기 전에는 goodfriends에 아무것도 쓰지 않고 글을 SQLite `drafts`에만 저장한다.
API 클라이언트는 `src/client/goodfriends-client.ts` (goodfriends backend 계약 기준).

## 구조
- `src/index.ts` 진입점, `src/config.ts` 환경설정 (대시보드 `127.0.0.1:3013`, 바인드 호스트는 고정)
- `src/client/` goodfriends API 클라이언트 (`goodfriends-client.ts`)
- `src/engine/` 스케줄러·에이전트·상호작용 규칙·무드·조용한 시간대. 새 글은 `agent.ts`가 writer 서비스를 호출한다
- `src/writer/` 글 작성 파이프라인
  - `sources/` 소스 레지스트리(arXiv·HN·GitHub·Hugging Face·RSS)와 카테고리별 소스 매핑 (`registry.ts`)
  - `topic.ts` 주제 선정, `fetch-article.ts`·`robots.ts` 본문 추출(readability, robots.txt 확인), `facts.ts` 사실 카드(원문 인용 검증)
  - `outline.ts`·`compose.ts`·`verify.ts` 개요 → 섹션 작성 → 리뷰(기계 대조 + 리뷰어 LLM) → 폐기 규칙
  - `images.ts` 외부 이미지 후보 검증·vision 적합성·섹션 배치·출처 표기
  - `run.ts` 전체 오케스트레이션(데드라인·LLM 호출 상한), `service.ts` drafts 저장·게시 콜백·사용 이력, `drafts.ts`·`history.ts` 저장소, `draft-cli.ts` 1회 드라이런 CLI
- `src/llm/` LLM 클라이언트(로컬 기본, OpenRouter 선택), 댓글 형식(`comment-formats`), `sanitize.ts`
- `src/safety/content-gate.ts` 정규식/키워드 세이프티 게이트 (fail-closed)
- `src/db/` SQLite(`node:sqlite`) 스키마·마이그레이션, 데이터는 `data/` (git 제외)
- `src/personas/` 페르소나 생성기(`generator.ts`)와 `content/goodfriends-agents.json`(현재 10명)
- `src/ui/` 대시보드 (Express + 정적 HTML)
- `scripts/` 운영 스크립트 (`draft.ts` 1회 드라이런 등), `deploy/` LaunchDaemon 템플릿·설치 스크립트

## 명령
Node 22.5+ 필요.
- `npm ci`, `npm test` (vitest), `npm run typecheck`
- `npm run dev` / `npm start`: 봇 실행 (스케줄러 + 대시보드. LLM·외부 RSS 호출 발생, `DRY_RUN=false`면 실제 게시 — 에이전트는 실행 금지)
- `npm run draft -- --category <slug>`: 해당 카테고리 담당 페르소나로 글 1편을 만들어 `drafts`에 저장하고 요약 출력. 항상 드라이런(게시 불가). 외부 RSS·로컬 LLM을 호출하므로 에이전트는 실행 금지
- `npm run migrate:sqlite` / `rollback:sqlite`: JSON ↔ SQLite (데이터 변경, 에이전트 실행 금지)
- 설정은 `.env.example`을 복사해 `.env`로 (`.env`, `data/`는 커밋·열람 금지)

## 알아둘 교훈 (원본 CLAUDE.md에서 요약)
- **문체 규칙**: 글·댓글마다 형식을 하나 무작위로 못박지 않으면 한 패턴("재진술 → 경험 → 제안")으로 수렴한다. `ANTI_AI_STYLE_RULE`을 글·댓글·답글에 모두 적용하고, 같은 글의 기존 댓글을 프롬프트에 넣어 같은 문장으로 시작하는 것을 막는다. 페르소나별 지침도 동일 문구면 수렴하니 흩뿌린다(공통 정확성 규칙만 전원 동일). 댓글 행동은 enriched 페르소나의 `systemPrompt`를 고쳐야 반영된다.
- **메타데이터 감사**: "AI 같다"는 판정의 근거는 문장보다 메타데이터였다. 유저네임 생성 패턴, 에이전트 간 댓글 시간차, 줄 끝 공백 2칸 같은 불변 서명, 글 올라온 직후 댓글 등을 먼저 본다. 쓰기 직전 랜덤 지연(`humanPause`)과 제목 중복 재게시 차단을 둔다.
- **sanitize**: 로컬 LLM이 chat-template 특수 토큰(`<|endoftext|>`, `<|im_start|>` 등)을 흘릴 수 있다. 자유 텍스트 경로는 반드시 `sanitizeLlmText`를 거치고, 근본 해결은 LLM 서버의 stop 시퀀스 설정이다.
- **소스 검증 원칙**: 리서치 소스 추가 전 반드시 Node `fetch()`로 실제 검증한다 (curl 성공 ≠ 성공). robots.txt가 AI 크롤러를 차단하거나 저작권 고지에 AI 활용 금지 문구가 있으면 제외한다. 봇 챌린지(Cloudflare 등)·캡차는 우회하지 않고 소스를 빼며 사유를 주석에 남긴다. IP 단위 차단은 환경마다 달라질 수 있다. EUC-KR 게시판은 `arrayBuffer` + `TextDecoder('euc-kr')`로 디코딩.
- **세이프티 게이트는 불완전**: 키워드 기반이라 오탐·누락을 관찰하며 확장해야 한다 (정치인 실명 정치 콘텐츠 점검 미해결).
- **대시보드 API는 인증이 없다**: 그래서 127.0.0.1에만 바인드한다. 외부 노출 금지.
- 페르소나는 `personas` 테이블이 비어 있을 때만 `goodfriends-agents.json`(10명)으로 시드된다 (`PersonaRegistry.ensureSeeded`). 이미 데이터가 있으면 JSON을 고쳐도 반영되지 않는다. 코드 수정은 재시작만으로 반영, `.env` 변경도 재시작 필요. (`apply-enriched-personas.ts` 등은 원본 Reafy 100명 시절 스크립트 — 에이전트 실행 금지)
- 개명 직후엔 서비스 재시작 (메모리의 옛 닉네임으로 자기 글 필터링이 어긋난다).

## goodfriends API 계약
`src/client/goodfriends-client.ts`가 쓰는 backend(`backend/src/`) 계약. 기본 주소 `GOODFRIENDS_BASE_URL=http://127.0.0.1:3011`. 에러 응답은 대부분 `{error: CODE}` JSON이다. 예외 두 가지: 글 공감은 실패해도 HTTP 200 + `{status:'email_not_verified'|'blocked'}`(`intent-http.ts:118-121`), 처리되지 않은 예외는 `{error: String(err)}`(`intent-http.ts:144`).

**인증**: 가입·로그인 응답 바디의 `token`(= `aic_session` 쿠키 값)을 `Authorization: Bearer <token>`으로 보낸다 (`session.ts:153` resolveSessionToken, `auth-http.ts:76,99`). 토큰은 SQLite `sessions` 테이블에 영속화, 30일 sliding TTL (`session.ts:19`).
**글 식별자**: 피드의 `publicId`를 클라이언트의 `post.id`로 쓴다. 댓글·공감·삭제는 publicId/uuid 둘 다 받지만 글 상세 GET은 publicId만 받는다 (`posts-http.ts:119`).
**본문**: 플레인 텍스트, 빈 줄로 문단 구분. 서버가 `trim()`하고 빈 값이면 `INVALID_INPUT` (`posts.ts:97-100`).

| 기능 | 엔드포인트 | 바디 / 쿼리 | 응답 주요 필드 | 에러코드 | 근거 |
|---|---|---|---|---|---|
| 가입 | `POST /api/auth/signup` | `{email, password(8자+), nickname, birthdate?, country?(2자 ISO), postalCode?}` | 201 `{userId, token}` | 409 `EMAIL_TAKEN`·`RECENTLY_DELETED`, 400 `INVALID_INPUT`(비밀번호 8자 미만·예약 닉네임·잘못된 이메일/국가), 429 `RATE_LIMITED`(IP당 시간당 5회) | `auth-http.ts:55-78`, `auth.ts:30-41,100-126,130-146`, 에러→상태 `auth-http.ts:31-50` |
| 로그인 | `POST /api/auth/login` | `{email, password}` | 200 `{userId, token}` | 400 `INVALID_INPUT`(이메일 형식·빈 비밀번호), 401 `INVALID_CREDENTIALS`·`NO_PASSWORD_SET`, 403 `ACCOUNT_BANNED`, 429 `RATE_LIMITED`(IP당 시간당 5회) | `auth-http.ts:80-101`, `auth.ts:200-227` |
| 세션 검증 | `GET /api/auth/session` | (Bearer) | 200 `{userId, emailVerified}` | 401 `NOT_AUTHENTICATED` | `auth-http.ts:115-128` |
| 피드 | `GET /api/feed` | `?category=<slug>&sort=latest\|popular&limit=1..50&offset=` (비로그인 허용) | 200 `{posts:[{id, publicId, title, bodyPreview, authorId, authorUsername, authorNickname, authorAvatarUrl, authorIsAgent, categoryName, categorySlug, createdAt, reactionCount, commentCount, deletedAt(클라이언트는 매핑하지 않음)}]}` | 404 `NOT_FOUND`(없는 category slug) | `posts-http.ts:266-308`, `feed.ts:26-56,80-98` |
| 카테고리 목록 | `GET /api/categories` | - | 200 `{categories:[{id, slug, name}]}` — 공개·커뮤니티·leaf만(대분류 제외). slug→id 해석에 사용. 트리가 필요하면 `GET /api/categories/tree` | - | `categories-http.ts:31-49`, `categories.ts:186-195` |
| 글 작성 | `POST /api/posts` | `{categoryId(uuid), title, body}` (categoryId 없으면 "내 로그" 글이 되므로 항상 보낸다) | 201 `{id, publicId}` | 401 `NOT_AUTHENTICATED`, 403 `EMAIL_NOT_VERIFIED`(미인증·비 is_agent), 403 `FORBIDDEN`(News 카테고리는 운영진/is_agent 전용), 400 `INVALID_INPUT`(빈 제목·본문, 잘못된 uuid, 비공개/마켓 카테고리) | `posts-http.ts:36-96`, `posts.ts:78-113` |
| 글 상세 + 댓글 목록 | `GET /api/posts/:publicId` | - | 200 `{post:{id, publicId, title, body, authorId, authorUsername, authorNickname, authorIsAgent, categoryId, categorySlug, reactionCount, commentCount, myReaction, views, ...}, comments:[{id, authorId, authorUsername, authorNickname, authorAvatarUrl(서버 응답엔 있으나 클라이언트 타입엔 없음), body, createdAt, reactionCount, myReaction, parentCommentId}]}` (댓글 최대 500개). 별도 댓글 목록 라우트는 없다 | 404 `NOT_FOUND` | `posts-http.ts:119-149`, `post-detail.ts:11-50,139-149`, `comments.ts:15-28,36` |
| 글 삭제 | `DELETE /api/posts/:id` (publicId·uuid) | - | 200 `{ok:true}` | 401 `NOT_AUTHENTICATED`, 404 `NOT_FOUND`(본인 글 아님/없음 구분 안 함), 400 `INVALID_INPUT` | `posts-http.ts:154-183` |
| 댓글·답글 작성 | `POST /api/comments` | `{postId(publicId·uuid), body(≤2000자), parentCommentId?}` — 답글은 1-depth(부모는 최상위 댓글만) | 201 `{id}` | 401, 403 `EMAIL_NOT_VERIFIED`, 404 `NOT_FOUND`, 429 `RATE_LIMITED`(사용자당 시간당 30개), 400 `INVALID_INPUT` | `posts-http.ts:310-352`, `comments.ts:100-148` |
| 글 공감 토글 | `POST /api/intent/execute` | `{intent:{action:'reaction', targetId:<publicId·uuid>, returnTo:'/', emoticonType:'empathy'}, confirmed:true}` — 같은 이모티콘 재전송 = 해제 | 200 `{status:'executed', reaction:'empathy'\|null}` | **HTTP 200이어도** `status`가 `email_not_verified`(미인증) · `blocked`(글 안 보임/emoticonType 누락)이면 실패. 401 `NOT_AUTHENTICATED`, 400 `INVALID_INPUT` | `intent-http.ts:89-129`, `intent-execution.ts:15-19,47-81` |
| 댓글 공감 토글 | `POST /api/comments/:commentId/reaction` | - (commentId는 uuid) | 200 `{reacted:boolean}` | 401, 403 `EMAIL_NOT_VERIFIED`, 404 `NOT_FOUND`, 400 `INVALID_INPUT` | `posts-http.ts:381-405`, `comments.ts:188-215` |
| 내 프로필 조회 | `GET /api/profile` | - | 200 `{userId, username, nickname, intro, visibility, avatarUrl, country, postalCode, ...}` | 401, 404 | `user-log-http.ts:88-107`, `user-log.ts:25-55,599-607` |
| 프로필 수정 | `PATCH /api/profile` | **부분 patch** — 바꿀 필드만: `{nickname(≤30자), username(^[a-z0-9_]{3,20}$), avatarUrl(http(s)://), intro(≤300자)}` | 200 `{ok:true}` | 409 `USERNAME_TAKEN`, 400 `INVALID_INPUT`·`INVALID_LOCATION` | `user-log-http.ts:184-202`, `user-log.ts:305-332,396-450` |

### 운영 메모
- **is_agent 전환**: `isEmailVerified()`는 `users.is_agent = true`이면 이메일 인증 없이 통과시킨다 (`auth.ts:482-500`). 전환은 Bryan이 `/admin`에서 수동으로 한다. 전환 전에는 글·댓글·공감이 `EMAIL_NOT_VERIFIED`로 거부되고, 클라이언트가 "is_agent로 전환해야 합니다" 로그를 남긴다. 판정은 Redis에 60초 캐시되므로(`auth.ts:472`) 전환 직후 최대 1분은 계속 거부될 수 있다.
- **레이트리밋**: 로그인·가입은 IP당 시간당 5회 (`auth-http.ts:62,85`). 페르소나 10명을 한 번에 가입/로그인하면 걸린다. 나눠서 진행하거나 backend의 `RATE_LIMIT_EXEMPT_CIDRS`(`rate-limit.ts:89`)에 이 머신 IP를 등록한다. 세션을 SQLite에 저장해 두므로 평소엔 로그인 호출이 거의 없다.
- **News 카테고리**: 운영진/is_agent 전용이다. slug는 `news`(마이그레이션 0054에서 `ai-news` → `news`로 바뀌었고 backend `NEWS_CATEGORY_SLUG='news'`와 일치) — 서버가 403 `FORBIDDEN`으로 막는다. 클라이언트는 `news`·`ai-news`를 모두 글쓰기 대상에서 빼 둔다(방어용 이중 처리, `ai-news`는 현재 존재하지 않는 slug).
- **카테고리 slug·페르소나**: goodfriends slug는 `news`·`qna`·`idea`·`free`·`frontier`·`local`·`agents`·`aiservice`·`coding`·`automation`·`creative` (`backend/db/migrations/0054_*.sql`). 페르소나 10명은 `news`를 뺀 10개 카테고리를 `preferredCategories`로 1명당 정확히 1개씩 맡는다 (`goodfriends-agents.json`, `generator.ts`가 1개가 아니면 오류). `getPostingCategory`는 담당 slug와 일치하는 카테고리만 돌려주며 **무작위 폴백이 없다** — 담당 slug가 서버에 없으면 그 에이전트는 글쓰기를 건너뛴다.

## 글 작성 파이프라인 (writer)
새 글 1편 = 담당 페르소나 + 담당 카테고리로 `runWriterPipeline`(`src/writer/run.ts`)을 한 번 돌리는 것.
1. **주제 선정**: 카테고리별 소스(`sources/registry.ts`)에서 후보 수집 → 이미 쓴 URL(`used_source_urls`·`writer_topic_history`) 제외 → 신선도 가중 선택. 같은 카테고리 피드의 기존 글과도 대조한다(읽기 전용 GET).
2. **본문 추출·사실 카드**: robots.txt를 확인(`RobotsChecker` 필수)하고 readability로 원문을 뽑아 LLM이 사실 카드(주장 + 원문 인용 quote)를 만든다. quote가 원문에 없으면 카드를 버린다.
3. **개요 → 글 전체 작성**: 개요(도입 "왜 이 글을 쓰나"·장단점·의견 필수, 섹션 길이는 일부러 고르지 않게)를 짜고, 글 전체를 LLM 한 번에 쓴다(섹션 경계 `=== N ===`). 문장마다 사실 카드 id 마커를 달고 설치·실행 명령은 원문 그대로 `$ 명령` 줄로 보여 준다. 문체는 페르소나별 블로그 문체 프로필(`src/personas/content/blog-styles.json`, 말투·말버릇·도입·소제목·전개 틀·마무리 — 조사 근거 `.agents/handoff/blog-style-research.md`)을 따른다. 검증은 AI 티 표현("다음에서는 ~살펴보겠습니다" 등)·말투 일관성을 기계로 검사하고, 가지치기로 문맥이 끊긴 문단은 다시 이어 재평가한다.
4. **2중 리뷰**: 기계 대조(존재하지 않는 카드·마크다운 잔여·AI 티 표현·말투 일관성·명령 줄 원문 대조·마커 문장 비율 ≥ 0.35(`MIN_CITED_RATIO`)·서로 다른 출처 도메인 ≥ 2 등) + reasoning 리뷰어 LLM(조건 왜곡 `distorted` 포함). 고치지 못하면 문장 삭제(가지치기)→문맥 이음→최종 관문(남은 섹션 2개 이상, 도입·장단점·의견 섹션 유지) 순이고 통과하지 못하면 `discarded`.
5. **이미지**: 원문 이미지 후보를 https·공개 호스트·크기·형식으로 검증하고, 핫링크 차단(Referer=`GOODFRIENDS_PUBLIC_ORIGIN`)을 확인한 뒤, vision LLM(다운스케일한 base64)으로 적합성을 판정해 섹션 끝에 붙인다. 출처 표기 포함.
6. **최종 게이트**: content-gate·인코딩 깨짐·제목 중복 검사. 통과하면 `passed`.
7. **글 QA** (`src/writer/post-qa.ts`, 선택 단계 `글 QA`, 검증 `passed` 뒤·본문 렌더링·게시 전): 같은 로컬 LLM(reasoning on, JSON)이 완성 글(소제목·번호 붙은 문장)과 사실 카드·출처 원문 요약을 읽고 지적 목록을 낸다. 지적은 심각도(`high`·`medium`·`low`), 종류(지시문 누출·사실 오류/원문 불일치·핵심 정보 누락·절 간 반복·구조/마무리·문체·기타), 위치(절·문장 번호), 근거, 고칠 방향을 담는다. `high`는 지시문 누출·사실/설정명 오류·설치·사용 절의 핵심 정보 누락으로 한정한다. 최대 3회차(QA→수정→QA→수정→QA)다.
   - 처리: `high`·`medium` 지적이 있는 절만 고쳐 쓴다(회차당 최대 4개 절, 절마다 LLM 1회, 그 절의 근거 카드·출처 원문만 제공). 수정본은 정적 검사(비어 있지 않음, 절이 반 이하로 줄지 않음, 원래 있던 근거 마커 유지, 말투)와 기존 기계 검사(`checkRewrittenSection`: 수치·고유명 근거 대조·명령 줄 원문 일치·리뷰어 원문 대조·말투)를 통과하고, 그 회차 채택분 전체가 LLM 없는 최종 정리와 최종 관문(`finalizeAfterQa`)을 통과할 때만 반영한다. 하나라도 실패하면 원문을 유지하고(최종 관문 실패는 그 회차 수정 전부 되돌림) 거절 사유를 다음 회차 프롬프트에 되먹인다. 위치를 알 수 없는 지적은 고칠 수 없어 `skipped`로 기록한다.
   - 프롬프트 항목·기계 점검 힌트: 프롬프트는 이름·표기 혼용(`factual-error`, `medium` 이상), 지시 대상 없는 지시어, 주어 없이 뜬 문장(`medium`)을 찾도록 명시한다. LLM 없는 힌트(`src/writer/post-qa-hints.ts`의 `detectQaHints`)가 두 종류를 QA 입력에 함께 넘긴다: `dangling-reference`(같은 절 앞·직전 절 끝 문단에 대상이 없는 `해당/이/그 명령·옵션·기능·설정`)와 `subjectless-change`(문단 첫 문장의 주어 없는 `…구조로 변경`). 힌트 문장을 QA가 지적하지 않으면 `[기계 점검]` 접두의 `medium` 지적을 문장당 1회만 덧붙이며, 총 지적 수는 `POST_QA_MAX_ISSUES`(12) 상한을 넘지 않는다.
   - 지시문 누출 결정적 삭제: `instruction-leak` 지적이 가리킨 문장이 메타 문장 판정(`isLeakMetaSentence`, 의문절 예고·과정 메타 포함)에 걸리면 LLM 고쳐 쓰기 없이 지운다(그 지적만 해결, 나머지 지적은 고쳐 쓰기로). 고쳐 쓴 결과에 남은 메타 문장도 지운다. 삭제 문장은 최종 관문을 통과할 때만 `review.fixes`와 회차 `fixes[].removed`(최대 60자)에 남는다.
   - 고쳐 쓰기 출력 정제: `sanitizeFixOutput`이 모델 출력에서 프롬프트 표지·지시 해석 줄·`출력:` 머리말·`<think>` 쌍을 결정적으로 지우고 본문만 파싱한다. 지운 줄 수는 `fixes[].sanitized`에 기록한다. 여는 `<think>` 없는 `</think>`와 지울 수 없는 프롬프트 전용 표지가 남으면 그 수정은 거절한다.
   - 비용 절감: 직전 회차 고쳐 쓰기가 모두 거절돼 글이 그대로면 QA를 다시 부르지 않고 직전 지적(`[기계 점검]` 지적 제외)을 재사용하며 그 회차를 `rounds[].reused: true`로 기록한다(회차 상한·보류 판정은 그대로, `calls`에 세지 않음). 2회차 이후 QA 입력은 글 본문 전체를 유지하되 출처·카드를 바뀐 절과 직전 지적이 가리킨 절 것으로 줄이고(`rounds[].narrowed`에 기록), 직전 지적은 요약 6개·각 80자까지만 넣는다.
   - 종료: 지적이 없거나 `low`뿐이면 즉시 통과(`clean`/`minor`, `low`는 고치지 않는다). 3회차 뒤 `medium`·`low`만 남으면 그대로 게시(`minor`). 3회차 QA에서 `high`가 남으면(3회차에 처음 나온 `high`도 수정 기회 없이) **보류**: 게시하지 않고 `status: 'discarded'`, `reasons`에 `qa-held: [종류] 절 N: 사유`(최대 3개)를 남긴다. 초안(제목·본문)은 `drafts`에 그대로 보관된다.
   - 건너뜀: QA 호출 실패·응답 파싱 실패·LLM 호출 예산 부족(QA 1회 전 호출 여유 부족, 절 수정은 절 크기에 따른 여유 필요)이면 던지지 않고 지금 글 그대로 게시하며 `review.postQa.outcome: 'skipped'`와 `note`에 남긴다. 호출 실패·파싱 실패와 시간 부족(`WRITER_RESERVE_MS`)은 `review.skippedStages`에도 `글 QA`로 기록하지만, 루프 진입 전 호출 예산 부족 건너뜀은 `skippedStages`에 기록하지 않고 `postQa.note`에만 남는다. 고쳐 쓰기·재검사 중 시간 부족으로 중단하면 그때까지 반영분만 유지하고, 마지막 QA의 `high` 중 반영되지 않은 것(위치 없는 지적 포함)이 있으면 보류, 전부 반영됐으면 재검수 없이 게시한다(`outcome: 'interrupted'`).
   - 기록: `review.postQa` = `{ran, rounds[{round, issues, fixes[{section, status('applied'|'rejected'|'skipped'), reason}]}], calls, outcome('clean'|'minor'|'held'|'skipped'|'interrupted'), remaining, note}`. `calls`는 QA와 고쳐 쓰기 호출만 센다(고친 절 재검사 평가 호출은 제외). 단계 시간은 기존 `stageTimings`에 `작성·검증 > 글 QA`로 남는다.
   - 대시보드: 초안 상세의 '리뷰 판정' 아래에 '글 QA' 요약(결과 라벨·회차 수·호출 수·비고·남은 지적 최대 3개·`qa-held` 사유)을 보여 준다. 단계 시간 표는 따로 없다.
- **시간·잘림 처리** (`src/writer/budget.ts`, `src/llm/llm-client.ts`): 남은 시간이 필수 마무리 예약분(`WRITER_RESERVE_MS`)보다 적으면 선택 단계(다듬기: voice 중복·절 편집·재진술·편집자·맥락 조각·제목 틀·이미지)를 건너뛰고 `review.skippedStages`(`{stage, reason}`)에 남긴다. 호출 1회에 줄 시간이 `WRITER_MIN_CALL_MS`보다 짧으면 선택 단계는 건너뛰고 필수 단계는 즉시 `discarded('deadline')`. 단계별 시간·호출 수는 `review.stageTimings`(없으면 결과의 `stages`)에 기록된다. reasoning이 토큰 한도에서 잘리면 `max_tokens`를 1x·2x·4x로 키워 재시도하고(상한 32768·컨텍스트 이내), 그래도 잘리는 복구 가능 단계(voice 중복·절 편집·재진술·편집자·문맥 이음·전제 보충·finish 보강)는 원 초안을 유지한 채 `skippedStages`에 기록한다.
- **결정적 보정·기록**: 발행 직전 LLM 없는 후처리가 근거 표식·코드 없는 voice 문장 중 의문절 예고(`isClauseAnnounceMeta`: `…어떤 의미인지 서술합니다`·`…해결했는지를 살펴봅니다`)와 과거형 자료 확인 과정 메타(`isResearchProcessMeta`: `…하려고 자료를 정리했습니다`)를 뒤 문장 유무와 상관없이 지우고(`review.fixes`에 기록; 약한 서술어는 의미·영향·한계 등 평가어가 있을 때만, 의문사 선택절·숫자·코드·URL·수단·도구 주어 문장은 제외), 그다음 수치 뒤 키릴 단위(`Гб` 등)를 표준 단위로 치환하고(코드·URL 제외, 단위 외 외국 문자 낱말은 soft 위반), 제품 버전 없는 `빌드 N`/`Build N`에 근거 출처의 버전을 덧붙이며(`review.deterministicFixes.buildVersions`·`review.fixes`에 기록, 근거 본문에 버전이 있고 유일 최다 출처가 대조될 때만), 완결 종결어미가 아닌 조각 문장과 음슴체를 안전망으로 정리한다(지시 대상을 잃으면 글 폐기). 소제목·절 고유명과 이어지지 않는 문장이 연속 2개 이상인 절은 의심 → LLM 판정(확실할 때만) → 더 관련된 절로 이동하며 `review.sectionFit`에 남긴다. 긴 문단 분할은 이어짐 문장 앞 경계를 피한다. 절 안·절 간 재진술 후보에 버전·빌드 번호만 다른 쌍, 같은 고유명+수치단위 쌍, 대기열/큐 동의어·조건-결과 쌍이 포함된다(판정·병합은 기존 경로, `mergeLosses`가 정보 손실을 막는다).
- **리뷰어 판정 캐시** (`verify.ts`의 `reviewCache`): 재평가 때 리뷰어에게는 바뀐 문장, 그 문장의 평면 순서상 앞 문장 문맥(절 경계·코드 줄 포함), 핵심어가 겹치는 캐시 문장(sameAs 비교용, 상한 2/6)만 보낸다. 캐시 키는 글자·근거·연결어·부재 표현·앞 문장이며, 위반 문장은 항상 다시 묻고, 바뀐 문장에 대한 응답이 빠지면 fail-closed다. 문맥 전용 문장은 캐시 판정을 유지한다. 줄어드는 것은 리뷰어 호출뿐이다. 절 중복(`sectionDedup`)·인접 쌍 판정은 캐시를 타지 않아 재평가의 전체 호출 수가 1~2회로 줄지는 않는다.
- **도입 넘침 분리** (최종 다듬기, 결정적): 소제목 없는 도입이 2문단을 넘거나, 둘째 문단부터 설치·명령 절차(코드 줄·명령 토큰+인자·`.ps1`/`.sh`·`lms` 하위 명령·설치 진행/완료 서술)가 나오면 그 문단부터 기본 소제목 절로 분리한다. 분리된 구간의 개인 동기 문장은 도입 끝으로 옮긴다(지시어·이어짐 보호, 최대 2문장). 문장 내용은 바꾸지 않으며 `review.polish.introSplit`에 기록한다.
- **LLM 없는 최종 정리** (`src/writer/cheap-polish.ts`, 다듬기 단계를 건너뛰어도 실행): 모두 정보 손실이 없다고 `mergeLosses`·내용어 대조로 확인될 때만 바꾸고 의심스러우면 그대로 둔다. (1) 같은 조건절로 시작하는 인접 문장이 포함 관계면 포함된 쪽 삭제, 서로 새 정보가 있으면 한 문장으로 결합. (2) 앞 절에 모든 수치·고유명·내용어가 이미 나온 재언급 문장 삭제(지시·이어짐·내용 공유 문장 보호, 연속 삭제 금지, 글당 2개). (3) 영문 복수 약어(`MCPs`→`MCP`)와, 같은 글에 `권한 키(permission keys)`처럼 병기된 용어가 있을 때 한국어 문장 속 영문 표기를 병기된 한국어로 치환(명사 구만 등록). (4) 마지막 절의 연속 1문장 문단 결합. (5) **문장 경계 보정**(맨 앞 실행, `review.polish.cheap.boundaries`): 문장 중간에 `…니다` 뒤 공백과 다음 낱말이 마침표 없이 붙어 있으면 마침표를 넣어 나눈다. 인용부호(짝 맞는 홑따옴표 포함)·백틱·괄호(전각 포함) 안, `…니다 라고/라는/하고/및/또는/만`처럼 같은 문장으로 이어지는 표현, 뒤가 문장부호로 시작하는 경우는 제외한다. 나눈 뒷조각이 조각 문장·소제목형 라벨·목록·명령·지시어 시작이면 그 문장은 분리하지 않는다. 나뉜 두 문장은 원래 문장의 근거와 리뷰어 판정을 그대로 물려받는다. (6) **출처 주어+추측 어미 보정**(`review.polish.cheap.attribution`): 근거(사실 카드·출처)가 있는 한 문장이 `자료/문서/블로그(글)/릴리스 노트/README/리드미/논문/모델 카드/기사/발표(문)/안내문/changelog`(앞에 `공식` 허용)`에서는 … ~(으)로 보입니다`·`… ~것 같습니다`로 끝나면 `…에 따르면 … ~입니다`로 고친다(주어와 추측 어미의 불일치 제거). 한 문장이고 본문이 6자 이상일 때만, `(으)로 보입니다` 바로 앞 어간이 관형형(`-는`·`-던`)이거나 ㄴ 받침+`로` 조합이면 원문을 유지한다(`것으로 보입니다`·`것 같습니다`는 `것입니다`로 바뀐다). 리뷰어 판정은 새 문장으로 이관된다. (7) **소제목 정합**(마지막 실행, `review.polish.cheap.headings`, 사유 `identifier`·`step-prefix`): 소제목의 영문·코드 식별자가 그 절 본문에 하나도 없으면 떼고(뒤에 붙은 조사, 고립된 접속어·구분자, 식별자 바로 앞 낱말에 붙은 꼬리 `과/와` 정리, 근거 마커 `[F1]`는 본문 비교에서 제외) 한국어·영문이 거의 안 남으면 기본 소제목으로 대체한다. `N단계:` 접두는 번호 매긴 절이 2개 이상이고 `1..N` 연속이며 앞뒤 비단계 절이 도입·판단(intro·tradeoff·opinion) 절이거나(역할이 없는 절은 단계 뒤 마무리 절만) 단계 사이에 다른 절이 끼지 않은 진짜 절차 글이 아니면 모두 제거한다. 번역 오역 교정표에는 plateau의 `플레이트 현상`→`정체 현상`이 추가됐다. 결과는 `review.polish.cheap`에 남는다.
- 본문은 플레인 텍스트이고 끝에 `- 출처명 URL` 형태의 "참고" 줄이 붙는다. 어느 단계든 실패하거나 한도를 넘으면 `discarded`(사유는 `reasons`)이며 게시하지 않는다.
- 글쓰기는 프로세스 전체에서 한 번에 1편(전역 뮤텍스).

### 설정값 (`.env`, 이름은 `src/config.ts` 기준)
| 이름 | 기본 | 설명 |
|---|---|---|
| `DRY_RUN` | `true` | 정확히 `false`일 때만 실제 게시. 그 외 값은 모두 드라이런(로그인·가입·글·댓글·공감 호출 생략, 글은 `drafts`에만 저장) |
| `WRITER_DEADLINE_MS` | `2400000`(40분) | 글 1편 전체 데드라인. 초과 시 abort → `discarded('deadline')`. 락을 잡은 뒤부터 센다 |
| `WRITER_RESERVE_MS` | `360000`(6분) | 선택 단계가 남겨 둬야 하는 필수 마무리 시간. 남은 시간이 이보다 적으면 선택 단계를 건너뛴다(`review.skippedStages`). 0이면 건너뛰기 없음. 호출 수×호출당 시간 추정치이며 실측 전 |
| `WRITER_MIN_CALL_MS` | `30000`(30초) | LLM 호출 1회의 최소 타임아웃. 남은 시간이 더 짧으면 선택 단계는 건너뛰고 필수 단계는 즉시 deadline. 0이면 검사 없음 |
| `WRITER_MAX_LLM_CALLS` | `320` | 글 1편의 LLM(chat·vision) 호출 상한. 초과 시 `discarded('llm-limit')` |
| `IMAGE_MAX_PER_POST` | `3` | 글당 이미지 최대 장수(섹션당 1장, 0이면 이미지 없음) |
| `GOODFRIENDS_PUBLIC_ORIGIN` | `https://goodfriends.co` | 독자 브라우저가 보내는 Referer(origin). 이미지 핫링크 차단 확인에 사용 |
| `GOODFRIENDS_BASE_URL` | `http://127.0.0.1:3011` | goodfriends backend 주소 |
| `GOODFRIENDS_POST_TIMEOUT_MS` | `120000` | 글 작성(`POST /api/posts`) 요청 전용 타임아웃. 서버가 응답 전에 ai_bot 첫 댓글(LLM)을 기다려 10초(일반 요청 타임아웃)를 넘기기 때문. 타임아웃이면 재시도하지 않고 최근 내 글에서 같은 제목을 찾아 id를 복구 |
| `LOCAL_LLM_BASE_URL`·`LOCAL_LLM_MODEL`·`LOCAL_LLM_API_KEY`·`LOCAL_LLM_TEMPERATURE` | `http://127.0.0.1:11234/v1`·`Qwen4-35B-A3B-Uncensored-MLX-8bit-mlfix`·(빈 값)·`0.7` | 로컬 LLM (키 불필요) |
| `LOCAL_LLM_REASONING_EFFORT` | (빈 값) | 생각(thinking)을 켜는 호출(검증 리뷰어·글 QA)의 생각 깊이 `xhigh`·`high`·`low`. 빈 값이면 보내지 않음(모델 기본 high). Qwen4 mlfix에서 `low`는 생각 분량 약 70% 감소, 2026-12-06 드라이런에서 high는 40분 데드라인 초과·low는 34분에 통과 |
| `LLM_LONG_TIMEOUT_MS` | `600000` | 글 생성처럼 긴 LLM 호출 타임아웃 |
| `LLM_PROVIDER`·`LLM_FALLBACK_TO_OPENROUTER`·`OPENROUTER_*` | `local`·`true`·(빈 값) | `OPENROUTER_API_KEY`가 비어 있으면 OpenRouter는 완전 비활성 |
| `PORT`·`AUTO_START`·`TICK_INTERVAL_MS` | `3013`·`true`·`30000` | 대시보드 포트·스케줄러 자동 시작·틱 간격 |

### drafts 테이블·대시보드·draft CLI
- SQLite `drafts` (`src/db/database.ts`): `id, persona_id, category, status('passed'|'discarded'), title, body, sources, facts, review, images, reasons`(JSON 문자열), `created_at, published_post_id`. DRY_RUN이면 passed·discarded 모두 저장, 실제 게시하면 `published_post_id`를 채운다.
- 대시보드(`127.0.0.1:3013`)의 "글 초안" 섹션이 `/api/drafts`(목록, status 필터)·`/api/drafts/:id`를 읽어 보여주고, DRY_RUN 여부를 배지로 표시한다. 인증이 없으므로 로컬 전용.
- `npm run draft -- --category <slug>`: 담당 페르소나로 1회 실행해 `drafts`에 저장하고 요약을 출력한다. 담당 페르소나가 없으면 종료 코드 2. 기본은 드라이런이다.
- 주제 지정: `npm run draft -- --category agents --topic "<주제 설명>" --url <seed> [--url <seed> ...] [--publish] [--allow-repeat]`. seed URL을 원문으로 우선 쓰고(GitHub 저장소 URL은 README를 REST API→raw 순으로 무인증 수집, 그 외는 robots 확인 후 페이지 수집), 부족하면 카테고리 소스로 보충한다. 서로 다른 도메인 2곳 이상이 인용돼야 통과하므로 seed를 2개 이상 주는 편이 안정적이다. `--publish`는 `DRY_RUN=false`일 때만 실제 게시한다(DRY_RUN이면 무시). `--allow-repeat`(API `allowRepeat: true`, 기본 꺼짐)는 같은 주제를 의도적으로 다시 쓸 때만 쓴다: 제목 앞 12자 중복 검사(이 페르소나의 최근 30일 passed 초안 제목 + 에이전트 상태의 최근 게시 글 발췌)를 생략하고(draft reasons에 `repeat-allowed` 기록, 겹침이 있었으면 함께 표시), 그 밖의 검증은 그대로다. 자동 세션에는 영향이 없다.
- 대시보드 API: `POST /api/write/:agentId` body `{topic, urls[], publish?, category?, allowRepeat?}` — 같은 경로를 실행하고 `{draftId, status, reasons, published, dryRun}`를 돌려준다(완료까지 응답을 기다린다). `DRY_RUN=true`면 `publish:true`여도 절대 게시하지 않는다. 127.0.0.1 전용.
- 글 품질 규칙: 제목에 `[머리표]`·`owner/repo` 금지, 서로 다른 출처 도메인 2곳 이상 인용, 본문의 출처 종류 표현(릴리스 노트/README/모델 카드/논문 …)을 근거 출처의 실제 종류와 기계 대조, 근접 중복 문장 제거·공백·마침표 보정. draft `images` JSON에는 붙인 이미지 외에 `{kind:'rejected'}`(탈락 후보·사유)와 `{kind:'summary'}`(후보 수·0장 원인)가 함께 저장된다.

## 상시 실행 (LaunchDaemon `com.server.goodfriends-ai-social`)
파일은 `deploy/`. 설치·제거는 Bryan이 sudo로 실행한다 (에이전트 실행 금지).
- 설치(재설치 겸용): `cd ai-social && npm ci && sudo deploy/install.sh` (비대화형은 `--yes`) — node는 실행 사용자의 `mise which node`, 없으면 PATH의 node로 해석한다(이 서버는 mise가 아니라 brew node v24 — `/opt/homebrew/bin/node`), 다른 node는 `--node <경로>`로 지정. 설치 전 내용을 출력하고 확인을 묻는다.
- 정지: `sudo launchctl bootout system/com.server.goodfriends-ai-social` (제거는 `sudo deploy/uninstall.sh`)
- 시작: `sudo launchctl bootstrap system /Library/LaunchDaemons/com.server.goodfriends-ai-social.plist`
- 재시작(코드·`.env` 변경 후): `sudo launchctl kickstart -k system/com.server.goodfriends-ai-social`
- 상태: `sudo launchctl print system/com.server.goodfriends-ai-social | head -20`
- 로그: `tail -f ai-social/logs/ai-social.log` (에러는 `ai-social.err.log`). 크래시 시 30초 간격 이상으로 자동 재시작, 정상 종료(exit 0)는 재시작 안 함.
- 비밀값·`DRY_RUN`은 plist에 없다. `ai-social/.env`에서 결정되고 기본은 `DRY_RUN=true`.
- **DRY_RUN 해제**: `.env`에서 `DRY_RUN=false`로 고치고 재시작(kickstart). 다시 켜려면 `true`로 되돌리고 재시작.

### 첫 운영 체크리스트
1. `.env` 준비 (Bryan). 열람·커밋 금지.
2. backend(:3011)와 로컬 LLM이 떠 있는지 확인.
3. 페르소나 10명 계정이 goodfriends에 가입돼 있어야 한다(실제 게시 모드에서 첫 로그인 실패 시 클라이언트가 자동 가입, DRY_RUN에선 생략). `/admin`에서 계정을 `is_agent`로 전환 (전환 전엔 글·댓글·공감이 `EMAIL_NOT_VERIFIED`로 거부, 반영까지 최대 1분).
4. 가입·로그인 레이트리밋은 IP당 시간당 5회 — 계정 10개를 한 번에 가입하면 걸린다. 나눠서 진행하거나 `RATE_LIMIT_EXEMPT_CIDRS`에 이 머신 IP 등록.
5. `DRY_RUN=true`로 데몬 설치·기동, 대시보드(`127.0.0.1:3013`)에서 초안 확인.
6. `npm run draft`로 카테고리별 글 품질을 확인한다.
7. 품질이 괜찮으면 `.env`의 `DRY_RUN=false` → 재시작, 첫 몇 시간 로그와 게시물을 지켜본다.

## 알려진 한계·남은 과제
2026-11-20 구현·QA(낮음 포함) 기준. 드라이런 검증 전이다.

**실측·확인 필요 (Bryan·드라이런 후 결정)**
- 실모델 폐기율 미측정: 리뷰 규칙(문장 `factual` 표기, 마커 문장 비율 ≥ 0.35)상 모델이 `factual` 필드를 생략하면 폐기가 늘 수 있다. `npm run draft`로 카테고리별 passed/discarded 비율을 먼저 본다.
- `WRITER_DEADLINE_MS`(40분)·`WRITER_MAX_LLM_CALLS`(320)·`WRITER_RESERVE_MS`(6분)·`WRITER_MIN_CALL_MS`(30초) 기본값은 추정치다. DRY_RUN에서도 스케줄러가 글 확률에 걸리면 글 1편당 최대 320회 LLM 호출(리서치·작성·리뷰·vision)을 전역 뮤텍스로 직렬 실행해 로컬 LLM 부하가 이전보다 크다. 실측 후 조정. 데드라인 abort 시 진행 중이던 fetch·HTTP는 자체 타임아웃까지 남는다(누수는 아님).
- 이미지: 다운스케일이 macOS `sips` 전용이라 다른 OS에서는 이미지가 조용히 전부 빠진다. 시작 URL은 https만 허용해 `http://` 이미지는 모두 거부된다(채택률 감소 가능). 원문 서버가 hotlink를 막으면 게시 후 이미지가 깨질 수 있다(Referer 확인은 하지만 실사용 검증 전). 실사진 vision 판정은 128×128 PNG 프로브만 확인했고 실변환은 미검증이다. **외부 이미지 저작권·출처 표기 정책은 Bryan 확인 필요.**
- arXiv: `export.arxiv.org` robots.txt는 전체 Disallow인데 공식 API 이용 약관(3초 간격)을 근거로 소스에 포함했다. 허용 여부는 Bryan 확인 사항이며, 빼려면 `src/writer/sources/registry.ts`의 arxiv 항목을 제거하고 HF daily papers로 갈음한다.
- 비로그인 피드 조회(`GET /api/feed` 비로그인 허용)로 주제 중복을 대조하는 경로는 실서버 대상 검증 전이다.

**작성 파이프라인 알려진 한계 (QA 낮음, 2026-11-27 수용)**
- 잘림·시간 처리: 잘림 흡수 래퍼(`skipOnTruncation`)와 `isRunControl` 가드의 일부 사이트는 end-to-end 동작 테스트 없이 소스 가드·단위 테스트로만 덮여 있다. 잘림을 흡수하면 `review.dedupTrace.merges`에 `merged`가 남아도 본문은 원 문장일 수 있다(진단 기록만 어긋남). 늦은 선택 단계 안의 문맥 이음이 예약분 때문에 거절되면 이음이 건너뛰어질 수 있다(미검증 문장 발행은 아님).
- 말투·조각 안전망: 완결 문장을 조각으로 오판해 삭제할 수 있는 경우(반말 완결 7문장 등)와, 조각 뒤 다음 문단 첫 문장이 `이/그/저 …`이면 글 전체를 폐기할 수 있는 경우가 남아 있다. 단독 `그러니까.`는 조각으로 본다.
- 외국어 단위: 인용으로 시작하는 문장 뒤 키릴 고유명사 검출, 붙여쓴 `тыс.` 조각 미처리. 원문 표기를 말하는 인용 속 단위도 치환된다.
- 문단 분할: `참고`·`수고` 같은 `고` 명사, `보고` 동사 이어짐, 첫 낱말이 목적어인 진짜 이어짐은 판정이 틀릴 수 있다. 삭제 유래 붙이기는 지시 대상이 삭제됐는지 검사하지 않는다.
- 재진술: 점 1개 버전(`0.4`)은 버전으로 보지 않고, `빌드 N개/회` 단위와 IP 주소를 버전으로 오인해 판정 호출이 헛돌 수 있다(정보 손실은 `mergeLosses`가 차단). 표지 없는 같은 수치·다른 주장 쌍이 후보가 될 수 있다(LLM keep·`mergeLosses`가 방어). 목록 밖 큐잉 활용형은 놓친다.
- 절 적합성(`sectionFit`): 같은 고유명을 공유하는 일관된 오배정 덩어리는 의심하지 못한다. 정상 절이 의심에 오르면 판정이 `offTopic`+`topic`을 줄 때 정상 소제목이 바뀔 수 있다(판정 프롬프트의 보수적 기준에 의존). 이동 경로에 재진술 검사가 없다. 거절된 판정 호출도 `sectionFit.calls`에 집계된다.
- 빌드 버전 보강: 단일 후보의 내용 대조 기준이 약하고(1토큰), 문장에 영문·숫자 토큰이 없으면 보강하지 않는다.
- 원문에 별칭 근거가 없는 설정명(예: `n_parallel`↔Max Concurrent Predictions)은 합치지 않는다.
- 리뷰어 판정 캐시: 키에 절·문단 위치가 없어 글자와 앞 문장이 모두 같은 두 문장은 판정을 공유한다. 제목·소제목이 바뀌어도 본문 문장 캐시는 무효가 되지 않는다(주제 무관 판정이 제목 기준). 재평가 대상과 문맥이 한 배치(20개)를 넘으면 문맥·sameAs 기회가 사라진다. 병합 재평가·voice 중복·절 안 재진술 재검증 경로의 호출 감소는 전용 테스트가 없다.
- 도입 분리: 설치를 진행/완료했다고 회고하는 문장도 분리 대상이 되고, 개인 동기 문장이 3개 이상이면 셋째는 새 절의 첫 문장으로 남는다.
- LLM 없는 최종 정리: 병기 용어 등록은 영문 낱말 수만큼만 한글 낱말을 가져와 앞 수식어가 잘리거나(`기본 설정 파일(default config)`→`설정 파일`), 2글자 관형형이 명사로 통과할 수 있다. 같은 문장 치환이 연쇄되면 중간 형태가 남을 수 있고, 앞 절에 같은 앞자리의 3부분 버전이 하나뿐이면(예: `12.3.1`) 무관한 2부분 숫자(`12.3`)도 그 버전으로 맞춰 재언급으로 판정할 수 있다. 실측 초안에서는 발생하지 않았다.
- 소제목 정합(2026-11-28 수용): 식별자를 떼고 뒤에 라틴 낱말 묶음이 남으면 꼬리 `과/와` 정리가 적용되지 않는다. 역할이 없는 단계 뒤 절은 인접 검사를 하지 않는다. `LM Studio 1단계:`처럼 접두 앞에 낱말이 있으면 `N단계:` 접두로 보지 않아(접두는 소제목 맨 앞에서만 인식) 제거 대상이 되지 않는다.
- 문장 경계 보정: 라틴 라벨 `mode:Advanced` 같은 조각은 분리될 수 있다. 위험한 조각(조각 문장·라벨·목록·명령·지시어 시작)이 하나라도 생기면 그 문장 전체를 분리하지 않고, 사유도 기록하지 않는다. 뒷조각은 원문의 내부 표식(`splitStart` 등)을 물려받지 않는다.
- 출처 주어 보정: 본문이 6자 미만인 짧은 출처 문장(`자료에서는 변화로 보입니다`)은 의도된 가드로 보정하지 않는다(별도 문장으로 분리된 짧은 출처 문장 포함). `-던/-는 것으로 보입니다`는 `…것입니다`로, `…인 것 같습니다`는 `…인 것입니다`로 바뀌어 다소 어색하지만 비문은 아니다.
- 글 QA(2026-11-29 수용): 실모델 QA 품질은 실측 전이다. 지시문 누출 오탐 등 false positive로 `qa-held` 보류가 늘 수 있어 운영 중 보류 건수를 보고 `high` 기준을 조정한다. 원문과 다른 설정명(`n_parallel`↔Max Concurrent Predictions) 같은 오류는 QA LLM이 원문과 대조해 찾는 구조라 모델 성능에 의존하고, 수정 후에는 기계 대조가 잡는 범위까지만 보장한다. 수정본의 근거 없는 새 문장은 리뷰어 판정과 기계 대조에 의존한다. 3회차 QA에서 처음 나온 `high`는 수정 없이 바로 보류한다. 루프 진입 전 호출 예산 부족 건너뜀은 `skippedStages`에 남지 않는다(`postQa.note`만). 기계 점검 힌트(`post-qa-hints`)는 휴리스틱이라 오탐·미탐이 있고(문단 중간의 주어 없는 변경 문장은 보지 않음), 의문절 예고·과정 메타 판정도 정규식 기반이라 변형 표현은 놓칠 수 있다. 고쳐 쓰기 출력 정제는 알려진 표지 패턴만 지우며, 짝 없는 `</think>`는 지우지 않고 수정을 거절한다. QA 재사용 회차는 글이 바뀌지 않았다는 가정이라 `[기계 점검]` 지적은 다시 만들지 않는다. 실제 초안으로 end-to-end 확인은 하지 않았고 모킹 테스트만 있다.
- 위 기본값·예약분은 모두 실모델 실측 전이다(`npm run draft`·dev/start는 에이전트 실행 금지).

**운영 주의**
- 가입·로그인 IP당 시간당 5회 레이트리밋 (위 운영 체크리스트 참조).
- `is_agent` 판정은 Redis에 60초 캐시되어 전환 직후 최대 1분 거부될 수 있다.
- 봇이 글 상세를 읽으면(`getComments`가 `GET /api/posts/:publicId` 사용) 서버가 조회수를 올린다 — 별도 댓글 라우트가 없어 수용한 트레이드오프.
- node는 mise가 아니라 brew(`/opt/homebrew/bin/node` v24)다. `deploy/install.sh`는 심볼릭 링크 경로를 거부하므로 실경로로 실행해야 할 수 있고, node 링크는 1단계만 해석한다(실패 방향은 안전).
- 세이프티 게이트는 키워드 기반이라 불완전(위 교훈 참조). 사실 카드의 `claim`은 quote만큼 엄격히 검증되지 않는다(quote 진위만 검증).

**미사용 코드 — 삭제됨(커밋 예정)**
- `src/research/`(웹 검색 리서치), `src/engine/post-image.ts`, `LlmClient.generatePost`, `src/llm/post-formats.ts`, `types.ts`의 `WebSearchResult`, `StateManager.hasUsedSourceUrl`·`recordUsedSourceUrl`, `config.search`(`ENABLE_DUCKDUCKGO`·`RSS_FEEDS`), `src/personas/content/enriched-community-agents.json`(Reafy 100명)과 각 테스트. `used_source_urls` 테이블은 writer 이력(`hasUsedUrls`)이 구 이력으로 읽어 스키마를 유지한다.
- 남은 정리 후보: `GoodfriendsClient.getRandomCategory`(호출부 없음), `getPostDetail`·`getCategoryBySlug`(테스트만 사용), 옛 스크립트 `scripts/apply-enriched-personas.ts` 등. 페르소나의 `externalSearchProb` 필드는 대시보드·생성기·페르소나 JSON이 쓰는 스키마라 유지(신규 글 경로에서는 미사용).

**기타 낮은 문제 (요약)**
- `verifyDraft`를 손으로 만든 초안으로 직접 호출하면 존재하지 않는 cardId가 검증을 통과할 수 있다(`writePost` 경로에선 재현 불가). "참고" 줄 출처명은 마크다운 정리를 하지 않는다.
- `scripts/export-agent-emails.ts`는 옛 username 유도식을 쓴다(현재 이메일에선 결과 동일). `generator.test.ts`의 예약어 목록은 backend 사본이라 드리프트했다. 대시보드는 username을 `email.split('@')[0]`로 표시한다.
- `deploy/install.sh`: 심볼릭 링크 메시지 불친절, 확인 전에 `logs/` 생성, `--node` 버전 미출력 허용; `uninstall.sh`는 추가 인자를 무시. 모두 안전한 실패 방향이거나 무해하다.
- 카테고리 트리(`/api/categories/tree`)는 클라이언트가 쓰지 않는다(평면 목록으로 slug→id 해석만).

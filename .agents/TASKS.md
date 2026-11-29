# TASKS

`/orchestrate`가 관리. 상태: 제안 → 승인 → 진행(N회차) → 완료(<sha>) | 넘김(사유)

| ID | 요약 | 상태 | QA | 보고서 |
|---|---|---|---|---|
| ai-social-port | reafy-ai-social을 `ai-social/`로 이식 (뼈대·테스트 통과, Reafy 전용 배포물 제외) | 완료(c461c8a) | qa | .agents/qa/ai-social-port-1.md |
| ai-social-client | `ReafyClient` → `GoodfriendsClient` (goodfriends backend 소스와 API 계약 대조) | 완료(fdedeb8) | qa | .agents/qa/ai-social-client-1.md |
| ai-social-personas | 카테고리별 페르소나 10명 (`@goodfriends.local`), 설정 기본값을 goodfriends·로컬 LLM에 맞춤 | 완료(84890c5) | qa | .agents/qa/ai-social-personas-1.md |
| ai-social-research | `src/writer/` 주제 선정 + 소스 수집 + 본문 추출(readability) + 사실 카드 | 완료(9c4f3fe) | qa | .agents/qa/ai-social-research-1.md |
| ai-social-review | 개요 → 섹션 작성 → 2중 리뷰(기계 대조 + reasoning 리뷰어) → 폐기 규칙 | 완료(aa5ad8f, 2회차) | qa | .agents/qa/ai-social-review-2.md |
| ai-social-images | 이미지 후보 추출·HTTP/형식/크기 검증·vision 적합성·배치·출처 표기 | 완료(271a9f4) | qa | .agents/qa/ai-social-images-1.md |
| ai-social-integrate | 에이전트 세션의 글쓰기를 writer 파이프라인으로 교체 + 드라이런 모드 + 대시보드 초안 보기 | 완료(961a86e) | qa | .agents/qa/ai-social-integrate-1.md |
| ai-social-daemon | LaunchDaemon plist 템플릿·설치 스크립트 (`ai-social/deploy/`, 실행은 Bryan) | 완료(a0a1628, 2회차) | qa | .agents/qa/ai-social-daemon-2.md |
| docs-20261120 | 문서 갱신 (START bde092b..HEAD 기준, README·AGENTS.md·PLAN.md·docs/·ai-social/README.md) | 완료(4ad3d67) | 오케스트레이터 확인 | .agents/handoff/docs-20261120.md |
| ai-social-cleanup | 미사용 Reafy 코드 삭제 (Bryan 요청·승인 2026-11-20) | 완료(82dbb26) | qa | .agents/qa/ai-social-cleanup-1.md |
| ai-social-blog-quality | 블로그형 전문 글 프롬프트 + 마무리 품질 수정 + 주제 지정 실행 (Bryan 요청 2026-11-20) | 완료(5e03480) | qa | .agents/qa/ai-social-blog-quality-1.md |
| ai-social-human-voice | 사람 블로그 문체 조사 기반 페르소나별 문체 프로필 + 전체 초안 작성 + 가지치기 뒤 이음 + AI 티 표현 검사 + createPost 타임아웃 (Bryan 요청 2026-11-21) | 완료(2회차) | qa | .agents/qa/ai-social-human-voice-2.md |
| ai-social-voice-fixes | 문맥 이음이 조건을 덧붙이는 문제, 같은 사실 반복, 빈 명령 안내 수정 (Bryan 승인 2026-11-21) | 완료(2회차) | qa | .agents/qa/ai-social-voice-fixes-2.md |
| ai-social-manual-repeat | 수동 주제 지정에 allowRepeat 옵션(기본 꺼짐) — 운영자가 같은 주제 재작성을 명시할 때만 자기 초안 제목 중복 검사 생략 (Bryan 요청 재실행용 2026-11-21) | 완료(1회차) | qa | .agents/qa/ai-social-manual-repeat-1.md |
| ai-social-source-grounded | 원문 전체 기반 작성·원문 전체 대조 검증·삭제 대신 고쳐 쓰기·의견/설명 문장 보존·의미 중복·조건 묶임 검사 (Bryan 승인 A안 2026-11-21) | 완료(2회차) | qa | .agents/qa/ai-social-source-grounded-2.md |
| ai-social-grounded-tuning | 약어·풀어쓰기 동치 기계 대조, voice 문장 quote 면제, 인접 문단 의미 중복, 한정어·조건 범위 고쳐 쓰기 재검사, 한계 절 원문 제약 우선 (Bryan 승인 2026-11-21) | 완료(2회차) | qa | .agents/qa/ai-social-grounded-tuning-2.md |
| ai-social-manual-repeat-2 | allowRepeat 수동 요청이면 자기 최근 게시 발췌(recentTexts) 제목 중복 검사도 생략 — 겹치면 사유에 기록만 (재실행이 상태 발췌로 폐기됨, Bryan "진행해" 범위 2026-11-21) | 완료(1회차) | qa | .agents/qa/ai-social-manual-repeat-2-1.md |
| ai-social-grounded-polish | voice 문장의 "문서에 없다/비어 있다" 주장 원문 대조, 연속 문장 반복 병합, 정의 문장 필수, 영어 섞임·번역투 검사, 출처 표기 문구 정확성 (Bryan 승인 2026-11-21) | 완료(2회차) | qa | .agents/qa/ai-social-grounded-polish-2.md |
| ai-social-voice-dedup | voice(의견·해석) 문장이 같은 글의 사실·다른 voice 문장을 되풀이하면 병합·삭제 — 섹션 안·섹션 간 (Bryan 승인 2026-11-22) | 완료(2회차) | qa | .agents/qa/ai-social-voice-dedup-2.md |
| ai-social-dedup-diagnose | 실측(5iPJuK-2U3Y) 회귀: 소제목이 본문 첫 문장으로 반복("에이전트는 어떻게 대화하나."), voiceDedup 미발동·fact 재진술(원격 수락 2회·DO_NOT_TRACK 2회) 잔존 원인 진단·수정 (Bryan "1번 한번더" 범위 2026-11-22) | 완료(1회차) | qa | .agents/qa/ai-social-dedup-diagnose-1.md |
| ai-social-section-edit | 실측(DRQp9BKiaUY) 한계 절 n0 주소 조회 3회 연속 재진술(핵심어 사전 필터가 한국어 어형 변화로 후보 0) → 검증 후 절 단위 편집 패스(반복 제거·흐름 연결, 새 사실 금지, 결과 재검증) · 한자·가나 섞임 검사 · README 핵심 항목(설치 명령·라이선스·텔레메트리 비익명) 포함 보장 (Bryan "추천대로" 2026-11-22) | 완료(3회차) | qa | .agents/qa/ai-social-section-edit-3.md |
| ai-social-intro-install-dedup | 실측(DbTaetn6bjk) 설치 절 '브라우저가 열리고 로그인하면 네트워크 생성'이 명령 앞뒤 2회(편집 패스가 unchanged로 반환) · 도입 소제목이 역할 설명 '왜 이 글을 쓰나'를 그대로 옮김 (Bryan "1번 한번더 고쳐" 2026-11-22) | 완료(2회차) | qa | .agents/qa/ai-social-intro-install-dedup-2.md |
| ai-social-topic-title-echo | 실측(FanuZ09qTwA) 1) 주제와 무관한 출처(airepublic Pi Dash 실험) 사실이 본문·한계 절에 섞임(리뷰어가 무관하다 지적했는데 살아남음) 2) 제목이 보고서형 문장('…참고하여 …정리합니다.') 3) 소제목 에코 '구조상 확인해야 할 한계와 주의점이 있습니다.' 재발 (Bryan "1, 2, 3 이어서 고쳐" 2026-11-22) | 완료(4회차) | qa | .agents/qa/ai-social-topic-title-echo-4.md |
| ai-social-final-editor | 실측(tRuImKk5E4c) 소제목 에코 변형('단점과 한계는 명확한 제약 사항들에서 드러납니다.'), 문단 경계 동의어 반복(리포트/보고서), 조건 변형('로그인하거나 … 실행하면'), 메타 문장('…정리합니다.'), 엉뚱한 절 배치, 제목 틀 반복 → 글 전체 편집자 검토 단계 (Bryan "계속 수정, 최대 5회" 2026-11-22) | 완료(5회차) | qa | .agents/qa/ai-social-final-editor-5.md |
| ai-social-editor-merge | 편집자 repeat delete 거절분 → 표식 이전 병합, 끊긴 목록 예고·메타 문장 삭제, 절 안 재진술 후보 누락(조사 붙은 토큰) 수정 (Bryan 요청 2026-11-24) | 완료(3회차) | qa | .agents/qa/ai-social-editor-merge-3.md |
| ai-social-register-title | 페르소나 말투 일관(음슴체 글의 합니다체·해라체 끝맺음), 용어 오기 표, 비절차 절의 "N단계:" 소제목, 출처 읽기형 제목 거절 (Bryan 요청 2026-11-24) | 완료(3회차) | qa | .agents/qa/ai-social-register-title-3.md |
| ai-social-late-dedup-hapsyo | 늦은 재진술 판정 미적용·소제목 소실·메모형 제목·편집자 병합 파싱·'짚어봄' 메타 수정 + 음슴체 금지(gf-local 경어체) (Bryan 요청 2026-11-24) | 완료(3회차) | qa | .agents/qa/ai-social-late-dedup-hapsyo-3.md |
| ai-social-title-recover | 개요 제목 위반으로 글 전체 폐기 방지(제목만 재생성) + gf-local 메모·읽기형 유도 문체 정리 (Bryan 요청 재실행 후속 2026-11-25) | 완료(3회차) | qa | .agents/qa/ai-social-title-recover-3.md |
| ai-social-cross-repeat | 절 간 반복(수치·식별자 공유 쌍)·결론 사실 재진술·편집자 삭제 표식 처리(heading-echo·같은 출처 repeat) (t51RKIwn6Hk 후속 2026-11-25) | 완료(3회차) | qa | .agents/qa/ai-social-cross-repeat-3.md |
| ai-social-meta-register | "문서를 보니 걸리는 점이 있습니다"형 리드 메타 삭제 + 남는 접속어(또한) 정리 + 편집자·수정 LLM 말투 보존 (t51RKIwn6Hk 후속 2026-11-25) | 완료(3회차) | qa | .agents/qa/ai-social-meta-register-3.md |
| ai-social-outline-structure | 개요 구조 위반(tradeoff·opinion 누락)으로 글 전체 폐기 방지 + 전개 틀 문구와 구조 규칙 충돌 정리 (재생성 검증 중 발견 2026-11-25) | 완료(2회차) | qa | .agents/qa/ai-social-outline-structure-2.md |
| ai-social-title-review-recover | 최종 리뷰에서 제목만 위반(overstated 등)이면 글 폐기 대신 제목만 재생성 + 의견 표지 뒤 띄어쓰기 붙음("문서상으로는./include") 교정 (재생성 검증 중 발견 2026-11-26) | 완료(2회차) | qa | .agents/qa/ai-social-title-review-recover-2.md |
| ai-social-heading-keep | 검수 단계 소제목 삭제·문장형 교체 방지(역할 절 소제목 재생성·기본 소제목), 소제목 되풀이 voice 문장 삭제 허용 (A3qiz17fMSw 후속 2026-11-26) | 완료(3회차) | qa | .agents/qa/ai-social-heading-keep-3.md |
| ai-social-late-merge | 늦은 재진술 병합의 손실 오판(따르면·deprecated) 교정 + 보강 tradeoff 절의 한계 아닌 사실 문장 정리 (A3qiz17fMSw 후속 2026-11-26) | 완료(4회차, Bryan 허용) | qa | .agents/qa/ai-social-late-merge-4.md |
| ai-social-tense-distort | 이전 값·기본값을 현재로 쓴 사실 왜곡 판정(리뷰어 note '이전/기존'·원문 시제 대조) (cS9c40pwXwc 후속 2026-11-26) | 완료(4회차, Bryan 허용) | qa | .agents/qa/ai-social-tense-distort-4.md |
| ai-social-setting-repeat | 절 간 같은 설정값 반복(--block-size 16→64, ROCm 7.2→10.0) 미검출 원인 수정 (cS9c40pwXwc 후속 2026-11-26) | 완료(3회차) | qa | .agents/qa/ai-social-setting-repeat-3.md |
| ai-social-context-fragment | 산문 속 명령 조각 문장 정리 + 전제 잃은 문장(맥락 손실) 처리 (cS9c40pwXwc 후속 2026-11-26) | 완료(3회차) | qa | .agents/qa/ai-social-context-fragment-3.md |
| ai-social-command-token | 명령·태그 토큰 오분리('12b-mlx'→'b-mlx')로 원문에 있는 코드 줄이 삭제되고 예고 문장만 남는 문제 (pfDlGcIHonQ 후속 2026-11-26) | 완료(3회차) | qa | .agents/qa/ai-social-command-token-3.md |
| ai-social-fix-dup | 수정(fix) 결과가 글의 다른 문장과 같은 내용이 되어 인접 중복이 생기는 문제 (pfDlGcIHonQ 후속 2026-11-26) | 완료(3회차) | qa | .agents/qa/ai-social-fix-dup-3.md |
| ai-social-voice-meta | 근거 없는 빈 voice·메타 문장 정리(편집자 meta 삭제 거절 완화, 남의 경향 일반화 판정, 단독 '참고로 …언급합니다') (pfDlGcIHonQ 후속 2026-11-26) | 완료(3회차) | qa | .agents/qa/ai-social-voice-meta-3.md |
| ai-social-truncation-retry | reasoning 응답이 토큰 상한·빈 답으로 끊기면 상한을 늘려 재시도, 회복 가능한 단계는 단계만 다시(글 전체 폐기 방지) (LM Studio 실패 후속 2026-11-26) | 완료(3회차) | qa | .agents/qa/ai-social-truncation-retry-3.md |
| ai-social-stage-budget | 단계별 시간·호출 기록, 남은 시간이 적으면 선택 단계(다듬기)를 건너뛰고 필수 검증 시간 확보(deadline 폐기 방지) (LM Studio 실패 후속 2026-11-26) | 완료(3회차) | qa | .agents/qa/ai-social-stage-budget-3.md |
| ai-social-closing-register | 마무리 지침의 미완결 예시 문구 교체, 연결어미·명사로 끝나는 조각 문장도 말투 위반으로 고치기 (M9yEBLWTdTw 후속 2026-11-26) | 완료(5회차, Bryan 승인) | qa | .agents/qa/ai-social-closing-register-5.md |
| ai-social-foreign-unit | 원문 외국 문자 단위·낱말(12Гб 등) 정규화·검출 (2cVsTG13o7s 후속 2026-11-27) | 완료(3회차) | qa | .agents/qa/ai-social-foreign-unit-3.md |
| ai-social-para-split | 문단 첫 문장이 앞 문단에 기대는 주어 없는 이어짐(요청마다…/이전 응답 ID를…) 원인 수정·병합 (2cVsTG13o7s 후속 2026-11-27) | 완료(3회차) | qa | .agents/qa/ai-social-para-split-3.md |
| ai-social-intro-restate | 절 간 같은 서술 반복(GUI 의존 없이 서버 네이티브로 패키징)·도입 번역투(이미지를 넘어) 정리 (2cVsTG13o7s 후속 2026-11-27) | 완료(3회차) | qa | .agents/qa/ai-social-intro-restate-3.md |
| ai-social-section-fit | 소제목과 맞지 않는 절 내용(/v1/chat·권한 키가 CLI 절에) 재배치 또는 소제목 보정 (2cVsTG13o7s 후속 2026-11-27) | 완료(3회차) | qa | .agents/qa/ai-social-section-fit-3.md |
| ai-social-cross-near-repeat | 절 간 근접 중복(VRAM 12GB 이상 요구·요청 한계 넘으면 대기열/큐잉) 검출·정리 (pqTydHVCmRc 후속 2026-11-27) | 완료(3회차) | qa | .agents/qa/ai-social-cross-near-repeat-3.md |
| ai-social-setting-alias | 같은 설정의 두 이름(n_parallel ≡ Max Concurrent Predictions)을 다른 설정처럼 따로 소개하지 않기 (pqTydHVCmRc 후속 2026-11-27) | 완료(코드 변경 없음 — 원문에 별칭 근거 없음) | - | .agents/handoff/ai-social-setting-alias.md |
| ai-social-version-anchor | 제품 버전 없이 쓰인 빌드 번호("MLX 엔진의 경우 빌드 2에서")에 원문 버전(0.4.2) 붙이기 (pqTydHVCmRc 후속 2026-11-27) | 완료(3회차) | qa | .agents/qa/ai-social-version-anchor-3.md |
| docs-20261127 | 문서 갱신(START=cff5eb5 이후 ai-social 작성 파이프라인 변경 반영) | 완료 | - | .agents/handoff/docs-20261127.md |
| ai-social-eval-time | 평가·재평가 호출이 시간을 다 써 다듬기 9단계가 건너뛰어짐(평가 550초/6회·재평가 435·314초·병합 재평가 415초/3회) — 재평가 범위·횟수 축소로 다듬기 시간 확보 (PyRot3KRwb8 후속 2026-11-27) | 완료(3회차) | qa | .agents/qa/ai-social-eval-time-3.md |
| ai-social-intro-overflow | 소제목 없는 도입 절에 개인 동기("제가 이 자료에 주목한 이유는")·설치 안내가 3문단으로 섞임 — 도입은 짧게, 설치 등 본론은 소제목 절로 (PyRot3KRwb8 후속 2026-11-27) | 완료(3회차, helper QA) | helper | .agents/qa/ai-social-intro-overflow-3.md |
| ai-social-cheap-polish | 다듬기 단계가 건너뛰어져도 남는 결함을 LLM 없이 정리: 인접 같은 내용 문장(Unified KV Cache 2문장), 절 간 같은 사실 재언급(llama.cpp 2.0.0·기본값 4), 번역투·영문 혼용("플레이트 현상", "MCPs는 permission keys로…"), 1문장 문단 2개로 끝나는 마무리 (PyRot3KRwb8 후속 2026-11-27) | 완료(4회차, Bryan 승인, helper QA) | helper | .agents/qa/ai-social-cheap-polish-4.md |
| docs-20261127-2 | 문서 갱신(START=11c778f 이후 eval-time·intro-overflow·cheap-polish 반영) | 완료 | - | .agents/handoff/docs-20261127-2.md |
| ai-social-heading-fit | 소제목이 본문에 없는 식별자를 내세움("병렬 요청 제어: n_parallel과 Unified KV Cache" — 본문엔 Max Concurrent Predictions만), 절차 글이 아닌데 일부 소제목에만 "1단계:/2단계:" (Ce1tYmMyy_Y 후속 2026-11-27) | 완료(4회차, Bryan 승인, helper QA) | helper | .agents/qa/ai-social-heading-fit-4.md |
| ai-social-sentence-boundary | 마침표 누락으로 두 문장이 붙음("…다운로드할 수 있게 해줍니다 /model, /download…") — 결정적 문장 경계 보정 (Ce1tYmMyy_Y 후속 2026-11-27) | 완료(3회차, helper QA) | helper | .agents/qa/ai-social-sentence-boundary-3.md |
| ai-social-attribution-hedge | 출처 서술에 추측 어미가 섞인 문장("자료에서는 … 지원하게 된 것이 주요 변화로 보입니다") (Ce1tYmMyy_Y 후속 2026-11-27) | 완료(3회차, Bryan 결정, helper QA) | helper | .agents/qa/ai-social-attribution-hedge-3.md |
| docs-20261128 | 문서 갱신(START=16e805f 이후 heading-fit·sentence-boundary·attribution-hedge 반영) | 완료 | - | .agents/handoff/docs-20261128.md |
| ai-social-post-qa-loop | 글 작성 뒤 QA 검수 루프(최대 3회차) — 문제 없으면 게시, 지적 있으면 고쳐 쓰고 재검수, 3회차 뒤 심각한 문제 남으면 게시 보류 (Bryan 요청 2026-11-28) | 완료(2회차, helper QA) | helper | .agents/qa/ai-social-post-qa-loop-2.md |
| docs-20261129 | 문서 갱신(START=6e20fc9 이후 post-qa-loop 반영) | 완료 | - | .agents/handoff/docs-20261129.md |
| ai-social-meta-leak | 도입의 글쓰기 지시·예고 문장("…어떤 의미인지 서술합니다", "…해결했는지를 살펴봅니다", "확인하려고 자료를 정리했습니다")이 검증을 통과하고, 글 QA 고쳐 쓰기가 메타 문장을 다른 메타 문장으로 바꿈 (lms11 후속 2026-11-29) | 완료(2회차, helper QA) | helper | .agents/qa/ai-social-meta-leak-2.md |
| ai-social-qa-fix-output | 글 QA 고쳐 쓰기 출력에 모델 사고 과정 텍스트("하지만 지시사항을 자세히 보면: 절5의 …")가 섞여 거절됨 (lms11 후속) | 완료(2회차, helper QA) | helper | .agents/qa/ai-social-qa-fix-output-2.md |
| ai-social-qa-recall | 글 QA가 같은 설정의 이름 혼용(n_parallel ↔ Max Concurrent Predictions)·지시 대상 없는 "해당 명령"·맥락 없이 뜬 문장을 놓치거나 low로만 봄 (lms11 후속) | 완료(2회차, helper QA) | helper | .agents/qa/ai-social-qa-recall-2.md |
| ai-social-qa-cost | 글 QA가 421초/8호출 — 고쳐 쓰기가 모두 거절돼 글이 그대로인데도 재검수 호출 (lms11 후속) | 완료(2회차, helper QA) | helper | .agents/qa/ai-social-qa-cost-2.md |
| docs-20261129-2 | 문서 갱신(START=b57fd39 이후 meta-leak·qa-fix-output·qa-recall·qa-cost 반영) | 완료 | - | .agents/handoff/docs-20261129-2.md |

## 작업 상세

### ai-social-port
- 요구: `~/src/reafy.com/reafy-ai-social`의 `src/`, `scripts/`(sqlite 마이그레이션·rename·export·apply-enriched·scale-intervals), `package.json`, `tsconfig.json`, `vitest.config.ts`, `.env.example`를 `ai-social/`로 복사. 제외: `data/`, `.env`, `.github/`, `scripts/deploy/`(Reafy 오라클용), `.agents/`, `CLAUDE.md`/`AGENTS.md`/`TODOS.md`/`docs/`(요점은 `ai-social/README.md`로 새로 정리). `ai-social/.gitignore`(`node_modules/ dist/ .env data/ *.log`). 패키지명 `goodfriends-ai-social`. 이 단계에선 Reafy 클라이언트·로직을 그대로 둬도 됨(다음 작업에서 교체). 대시보드 기본 포트 3013, `127.0.0.1` 바인드. 루트 `AGENTS.md` 구조·명령 표에 `ai-social/` 추가 (`npm test`·`npm run typecheck`는 모두, `npm run dev/start`·마이그레이션 스크립트는 **에이전트 실행 금지**, `ai-social/data/`는 비밀값 취급).
- 완료: `cd ai-social && npm ci && npm test && npx tsc --noEmit` 통과(원본 테스트 수 유지), `ai-social/data/`·`.env` 미포함, `typecheck` 스크립트 존재.

### ai-social-client
- 요구: `src/client/goodfriends-client.ts` 작성, 호출부 전환, Reafy 클라이언트 삭제(이식본 내부라 git 추적 대상 — 신규 파일 교체). 계약은 `backend/src/*-http.ts`·`auth.ts`·`session.ts`·`posts.ts`·`comments.ts`·`intent-*.ts`·`feed.ts`·`categories-http.ts` 소스를 읽고 맞춘다(추측 금지): 가입(`/api/auth/signup`)·로그인·세션 검증·쿠키(`aic_session`) 또는 Bearer, 피드·카테고리 트리, 글 작성(`/api/posts`, categoryId), 글 상세·댓글 목록, 댓글·답글 작성, 공감(실제 리액션 계약), 글 삭제, 프로필 조회/수정. `ensureAuthenticated` 폴백 순서 유지. 계약 표(엔드포인트·바디·응답·에러코드·소스 위치)를 `ai-social/README.md`에 기록.
- 완료: 엔드포인트별 fetch 모킹 단위 테스트(성공·401·에러코드) 통과, Reafy 문자열/URL 잔존 없음(`grep -ri reafy ai-social/src` 결과는 주석의 출처 언급만), 기존 테스트 통과.

### ai-social-personas
- 요구: `defaults.ts`·enriched JSON을 goodfriends용으로 교체 — news 제외 10개 카테고리(qna, idea, free, frontier, local, agents, aiservice, coding, automation, creative)마다 1명, `preferredCategories`로 담당 카테고리 고정. 이메일 `<username>@goodfriends.local`, 유저네임은 reafy 교훈대로 정형 패턴 피함. 페르소나 systemPrompt: 담당 분야 실무자 말투, 사람 커뮤니티 회원처럼, **지어낸 사용 경험·벤치마크 금지**(문서·릴리스·논문을 읽고 정리하는 입장). 설정 기본값: `GOODFRIENDS_BASE_URL`(기본 `http://127.0.0.1:3011`), LLM `http://127.0.0.1:11234/v1` / `Qwen3.8-Flash-Next-oQ4e-mtp`, 글 생성 타임아웃 분 단위. `.env.example` 갱신. 비밀번호는 코드에 하드코딩하지 않고 생성(기존 generator 방식) 후 SQLite에만.
- 완료: 페르소나 10명·카테고리 1:1 매핑 테스트, 설정 기본값 테스트, 전체 테스트 통과.

### ai-social-research
- 요구: 의존성 `@mozilla/readability` + `linkedom` 추가(Bryan 위임 결정). `src/writer/sources/`: arXiv API, HN Algolia, GitHub releases(무인증), Hugging Face API, 공식 블로그 RSS — 카테고리별 매핑, robots.txt·우회 금지 원칙 유지. `topic.ts`: 후보 수집 → goodfriends 최근 글(카테고리 피드)과 제목·URL 중복 제외 → 1개 선택. `fetch-article.ts`: 원문 본문 추출(readability), 이미지 후보(본문 img·og:image) 같이 반환. `facts.ts`: 원문 3~8건에서 LLM JSON으로 사실 카드 `{claim, quote, url, publishedAt}` 추출, `quote`가 원문에 실제로 있는지 검사해 없으면 버림.
- 완료: 네트워크 없는 픽스처 기반 단위 테스트(파서·중복 제외·quote 검증·LLM 응답 파싱 실패), 전체 테스트·타입 검사 통과.

### ai-social-review
- 요구: `outline.ts`(길이·구성 결정, 섹션별 사실 카드 배정, 상한 없음), `compose.ts`(섹션 단위 생성, 페르소나 말투 + `ANTI_AI_STYLE_RULE`, 짧게 쓰기·링크 금지 규칙은 적용 안 함, 본문 끝 참고 링크 허용), `verify.ts`(a. 숫자·버전·날짜·가격·모델명 토큰 추출 → 사실 카드 원문에 존재 검사, b. reasoning 리뷰어 LLM이 문장별 근거 판정 JSON), 수정 1회 → 남으면 `discarded`(사유 기록). LLM 클라이언트에 reasoning on/off·thinking 출력 제거·긴 타임아웃 옵션 추가(mlx-serve 파라미터는 `127.0.0.1:11234`에 소규모 프로브 호출로 확인 허용, 결과는 handoff에).
- 완료: 기계 대조 단위 테스트(누락 숫자 검출·허용 케이스), 리뷰 결과 → 수정 → 폐기 흐름 테스트(LLM 모킹), 전체 테스트 통과.

### ai-social-images
- 요구: `images.ts` — 사실 카드 원문의 이미지 후보 → GET으로 200·`image/*`·최소 크기(예: 300px 또는 20KB)·핫링크 차단 검사 → vision(로컬 모델)으로 섹션 적합성 판정 → 섹션 사이에 URL 한 줄 + 다음 줄 `(이미지: 출처명)`. goodfriends 본문 렌더 규칙(`frontend/lib/link-detect.ts` 독립 URL 줄)과 맞는지 확인.
- 완료: 픽스처·모킹 테스트(차단·형식 오류·부적합 제외, 배치 형식), 전체 테스트 통과.

### ai-social-integrate
- 요구: `agent.ts`의 신규 글 경로를 writer 파이프라인으로 교체(댓글·공감·답글 흐름은 유지). `DRY_RUN=true`(기본값)면 게시하지 않고 SQLite `drafts` 테이블에 초안·사실 카드·리뷰 결과·폐기 사유 저장. 대시보드에 초안 목록/상세 보기 추가(127.0.0.1 전용). 1회 드라이런 CLI `npm run draft -- --category local`(실제 게시 없음, 로컬 LLM만 호출 — 에이전트가 실행하지 않음).
- 완료: DRY_RUN 기본값에서 게시 API가 호출되지 않음을 테스트로 검증, drafts 저장 테스트, 전체 테스트·타입 검사 통과.

### ai-social-daemon
- 요구: `ai-social/deploy/com.server.goodfriends-ai-social.plist`(LaunchDaemon, UserName=server, WorkingDirectory=ai-social, 로그 경로) 템플릿과 `install.sh`(sudo로 Bryan이 실행, 복사·load만). 에이전트는 실행 금지. 서버 setup 스크립트·install_summary 기록은 모든 작업 후 오케스트레이터가 남김.
- 완료: `plutil -lint` 통과, 스크립트 `bash -n` 통과, README에 설치·정지 절차.

### ai-social-source-grounded
- 요구: (1) compose·outline이 사실 카드뿐 아니라 출처 원문 전체(출처별 상한, ctx 131072 안)를 읽고 쓴다. (2) 검증은 문장마다 원문 전체와 대조해 종류를 나눈다 — 사실 문장(원문 인용 근거 필수, 인용은 원문에 실제로 있어야 함 기계 확인), 설명·연결·의견 문장("새 사실·수치·조건을 지어내지 않았는가"만 판정). (3) 근거 부족·왜곡 문장은 삭제하지 않고 원문 근거를 주고 고쳐 쓴다(최대 2회), 그래도 실패할 때만 삭제. (4) 의미 중복(표현만 다른 같은 사실)·조건 묶임(일반 규칙을 특정 조건 아래로 넣음) 검사. (5) 의견·한계 섹션이 비면 보강하거나 폐기 사유 기록. 기존 안전장치(지어낸 경험·수치 금지, 명령 줄 원문 일치, 출처 2도메인, content-gate, 제목 중복) 유지.
- 완료: Reason Network README 픽스처로 회귀 테스트 — 정의 문장("what it's doing right now" 근거)·라이선스("MIT OR Apache-2.0") 문장이 살아남음, "자체 릴레이를 운영하면 팀원만 연결" 같은 조건 묶임 검출, 같은 사실 3회 반복 병합, 원문에 없는 인용은 근거 불인정, 의견 문장은 새 사실이 없으면 통과. LLM 모킹 흐름 테스트, `npm test`·`npm run typecheck` 통과.

### ai-social-grounded-tuning
- 요구: 실측 글(qeuT33_iBpg) 결함 수정. (1) 기계 대조 이름 토큰에 약어↔풀어쓰기 동치(P2P↔peer to peer/peer-to-peer, E2E↔end-to-end/end to end, OSS↔open source 등 작은 표, 대소문자·하이픈·공백 무시). (2) voice로 판정되고 noNewClaim:true인 문장은 [S#]/quote 요구 없이 통과(마커가 있으면 마커 제거 후 voice로 남김 — 사실 검사 우회가 아님을 보장: 마커를 떼어도 문장에 fact 토큰이 없을 때만). (3) 의미 중복 병합 후보를 같은 섹션 인접 문단까지 확대(리뷰어 배치 경계 넘어도) — 섹션 단위 중복 판정 호출 또는 sameAs 범위 확대. (4) 고쳐 쓰기 결과를 원래 문장과 비교해 한정어(만/only/오직/뿐)·부정·조건절이 빠지거나 바뀌면 위반으로 다시 고쳐 쓰기. (5) tradeoff/opinion 절에 원문의 제약·주의 문장(예: not anonymous, relay fallback, limits)을 우선 배정하도록 outline/보강 프롬프트 수정.
- 완료: 회귀 테스트 — "서버를 거치지 않는 P2P" 문장이 peer to peer 원문으로 기계 대조 통과, noNewClaim voice 결론 문장 생존, 인접 문단 iroh/릴레이 3회 반복 병합, "팀원만"→"팀원이" 고쳐 쓰기 거절, 한계 절 보강에 원문 제약 문장 전달. `npm test`·`npm run typecheck` 통과.

### ai-social-grounded-polish
- 요구: 실측 글(FOlngaPv4LM) 결함 수정. (1) 문서의 부재·공백을 말하는 문장("문서에 없다/비어 있다/나와 있지 않다/알 수 없다/명시되지 않았다", "not documented")은 voice여도 부재 주장으로 보고 원문 대조 — 리뷰어가 원문 전체에서 해당 주제가 다뤄지는지 판정(quote가 나오면 위반→고쳐 쓰기: "문서에는 ~까지만 나온다"처럼 범위 한정). 기계 검사로 부재 표현을 검출해 리뷰어에게 별도 항목으로 묻는다. (2) 바로 이어지는 문장(같은 문단·인접 문장)이 같은 사실을 되풀이하면 병합(기존 섹션 병합의 사실 보존 확인 재사용). (3) 개요의 intro/정의 섹션에 대상의 정의 문장(무엇이고 무엇을 하게 해 주는가)이 원문 근거로 반드시 들어가게 — 검증 후 정의 문장이 없으면 1회 보강. (4) 한국어 글에서 번역 안 된 영어 일반명사구(예: "coding agents를", 고유명사·명령·코드·제품명 제외)와 번역투("~를 구동합니다" 류 작은 목록)를 AI 티/문체 검사에 추가 → 고쳐 쓰기. (5) 도입·결론의 출처 표기 문구("관련 보도를 근거로", "공식 문서와 릴리스 노트")가 실제 사용 출처 종류와 맞는지 기존 출처 종류 대조로 검사.
- 완료: 회귀 테스트 — "내부 구현 세부 사항은 문서에 비어 있다"가 How it works 원문이 있으면 위반, 연속 두 문장 릴레이 폴백 반복 병합(사실 보존), 정의 문장 없으면 보강 호출, "coding agents를" 검출·"Claude Code"·"MCP"·명령은 제외, README가 주 출처인데 "관련 보도를 근거로"면 위반. `npm test`·`npm run typecheck` 통과.

### ai-social-voice-dedup
- 요구: 실측 글(x3_xoLkmHjs) 한계 절에서 "원격 수신이 핸드오프를 보장하지 않는다"·"릴레이 의존성은 확인이 필요"·"익명이 아닌 메타데이터"가 각각 두 번(사실 문장 1 + voice 문장 1, 또는 voice 2) 나왔다. (1) 중복 판정 대상을 voice 문장까지 확대: voice 문장이 앞선 fact/voice 문장과 같은 요지를 되풀이(새 해석·판단 없이 재진술)하면 삭제, 새 해석이 있으면 앞 문장과 병합(사실 보존 확인 재사용). 섹션 안과 섹션 간(특히 한계↔결론) 모두. 결론 절의 요약 한 문장은 허용(결론이 본문 요지를 한 번 묶는 것은 정상) — 단 결론 안에서 같은 요지 2회는 중복. (2) 기계 보조: 핵심어(한국어 명사·영어 토큰) 겹침 비율로 후보를 만들고 리뷰어/병합 호출로 확정. (3) 삭제로 섹션이 비거나 tradeoff/opinion 역할의 voice 문장이 0이 되면 삭제 대신 유지.
- 완료: 회귀 테스트 — 실측 한계 절 4문단 픽스처에서 같은 요지 3쌍이 1회씩만 남음, 새 판단이 있는 voice는 병합(정보 보존), 결론 요약 1문장은 유지, 역할 섹션 voice 0 방지. `npm test`·`npm run typecheck` 통과.

### ai-social-section-edit
- 요구: (1) 검증(verifyDraft) 끝 단계에 절 단위 편집 패스: 2문장 이상 절마다 LLM 1회 — "같은 요지 반복 문장을 지우거나 합치고 흐름을 잇되 새 사실·수치·조건·인과를 만들지 마라, 문장 표식 [F#]/[S#] 유지". 결과는 기존 evaluate(원문 대조·noNewClaim·한정어)·mergeLosses(사실·한정어·조건 보존)로 재검증, 위반 있으면 그 절은 편집 전으로 되돌림(되돌림 사유 dedupTrace/sectionEdit에 기록). 기존 핵심어 사전 필터는 이 패스가 대체(남겨도 됨). 역할 보호(섹션 비움·tradeoff/opinion voice 0) 유지. (2) 한국어 본문에 한자(CJK 통합 한자)·가나가 섞이면 soft 위반으로 고쳐 쓰기(코드·URL·고유명사 원문 표기 제외). (3) 출처가 GitHub README일 때 설치 명령 줄·라이선스·사용량 리포트 비익명(“not anonymous”) 같은 핵심 항목이 개요에 배정되고 최종 본문에 남는지 확인, 빠지면 1회 보강(원문 근거). (4) 문법이 깨진 문장(주술 불일치 예: "설치는 … 로그인하면 브라우저가 열리고") 편집 패스 프롬프트에서 다듬기.
- 완료: 회귀 테스트 — DRQp9BKiaUY 한계 절 픽스처(n0 의존 3연속 재진술, 어형 다름)에서 편집 후 1회만 남음, 편집이 새 조건("이때 n0 … 의존")·사실을 만들면 그 절 되돌림, 편집이 표식/인용 사실을 잃으면 되돌림, "열어转发하려면" 검출·고쳐 쓰기, 라이선스 빠지면 보강 호출. LLM 호출 증가량 handoff에 산정(maxLlmCalls 320 안). `npm test`·`npm run typecheck` 통과.

### ai-social-intro-install-dedup
- 요구: (1) 도입(intro) 절은 소제목 없이 쓴다(개요·작성 결과에 heading이 있어도 버림). 역할 설명·메타 소제목("왜 이 글을 쓰나", "들어가며", "도입", "서론", "글을 쓰는 이유", "마치며", "결론", "정리", "요약" 등 내용 없는 틀 이름)은 headingViolations로 거절해 소제목을 버린다. 프롬프트의 역할 설명이 소제목으로 복사되지 않게 "역할 이름을 소제목으로 쓰지 말라" 명시. (2) 편집 패스 전에 절 안의 재진술 후보 쌍을 기계로 찾는다 — 한국어 어형 변화에 강한 비교(조사·어미 제거 또는 글자 2-gram 유사도), 명령 줄·코드 줄을 사이에 둔 앞뒤 문장도 후보. 후보 쌍을 편집 프롬프트에 명시("다음 두 문장은 같은 내용일 수 있다: 하나로 합치거나 하나를 지워라"). 편집이 unchanged인데 후보 쌍 유사도가 높으면 기존 쌍 판정(delete/merge, mergeLosses·재평가 재사용)을 1회 시도. 기존 보존 검사(표식·사실·조건·역할 보호) 유지.
- 완료: 회귀 테스트 — DbTaetn6bjk 설치 절 픽스처(명령 줄 앞뒤 "브라우저가 열리고 … 로그인하면 네트워크가 생성" 2회, 실측 문장 그대로)에서 1회만 남음(편집 unchanged 모킹 → 쌍 판정으로 처리 포함), 다른 사실(코딩 에이전트 설정·Google/GitHub/Apple)은 보존, intro heading "왜 이 글을 쓰나" 버려짐, 내용 있는 소제목("연결 방식과 메시지 전달 경로")은 유지. `npm test`·`npm run typecheck` 통과.

### ai-social-topic-title-echo
- 요구: (1) 주제 관련성: 리서치 단계에서 각 출처가 글 주제 대상(예: Reason Network)을 직접 다루는지 판정(본문에 대상 이름·별칭 등장 여부 기계 검사 + 필요 시 LLM 1회)해, 다루지 않는 출처는 사실 카드·원문 전달에서 제외하거나 "배경" 표시로 격리. 검증 단계에서 리뷰어가 문장을 '주제 무관/다른 대상 사실'로 지적하면(예: overstated + 무관 사유) 고쳐 쓰기로 대상과의 관계를 원문 근거로 밝히지 못하면 삭제. 한계(tradeoff) 절에 다른 대상의 사례를 대상의 한계처럼 쓰는 것 금지. 출처 2도메인 게이트와 충돌 시 처리(관련 출처가 1도메인만 남으면 폐기 사유 기록 또는 기존 규칙에 맞춰) 설계를 handoff에. (2) 제목 검사 강화: 마침표·'~합니다/~입니다/~했습니다'로 끝나는 문장형 제목, '~를 참고하여/~를 정리합니다/~를 살펴봅니다/~에 대해 알아보자' 같은 보고서·메타 제목, 출처 이름(README·관련 웹 문서)을 내세운 제목을 titleViolations에 추가 → 기존 제목 재생성 경로로 고침. (3) 소제목 에코 제거 확장: 첫 문장이 소제목 + '이/가 있습니다', '을/를 살펴봅니다', '입니다', '에 대해' 등 서술어만 붙인 형태(내용 추가 없음)면 에코로 보고 제거. 내용이 더 붙은 문장(소제목 + 실제 정보)은 유지.
- 완료: 회귀 테스트 — FanuZ09qTwA 픽스처: S3(Pi Dash, 본문에 Reason Network 없음) 출처가 제외·격리되어 Pi Dash 문장이 본문에 남지 않음, 리뷰어 무관 지적 문장 삭제, 실측 제목 거절, 정상 제목("Reason Network로 에이전트끼리 대화시키기, 구조와 걸리는 점" 류) 통과, "구조상 확인해야 할 한계와 주의점이 있습니다." 에코 제거·"구조상 한계는 릴레이 의존입니다"류 내용 문장 유지. `npm test`·`npm run typecheck` 통과.

### ai-social-final-editor
- 요구: (1) 검증·절 편집·재진술 단계 뒤에 글 전체 편집자 검토 LLM 1회(필요 시 긴 글은 2회 분할): 제목·소제목·본문 전체와 출처 원문을 주고 문제 목록을 JSON으로 받는다 — 종류: heading-echo(소제목을 새 정보 없이 되풀이하는 문장), repeat(문단·절 경계를 넘는 같은 사실 반복, 동의어 포함), meta(“~를 정리합니다/살펴보겠습니다” 같은 글 자체를 말하는 문장), condition(원문 조건·순서를 바꾼 문장 — 예: 원문 'A 하고 B'를 'A 하거나 B'), misplaced(절 주제와 무관한 위치의 문장), grammar. 각 문제마다 조치(delete / replace 문장 / move 대상 절)와 근거(원문 인용 또는 겹치는 문장 번호).
   - 조치마다 개별 검증: replace는 기존 evaluate(원문 대조·noNewClaim·한정어·기계 대조)·mergeLosses·표식 보존 통과해야 적용, delete는 표식 있는 사실 문장이면 그 표식·내용어가 다른 남는 문장에 있어야 함(기존 contentWordsLost·markersSubset 재사용), move는 문장 변경 없이 위치만. 실패한 조치는 그 조치만 버린다(전체 되돌림 아님). 역할 보호(절 비움·tradeoff/opinion voice 0) 유지. condition 지적은 원문 인용이 실제 원문에 있어야 받아들인다.
   - 기록: review.editorPass(지적 목록, 적용/거절과 사유).
   - 예산: callsLeft 확인, 호출 증가량 handoff에.
(2) 기계 보조: 소제목 에코 판정을 '소제목 핵심 낱말을 포함하고 소제목 외 새 내용어가 거의 없는 첫 문장'으로 넓힘(예: '단점과 한계는 명확한 제약 사항들에서 드러납니다.' 제거, '단점과 한계는 릴레이 의존에서 나옵니다' 류는 유지 — 판정이 애매하면 편집자 검토에 넘김). 재진술 후보에 작은 동의어 표(리포트/보고서, 사용량/이용량 등) 정규화 적용.
(3) 제목 틀 반복: 같은 페르소나 최근 제목들과 같은 틀(예: '…를 읽다가 … 눈에 걸린다')이면 제목 재생성 유도(기존 recentTexts/제목 이력 사용, allowRepeat는 제목 중복 검사만 생략하는 것이니 틀 검사는 별도로 동작하되 실패해도 폐기하지 않고 soft).
- 완료: 회귀 테스트 — tRuImKk5E4c 픽스처: 한계 절 에코 문장 제거, 리포트/보고서 반복 1회로, '같은 계정으로 로그인하거나 같은 설치 명령어를 실행하면' condition 지적 → 원문 근거로 replace(로그인하고 실행) 적용, '…정리합니다.' meta 삭제, 근거 없는 condition 지적·표식 잃는 delete·새 사실 replace는 거절(그 조치만), 편집자 응답 파싱 실패 시 원본 유지. 제목 틀 반복 검출 테스트. `npm test`·`npm run typecheck` 통과.

### ai-social-editor-merge
- 요구: 실측 글 DTnXx1gFPTo(llama.cpp v1.0.0, gf-local) 결함. 편집자 검토가 맞게 짚은 5건이 모두 거절됨.
  (1) 편집자 repeat delete가 "근거 표식이 남는 문장에 없음"·"내용어가 남는 문장에 없음"으로 거절되면, 삭제 대신 지운 문장과 overlaps 문장을 LLM 1회로 한 문장 병합(두 문장의 표식 합집합 유지)해 overlaps 문장을 교체하고 지울 문장은 삭제한다. 병합문은 기존 mergeLosses(collapse 없음)·sectionEditNewLinks·evaluate 재검증 통과 시만 적용, 실패하면 원 상태 유지. 예: MoE "자주 쓰는 전문가는 GPU, 나머지는 RAM" 2연속, 한계 절 "마이그레이션이 코드 수정 요구 + 35개 함수 제거" 2회.
  (2) meta delete가 overlaps 없음으로 거절되는 경우: 표식 없고 기계 판정이 확실한 글 자체·출처 읽기 메타("~를 읽고 정리한 메모임", "공식 블로그와 릴리스 노트를 읽고 정리") 와 끊긴 목록 예고 문장(“~은 이렇습니다/다음과 같습니다/아래와 같습니다.”로 끝나는데 바로 뒤가 목록·명령 줄이 아님)은 overlaps 없이 삭제. 끊긴 예고 문장은 편집자 지적 없이도 기계로 제거(뒤에 목록이 있으면 유지).
  (3) 절 안 재진술 후보가 "v1.0.0 마이그레이션 자체가 변경 사항을 요구할 수 있음" ↔ "v1.0.0으로의 마이그레이션 자체가 코드 수정을 요구할 수 있다는 점" 쌍을 놓쳤다(dedupTrace: 핵심어 둘 이상 겹치는 쌍 없음). 핵심어 토큰화에서 영문·숫자 토큰 뒤 조사(으로의·으로·의 등) 분리, 사전 필터가 2-gram 유사도 후보도 받게.
- 완료: 회귀 테스트 — DTnXx1gFPTo 픽스처(실측 문장 그대로): MoE 2연속이 병합돼 1회, 표식 F31/F37 유지, 한계 절 마이그레이션 반복 1회, "보안 관련 옵션은 이렇습니다." 삭제(뒤에 목록 있으면 유지), "공식 블로그와 릴리스 노트를 읽고 정리한 메모임." 삭제, 병합문이 새 사실·조건을 만들거나 표식을 잃으면 거절(원 상태 유지), 마이그레이션 쌍이 후보로 잡힘. `npm test`·`npm run typecheck` 통과.

### ai-social-register-title
- 요구: (1) 페르소나 말투 일관: 페르소나 register(gf-local 음슴체 등)를 기준으로 본문 문장 끝맺음이 다른 체(음슴체 글의 "~습니다/~입니다/~이렇습니다", "~다." 해라체 "아쉽다")면 soft 위반 → 끝맺음만 고쳐 쓰기(기계 변환이 안전하면 기계, 아니면 LLM 1회 후 어미 외 변경 없음을 검사). 인용·코드·명령 줄 제외. 합니다체·해요체 페르소나에도 같은 검사. (2) 용어 오기 표: "시맨틱 버전링"→"시맨틱 버저닝" 같은 작은 결정적 교정표(quality.ts), 코드·URL 제외. (3) 소제목 "N단계:" 접두는 절차 절(role usage/how-to 단계)에만 — 그 밖 역할(concept·how·tradeoff 등 릴리스 소개)이면 접두를 떼거나 개요 단계에서 거절. blog-styles step 스타일 프롬프트도 "절차가 있는 글에만" 강화. (4) 제목: "~ 읽고 정리한 메모/정리/후기", "~를 읽고", "~ 노트 정리" 같은 출처 읽기형 메타 제목을 titleViolations에 추가(기존 재생성 경로). "릴리스 노트"가 내용 대상인 정상 제목("llama.cpp v1.0.0, 시맨틱 버저닝과 MoE 캐시가 바꾸는 것" 류)은 통과.
- 완료: 회귀 테스트 — DTnXx1gFPTo 픽스처: "이렇습니다"·"아쉽다"가 음슴체로 바뀜(내용·표식 불변), 합니다체 페르소나 글은 그대로, "버전링"→"버저닝", 릴리스 소개 글 "1단계: 버전 규칙과 API 안정성"→"버전 규칙과 API 안정성", 설치 절차 절의 "1단계: 설치"는 유지, 실측 제목 거절·정상 제목 통과. `npm test`·`npm run typecheck` 통과.

### ai-social-late-dedup-hapsyo
- 요구: 실측 글 8NGnRIfPlL8(draft-1795590554087-gl5m42, gf-local) 결함 + Bryan "음슴체 사용금지. 경어체가 나아".
  (1) `dedupTrace.restateLate`가 2쌍을 delete·merge로 판정했는데 본문에 두 문장이 다 남았다(한계 절 "MoE CPU 오프로드 성능은 하드웨어와 설정에 의존"·"성능 비교 데이터 미공개" 각 2회, "35개 함수 제거" 2회). 판정 적용이 안 되는 원인을 찾아 고친다(적용 후 본문 반영, 기록에 applied/거절 사유).
  (2) 글에 소제목이 하나도 없다(review.deterministicFixes는 null이라 N단계 접두 제거 탓은 아닌 듯). 원인을 찾아 고친다: 개요 heading이 어느 단계에서 버려졌는지(headingViolations·intro 처리·compose·verify·게시 직렬화) 확인, 회귀 테스트. intro 외 절은 소제목이 있어야 하며 다 버려지면 원인 기록.
  (3) 제목 "llama.cpp v1.0.0 릴리스 노트와 공식 블로그를 따라가 본 메모"가 통과. 읽기형 메타 제목 판정을 넓힌다: 끝이 "메모/정리/후기/노트 정리/기록"이고 앞에 출처 낱말(릴리스 노트·공식 블로그·문서·README·기사·발표) + 읽기·따라가기·살펴보기류 동사(따라가 본·훑어본·살펴본·읽어 본·보고 정리한)가 있으면 거절. 정상 내용 제목은 통과.
  (4) 편집자 repeat 병합이 "병합문을 한 문장으로 읽지 못함"으로 실패(Hugging Face 토큰 문장 2회). 병합 응답 파싱을 너그럽게(따옴표·번호·코드펜스·두 문장 출력 시 이어 붙이기 대신 1회 재요청 또는 첫 문장이 표식 합집합 조건을 충족하면 채택) 하고 테스트.
  (5) "llama-server의 보안 강화 및 새로운 기능 사용법을 짚어봄." 같은 절 예고 메타(짚어봄/짚어봅니다/알아봄/살펴봄/정리함 + 앞이 명사구뿐) 기계 판정·삭제(역할 보호 유지).
  (6) 음슴체 금지: gf-local 페르소나 register를 hapsyo(합니다체)로 바꾸고, 페르소나 문체 검증에서 eumseum을 허용하지 않는다(모든 페르소나). 말투 일관 검사는 합니다체 기준으로 동작(합니다체 글에서 음슴체·해라체 끝맺음 → 합니다체로 고쳐 쓰기, 기계 변환은 명시 허용 목록만: ~함→~합니다, ~임→~입니다, ~있음→~있습니다, ~없음→~없습니다, ~됨→~됩니다 등 확실한 것만, 나머지 LLM). 페르소나 문체가 DB/시드로 복제되는지 확인하고, 데이터 변경 스크립트 실행이 필요하면 실행하지 말고 handoff에 적는다.
- 완료: 회귀 테스트 — restateLate delete/merge가 본문에 반영, 소제목 소실 원인 회귀, 실측 제목 거절·정상 제목 통과, 병합 응답 변형 파싱, '짚어봄' 메타 삭제(내용 문장 유지), gf-local register=hapsyo·eumseum 페르소나 검증 실패, 합니다체 글의 '~함/~임' 끝맺음 교정. `npm test`·`npm run typecheck` 통과.

### ai-social-title-recover
- 배경: 58da7fd 뒤 llama.cpp 재실행 2회 폐기 — 1회 deadline(40분, 로컬 LLM 타임아웃), 2회 `outline-failed: 제목 형식 위반: 출처 읽기형 제목`. gf-local 문체가 titleStyle=log·intro=self-define("예: 읽고 정리한 메모, 따라가 본 기록")·motive "메모해 두려고"라 모델이 계속 읽기형 메모 제목을 만든다.
- 요구: (1) 개요 단계에서 제목만 titleViolations에 걸려 재시도가 다 실패하면 글 전체를 폐기하지 말고, 개요 나머지는 살리고 제목만 LLM 1회 재생성(위반 사유·금지 예시를 주고, 재생성 제목도 titleViolations 검사; 실패하면 그때 폐기). 다른 개요 위반은 기존대로. (2) gf-local 문체 정리: titleStyle을 메모형이 아닌 것으로(plain 또는 claim), INTRO_GUIDE self-define 예시에서 "읽고 정리한 메모·따라가 본 기록" 제거(대상 중심 규정 예시로), TITLE_GUIDE log 예시도 읽기·따라가기 행위 없는 형태로. gf-local writer.motive의 "메모해 두려고"는 유지 가능하나 제목 유도가 없게. 다른 페르소나 문체·gpters 요소는 바꾸지 않는다(필요하면 handoff 제안). (3) 개요가 소비하는 호출·시간을 handoff에 산정(재생성 +1).
- 완료: 회귀 테스트 — 개요 제목만 위반이 남는 모킹에서 제목 재생성으로 개요 통과, 재생성도 위반이면 outline-failed, gf-local titleStyle≠log, self-define·log 안내에 '읽고 정리한'·'따라가 본' 없음. `npm test`·`npm run typecheck` 통과.

### ai-social-cross-repeat
- 배경: t51RKIwn6Hk(draft-1795632064811-5gic71). (a) "llama.h에서 llama_set_warmup과 35개의 더 이상 사용되지 않는 함수…제거되었습니다"(버전 절) ↔ "릴리스 노트에 따르면 35개의 deprecated 함수와 llama_set_warmup 등이 제거되어…수정이 필요합니다"(한계 절) — 절 간 반복인데 dedup은 절 안만, 편집자는 지적 못 함. (b) "모든 모델의 속도 향상을 보장하지는 않는다"가 한계 절과 결론 절에 반복(결론 요약 면제에 걸림). (c) 결론 "주요 버전 증가는 공개 C API의 파괴적인 변경 사항이 있을 때 트리거됩니다"가 버전 절 "./include 내의 공개 C API에 대한 파괴적 변경은 MAJOR 버전 상승을 의미합니다" 재진술 — 편집자 repeat delete가 "근거 표식 F34 없음"으로 거절, 병합은 조건 "있을 때" 손실로 실패. (d) heading-echo "llama-server의 보안 관련 변경 사항이 있습니다"(소제목 '서버 보안 강화 및 새로운 엔드포인트') delete가 "근거 표식 F7,F13 없음"으로 거절.
- 요구: (1) 절 간 반복 후보를 기계로 고른다 — 다른 절의 두 문장이 드문 토큰(수치+단위 "35개", 코드 식별자 llama_set_warmup, 플래그 등)을 2개 이상 공유하거나 내용어 겹침이 높으면 재진술 판정(기존 restate/voiceDedup 판정기 재사용)에 넣어 뒤 문장을 삭제·병합. 뒤 문장에만 있는 정보(예: "기존 코드를 쓰는 애플리케이션은 수정이 필요")는 병합으로 보존(mergeLosses 기준). (2) 결론 면제는 사실 재진술(마커 있는 factual 문장·앞 절 사실과 같은 요지)에는 적용하지 않는다 — 결론은 판단·요약 voice 1문장만 면제. (3) 편집자 delete 표식 검사: heading-echo 문장의 표식은 같은 문단(없으면 같은 절)의 다음 사실 문장으로 옮겨 붙이거나(그 문장 근거가 같은 출처일 때), 그 출처가 글의 다른 문장에도 인용돼 있으면 버려도 된다. repeat delete는 겹치는 앞 문장이 같은 출처(S-id, 카드→출처 매핑)를 인용하면 표식을 버려도 된다(앞 문장에 같은 출처 표식 보강). 출처가 글에서 사라지는 삭제는 계속 거절. (4) 위 4건(a~d)을 실측 원문 그대로 픽스처로 회귀 테스트.
- 완료: 회귀 테스트 — (a) 35개 함수 쌍이 1회만 남고 "수정이 필요" 정보 보존, (b)(c) 결론의 사실 재진술이 후보가 되어 정리, 결론 voice 요약 1문장은 유지, (d) heading-echo 삭제 적용·표식 이전/폐기 규칙, 출처가 사라지는 삭제는 거절. 절 간 후보 추가로 늘어나는 LLM 호출 수 handoff에 산정. `npm test`·`npm run typecheck` 통과.

### ai-social-meta-register
- 배경: t51RKIwn6Hk 한계 절 "ggml 사본 일치 조건과 성능 관련 문서를 보니 몇 가지 걸리는 점이 있습니다. 또한 MoE 모델의 expert가…" — 내용 없는 리드 메타가 남고 다음 문장이 "또한"으로 시작. 편집자 grammar replace가 "우선시해야 합니다"→"우선시해야 함"(음슴체)로 바꿨고, 리뷰 수정(fix)도 "제공됨"을 만들었다(늦은 register fix가 되돌림).
- 요구: (1) "~를 보니/~를 읽어 보니/~를 살펴보니 (몇 가지) 걸리는/눈에 띄는/짚을 점이 있습니다"처럼 뒤 문장을 예고만 하는 리드 메타를 기계 삭제(isSourceReadingMeta 계열 확장, 역할 보호 유지). 내용이 있는 판단 문장("~가 가장 눈에 띄었습니다" 같은 도입 소감)은 지우지 않는다. (2) 삭제·병합으로 문단 첫 문장이 된 문장 앞의 이음 접속어("또한", "그리고", "이와 함께", "한편" 등)를 제거. (3) 편집자 replace·리뷰 수정 LLM 결과의 끝맺음이 페르소나 말투(코드의 register)와 다르면 그 자리에서 register-fix로 교정하거나 거절, 그리고 해당 프롬프트에 말투를 코드 register 기준으로 명시(DB의 옛 tone 문구가 끼어드는지 확인, 끼어들면 코드 기준 우선). (4) 실측 문장 픽스처로 회귀 테스트.
- 완료: 회귀 테스트 — 리드 메타 삭제 + 뒤 문장 "또한" 제거, 도입 소감 문장 보존, 편집자 replace가 음슴체를 만들면 합니다체로 교정/거절, 리뷰 수정 프롬프트에 코드 register 반영. `npm test`·`npm run typecheck` 통과.

### ai-social-outline-structure
- 배경: 2bc7968 뒤 llama.cpp 재생성(publish=false) 3회 중 2회가 `outline-failed: 블로그 구조 위반: 장단점·한계·걸리는 점 섹션(role: tradeoff)이 필요하다`(3번 재시도 모두 같은 위반), 1회 deadline. gf-local frames=[steps, finding-log]이고 pickFrame은 topic URL 해시라 같은 주제는 늘 같은 틀. steps 틀 문구("1단계·2단계… → 막힐 만한 곳 '문제 1:' → 결론 2가지")에는 장단점·한계 단계가 없어 개요 규칙(tradeoff 필수)과 충돌하는 것으로 보인다(확인 필요).
- 요구: (1) 원인 확인 — llama.cpp 주제가 어떤 틀을 받는지, 각 틀 문구가 tradeoff·opinion을 요구하는지 표로 handoff에. 틀 문구가 구조 규칙과 충돌하면 문구를 고쳐(예: steps의 "막힐 만한 곳"을 tradeoff 섹션으로 명시, 결론을 opinion으로) 모든 틀이 intro·tradeoff·opinion 역할과 맞게. (2) 회복 경로: 개요 재시도 끝에 남은 위반이 구조 위반 중 tradeoff/opinion 누락·opinion 위치뿐이면 글을 버리지 말고 개요를 살린다 — LLM 1회로 누락 섹션만 추가(원문 제약·주의 문장 후보와 카드 근거를 주고, 추가 섹션의 factIds도 validateOutline 검사), opinion 위치는 기계로 끝에 옮김. 재생성 후에도 위반이면 그때 폐기. 첫 시도부터 이 위반뿐이면 남은 재시도 대신 바로 회복(title-recover와 같은 방식, deadline 완화). (3) 개요 단계 로그(`[outline] 시도 N 실패`)가 실행 로그(콘솔)에 남는지 확인하고, 안 남으면 남게 한다(진단용). 호출 증가 산정을 handoff에.
- 완료: 회귀 테스트 — tradeoff 누락만 남는 모킹에서 섹션 추가로 개요 통과, 추가도 위반이면 outline-failed, opinion이 마지막이 아니면 기계 이동, 모든 틀 문구가 tradeoff·opinion과 충돌하지 않음. `npm test`·`npm run typecheck` 통과.

### ai-social-title-review-recover
- 배경: fa5408c 뒤 llama.cpp 재생성(publish=false, draft-1795675949607-2e7qwb, 본문 3572자)이 `"llama.cpp v1.0.0, 시맨틱 버저닝과 FP8 캐시로 달라진 로…": 제목: 리뷰어: overstated (출처는 'stronger foundation'·'significant milestone'… '달라진 기준점'으로 일반화·과장)`로 폐기. 본문은 멀쩡했고, 제목 거절로 dedup·편집자 단계 기록(review)이 비어 있다. 또 본문에 "문서상으로는./include 디렉터리의…"처럼 의견 표지(opinionMarkers "문서상으로는") 뒤 공백 없이 다음 토큰이 붙었다(마침표도 끼어 있음).
- 요구: (1) 원인 확인 — 제목 리뷰어 판정이 어디서(verify.ts 평가 루프의 제목 문장 처리 등) 폐기 사유가 되는지, 왜 수정(fix) 라운드에서 제목이 고쳐지지 않는지. (2) 회복: 검수에서 남은 위반이 제목뿐이면(제목 기계 위반·리뷰어 unsupported/overstated) 글을 버리지 말고 제목만 LLM 1회 재생성(위반 사유·리뷰어 note·TITLE_RULES_TEXT·본문 소제목·근거 카드 주고), 새 제목을 titleViolations + 리뷰어(제목만) 재검토로 통과해야 채택; 실패하면 그때 폐기. 본문 문장은 건드리지 않고, 제목 위반 때문에 뒤 단계(dedup·편집자)가 건너뛰어지지 않게. 호출 산정 handoff에. (3) 의견 표지 붙음: 표지 삽입·생성 결과에서 "표지 + 마침표/문자" 붙음("문서상으로는./include", "문서상으로는이")을 기계로 "문서상으로는 ./include"처럼 띄우고 끼어든 마침표 제거 — 어디서 생기는지(compose·polish·편집자 등) 확인해 원인 쪽을 고친다. (4) 실측 문장 회귀 테스트.
- 완료: 회귀 테스트 — 제목만 리뷰어 overstated인 모킹에서 제목 재생성으로 passed, 재생성도 위반이면 discarded, 제목 재생성 경로에서도 dedup·편집자 단계가 돈다, "문서상으로는./include" → "문서상으로는 ./include". `npm test`·`npm run typecheck` 통과.

### ai-social-heading-keep
- 배경: A3qiz17fMSw(draft-1795684966416-t88goh, gf-local). review.fixes에서 (1) 회복으로 추가된 tradeoff 절 소제목 "1.0.0 업그레이드 시의 호환성 및 성능 검증 부담"이 리뷰어 overstated(F16 jinja 카드가 '성능 검증 부담'을 뒷받침 못 함)로 after=null 삭제 → headingGaps "소제목 없는 절 6(tradeoff)", 본문에서 한계 문단이 앞 절 "ggml 백엔드와 아키텍처 지원"에 붙어 보임. (2) opinion 소제목 "온프레미스 엔지니어의 시각"이 overstated로 "하위 개발자와 패키지 유지보수자를 위한 공식 호환성 계약을 설정했습니다"(사실 문장)로 교체됨. (3) editorPass heading-echo delete 2건 거절: "서버 보안과 API 정리는 온프레미스 환경에서 직접 신경 써야 할 지점입니다."(소제목 '서버 보안과 API 정리'), "메모리 효율과 추론 성능 측면에서는 FP8 KV 캐시와 MoE 전문가 캐시 관련 변경이 눈에 띕니다."(소제목 '메모리 효율과 추론 성능 관련 변경') — 사유 "내용어가 남는 문장에 없음: 온프레미스, 환경, 직접, 신경 / 측면, 눈에, 띕니".
- 요구: (1) intro 아닌 절의 소제목은 검수에서 삭제하지 않는다 — 소제목 위반(리뷰어 unsupported/overstated·기계 위반)이면 소제목만 LLM 1회 재생성(절 본문 문장·역할·위반 사유, 명사구·짧게·새 사실 없이), 재생성도 위반이면 역할별 기본 소제목(예: tradeoff "걸리는 점과 한계", opinion "정리하며" 등 사실 주장 없는 말)으로. tradeoff·opinion처럼 판단 역할 절의 관점형 소제목("~의 시각", "걸리는 점")은 사실 주장이 아니므로 리뷰어 근거 대조를 완화하거나 기본 소제목 대체 대상으로. (2) 소제목 수정(fix) 결과가 문장형(끝이 ~습니다/~니다/~다/~요/~함/~임 등 서술 어미, 또는 지나치게 긴 길이)이면 채택하지 않는다(titleViolations/headingViolations 계열에 넣고, 1)의 경로로). (3) heading-echo delete 판정: 문장이 소제목 낱말로 시작하거나 소제목 내용어를 대부분 담고, 마커 없는 비사실(voice) 문장이며, 남는 낱말이 일반 서술어(측면·눈에 띕니다·지점입니다·신경 써야 등)이거나 글의 다른 문장에도 있는 낱말(예: 온프레미스·환경)뿐이면 삭제 허용. 이름·수치·코드 식별자 같은 정보 낱말을 잃으면 계속 거절. (4) 실측 문장 회귀 테스트.
- 완료: 회귀 테스트 — tradeoff 소제목 overstated에서 소제목이 재생성 또는 기본 소제목으로 남음(삭제·headingGaps 없음), opinion 소제목 fix가 문장형이면 거절되고 명사구 소제목 유지, 위 heading-echo 2문장 삭제 적용, 정보 낱말을 잃는 heading-echo 삭제는 거절. 호출 산정 handoff. `npm test`·`npm run typecheck` 통과.

### ai-social-late-merge
- 배경: A3qiz17fMSw. restateLate가 "API 측면에서는 llama.h에서 llama_set_warmup, 35개의 더 이상 사용되지 않는 함수, defrag_thold 및 --defrag-thold가 제거되었습니다."(서버 절) ↔ "릴리스 노트에 따르면 35개의 deprecated 함수와 llama_set_warmup이 제거되었고, 이미지·오디오 코드가 mtmd로 통합되었습니다."(보강된 tradeoff 절) 쌍을 merge로 판정했지만 `merge-rejected: 병합문이 원 문장의 정보를 빠뜨림: 부정 "않는" / 조건 "따르면"`으로 두 문장이 다 남음. 또 다른 쌍(MoE expert CPU 경로)도 `이름 "MoE"` 손실로 거절. 그리고 review.reinforced=["tradeoff"] 보강으로 생긴 tradeoff 절에 한계가 아닌 사실 "CI 인프라 측면에서는 HF Buckets 및 HF Jobs를 사용해 … 용량을 확장하고 있습니다."가 끼어 있음.
- 요구: (1) mergeLosses/lostQualifiers 오판 교정 — "~에 따르면/~에 의하면/~에서는" 같은 출처 표기는 조건이 아님, "더 이상 사용되지 않는(deprecated)"처럼 용어 대응으로 표현이 바뀐 부정은 손실 아님(대응 표: deprecated↔더 이상 사용되지 않는/폐기된 등 작은 결정 표), 이름이 병합문에 남아 있거나 다른 형태(대소문자·한영)로 있으면 손실 아님 — 원인을 실측 병합문으로 확인 후 고친다. (2) restateLate merge가 손실로 거절되면 손실 사유를 주고 1회 재병합, 그래도 거절이면 뒤 문장에서 앞 문장에 이미 있는 부분만 뺀 축약(뒤 문장 고유 정보 "이미지·오디오 코드가 mtmd로 통합" 보존)을 시도하거나 원문 유지 — 어느 경우든 정보 손실 없이. (3) 보강(reinforce) tradeoff 절 생성 프롬프트에 "각 문장은 한계·비용·주의·불확실성을 말할 것, 다른 절에 이미 나온 사실 재진술 금지"를 넣고, 보강 결과 중 한계·주의 신호가 없는 단순 사실 문장(CI 문장 류)은 버린다(역할 보호: 절 voice가 0이 되면 유지). (4) 실측 문장 회귀 테스트.
- 완료: 회귀 테스트 — 35개 함수 쌍이 병합/축약돼 1회만 남고 mtmd 정보 보존, '따르면'·'않는'(deprecated) 손실 오판 없음, 진짜 조건·부정 손실은 계속 거절, 보강 tradeoff에서 CI 문장류 제거·한계 문장 유지. 호출 산정 handoff. `npm test`·`npm run typecheck` 통과.

### ai-social-tense-distort
- 배경: cS9c40pwXwc(draft-1795724857333-c70366, gf-local, vLLM v0.34.0). 본문 "이 과정에서 gpu_memory_utilization 기본값 0.92로 설정해 추정 오차를 흡수할 8%의 여유 공간을 남겼습니다."는 원문이 **이전** 기본값(0.92, 8% 여유)을 말한 것인데 현재 동작처럼 씀. 도입부 "gpu_memory_utilization 기본값이 1.0으로 변경"과 모순. 리뷰어 판정은 supported, cardIds [], note "S3 원문이 이전 기본값 0.92와 8% 여유 공간을 직접 서술" — note 자체가 '이전'이라 했는데 통과.
- 요구: (1) 원인 확인: 이 문장이 어디서 생겼는지(compose·병합·수정), 왜 마커 없는 factual 문장이 supported로 통과했는지. (2) 시제·시점 왜곡 판정: 리뷰어 note/원문 quote가 이전·기존·예전·previously·was·used to·before·old default 등 과거 상태를 가리키는데 문장은 과거 표지(이전·기존·예전·원래·~였던) 없이 현재·새 동작으로 서술하면 distorted(수정 경로로 "이전에는 ~였습니다"처럼 고치거나 삭제). 기계 판정(리뷰어 note 신호어 + 문장 시점 표지 부재) 우선, 리뷰어 프롬프트에도 "이전 값과 새 값의 시점 구분" 규칙 추가. (3) 같은 설정 이름에 글 안에서 서로 다른 기본값을 현재로 말하는 문장 쌍(예: '기본값이 1.0' ↔ '기본값 0.92로 설정')을 기계로 찾아 리뷰 위반으로(시점 표지 있으면 통과). (4) 실측 문장 회귀 테스트.
- 완료: 회귀 테스트 — 실측 0.92 문장이 distorted로 걸려 고쳐지거나 삭제, '이전 기본값은 0.92였습니다'는 통과, 같은 설정 다른 기본값 현재형 쌍 검출, 시점 표지 있으면 통과. `npm test`·`npm run typecheck` 통과.

### ai-social-setting-repeat
- 배경: cS9c40pwXwc. (a) "문제 1" 절 끝 "vLLM 0.34.0에서는 기본 --block-size가 16에서 64 토큰으로 증가했으며, Prefix Caching은 전체 블록만 재사용하므로 40-token 시스템 프롬프트처럼 짧은 공유 접두어는 64 토큰 블록에서 재사용되지 않습니다." ↔ 바로 다음 "문제 2: Block Size 변경과 Prefix Caching" 첫 문장 "--block-size 기본값이 16에서 64로 변경되었습니다." (b) 설치 절 "ROCm 7.2 이미지는 제거되었으므로 ROCm 10.0 아티팩트로 이동해야 합니다." ↔ 문제 3 "ROCm 7.2 이미지 제거로 AMD 환경에서는 ROCm 10.0으로 업그레이드가 필수입니다." 드문 토큰(--block-size·16·64 / ROCm 7.2·10.0)을 2개 이상 공유하는데 절 간 재진술 후보로 처리되지 않음(review.dedupTrace.restate/restateLate 확인).
- 요구: (1) 원인 확인(후보 선정·예산 트림·판정·적용 중 어디서 빠졌는지, 병합으로 뒤늦게 생긴 문장인지). (2) 고친다: 이런 쌍은 뒤 문장(또는 해당 주제를 소제목으로 가진 절이 있으면 그 절이 아닌 쪽)을 삭제·병합, 고유 정보(AMD 환경·업그레이드 필수 등)는 보존. 주제 절(소제목에 그 설정 이름이 있는 절)에 정보를 모으는 쪽을 우선. (3) 실측 문장 회귀 테스트.
- 완료: 회귀 테스트 — block-size 쌍·ROCm 쌍이 각 1회만 남고 고유 정보 보존, 무관한 쌍(같은 수치만 공유) 오탐 없음. `npm test`·`npm run typecheck` 통과.

### ai-social-context-fragment
- 배경: cS9c40pwXwc. (a) 설치 절 "vLLM 0.34.0은 Apache 2.0 라이선스로 PyPI에서 제공됩니다. <pip 설치 명령 조각(-U vllm)>. 특정 버전 고정 시에는 아래 명령을 사용합니다." — 셸 명령이 산문 문장으로 끼어 있음(실측 body 참고). (b) "전용 추론 GPU에서는 데스크톱 그래픽 카드가 데스크톱을 구동할 때 발생하는 메모리 가변성을 피할 수 있습니다." — 원문 전제("데스크톱도 구동하는 GPU는 워밍업 중 가용 메모리가 적어 캐시가 작아질 수 있다")가 글에 없어 무엇을 피하는지 알 수 없음. (c) "16 토큰 블록 크기에서는 같은 프롬프트에서 32 토큰을 재사용할 수 있습니다." — 40-token 예시가 앞 절로 병합돼 분리되며 맥락을 잃음.
- 요구: (1) 산문 속 명령 조각(문장 전체가 셸 명령·코드 형태, 한국어 서술 없음)을 기계로 찾아 코드 줄($ 접두 줄)로 분리하거나, 같은 명령이 이미 코드 줄로 있으면 삭제. (2) 맥락 손실: 지시·대조 전제가 필요한 문장(비교 대상·원인이 빠진 문장)이 원문 카드의 전제 문장 없이 남으면 — 같은 카드 근거로 전제를 앞에 보충(LLM 1회 병합, 기존 mergeLosses·재검증)하거나 삭제. 병합·이동 단계(restateLate 등)가 예시를 옮겨 뒤에 남은 문장의 지시 대상이 사라지면 orphan으로 표시해 기존 repairOrphans 경로로. 원인(어느 단계에서 전제가 빠졌는지) 확인. (3) 실측 문장 회귀 테스트.
- 완료: 회귀 테스트 — 명령 조각이 코드 줄로 분리/중복 삭제, 데스크톱 GPU 문장은 전제 보충 또는 삭제, 32 토큰 문장은 예시와 함께 남거나 정리됨, 정상 문장 영향 없음. `npm test`·`npm run typecheck` 통과.

### ai-social-command-token
- 배경: pfDlGcIHonQ(draft-1795732024713-6ma2k9, gf-local, Ollama MLX). 실행 절의 코드 줄 `$ <엔진> run gemma4:12b-mlx`가 원문(ollama.com/blog/mlx-performance)에 글자 그대로 있는데(오케스트레이터 확인), review.fixes에서 "기계 대조: 이름 \"b-mlx\"이(가) 근거 원문에 없음" + "명령 줄이 근거 출처 원문의 명령과 글자 그대로 같지 않다"로 걸려 산문으로 바뀌었다가 결국 삭제(after=null). 본문에는 "MLX 엔진으로 모델을 실행하려면 최신 버전의 Ollama를 다운로드한 후 특정 명령어를 사용합니다."만 남아 명령 없는 예고 문장이 됐다.
- 요구: (1) 원인 확인: 이름 토큰 추출이 '12b-mlx'(수치+문자 태그)에서 'b-mlx'를 뽑는 곳, 코드 줄 원문 대조가 왜 실패했는지(원문 HTML 코드 블록 추출·정규화). (2) 고친다: 모델 태그·명령 인자 토큰(콜론·하이픈·숫자 포함)을 통째로 다루고, 코드 줄은 원문 코드 블록/인라인 코드와 정규화(공백·프롬프트 기호) 비교. 원문에 있는 코드 줄은 산문으로 바꾸거나 지우지 않는다. (3) 코드 줄이 삭제돼 "다음 명령/아래 명령/특정 명령어를 사용합니다" 같은 예고 문장만 남으면 그 예고 문장을 삭제하거나 명령 없는 서술로(LLM 없이 삭제 우선). (4) 실측 문장 회귀 테스트(원문 HTML 조각 픽스처 포함). 테스트 문자열에 엔진 실행 명령이 들어가면 셸이 아니라 파일 편집 도구로만 쓴다.
- 완료: 회귀 테스트 — 'gemma4:12b-mlx'에서 'b-mlx' 미추출, 원문에 있는 코드 줄 유지, 원문에 없는 명령은 기존대로 거절, 코드 줄이 사라진 예고 문장 정리. `npm test`·`npm run typecheck` 통과.

### ai-social-fix-dup
- 배경: pfDlGcIHonQ. review.fixes에서 "README에 적힌 설치 및 실행 명령은 다음과 같습니다."(출처 종류 오류)의 수정 결과가 "자료에서는 업데이트 후 서버를 재시작하지 않으면 이전 바이너리가 계속 사용된다고 안내합니다"가 되어, 바로 다음 문단 "Ollama 업데이트 후 실행 중인 서버 프로세스는 재시작할 때까지 이전 바이너리를 유지합니다."와 같은 내용이 연달아 남음(dedup·편집자가 못 잡음).
- 요구: (1) 수정(fix)·고쳐 쓰기 결과를 채택하기 전에 글의 다른 문장과 근접 중복(isNearDuplicate·restatement 기준)인지 검사 — 중복이면 그 수정은 삭제로 처리(원 문장이 역할상 꼭 필요하면 원 위반 처리 규칙대로). (2) 왜 뒤 단계 dedup(절 안·절 간·restateLate·편집자)이 이 인접 쌍을 놓쳤는지 확인하고 고친다. (3) 실측 문장 회귀 테스트.
- 완료: 회귀 테스트 — 실측 수정 결과가 중복으로 걸려 삭제, 중복 아닌 수정은 그대로 채택, 이 인접 쌍이 dedup에서도 잡힘. `npm test`·`npm run typecheck` 통과.

### ai-social-voice-meta
- 배경: pfDlGcIHonQ. editorPass meta 지적 다수가 "남는 문장(overlaps)이 지정되지 않음"으로 거절되어 빈 문장·메타 문장이 남음: 도입 "…확인하기 위해 자료에서 관련 내용을 정리하며 문서에 적힌 '변경'의 실체가 무엇인지 확인합니다."(읽기 메타), "이 부분은 문서상으로는 명확한 경계선이 그어져 있는 것으로 보입니다.", 그리고 "v0.40.0에서 '기본 전환'이 의미하는 바는 명확합니다."(예고). 또 근거 없는 남의 경향 일반화 voice: "여기서 좀 걸리는 것은 많은 사용자들이 '새로운 런타임'을 '더 적은 메모리 사용'과 동일시하는 경향입니다.", "이 변경의 영향을 받지 않는 사용자들이 생각보다 많다는 점을 문서에서 확인할 수 있습니다." 단독 문단 "참고로 Ollama 블로그는 M5 칩에서의 GPU Neural Accelerators 활용도 언급합니다."(내용 없이 언급만 전함).
- 요구: (1) 편집자 meta delete는 overlaps가 없어도 — 마커 없는 비사실 voice 문장이고 드문 토큰(이름·수치·식별자)이 없거나 글 다른 곳에 다 있으면 — 삭제 허용(역할 보호 유지: 절 voice 0·opinion 마지막 voice 등). 사실 문장(마커·수치 있는 문장)을 meta로 지적하면 계속 거절. (2) 남의 인식·경향·다수 일반화("많은 사용자들이 ~하는 경향", "~가 생각보다 많다", "대부분 ~라고 생각") 문장은 근거 없으면 voice여도 unsupported(기계 판정 + 리뷰어 프롬프트 규칙) → 수정/삭제. (3) "참고로 X는 Y도 언급합니다/다룹니다"처럼 내용 없이 언급 사실만 전하는 문장은 카드 근거로 내용을 한 문장으로 쓰거나(기존 수정 경로) 삭제. (4) 실측 문장 회귀 테스트.
- 완료: 회귀 테스트 — 실측 메타 3문장 삭제, 사실 문장 meta 지적은 거절 유지, 역할 보호 유지, 일반화 2문장 unsupported 처리, '참고로 …언급합니다' 정리. `npm test`·`npm run typecheck` 통과.

### ai-social-truncation-retry
- 배경: LM Studio 0.4 글 4회 시도 중 2회가 `pipeline-error: reasoning 모드 응답이 비었다(thinking 잘림 가능성)` / `…토큰 상한(length)에서 끊겼다`로 폐기(draft-1795735498899-6c8lfc, draft-1795741000636-ganam4). `LlmClient.chat`(src/llm/llm-client.ts)은 ReasoningTruncatedError에도 같은 요청(같은 max_tokens)을 한 번 더 보낼 뿐이라 같은 이유로 또 끊기고, writer/run.ts가 예외를 받아 글 전체를 폐기. 4번째 실패는 outline 제목 재생성 직후 호출.
- 요구: (1) ReasoningTruncatedError(빈 답·length·닫히지 않은 think)이면 재시도에서 max_tokens를 키운다(예: 2배, 상한은 컨텍스트 131072 안에서 입력 길이 고려한 안전값). 시간 초과·HTTP 오류 등 다른 실패는 기존 재시도 동작 유지. 예산(RunBudget 호출 상한·남은 시간)과 호출 수 집계가 어긋나지 않게. (2) 어느 writer 호출이 끊겼는지 확인(호출별 maxTokens가 thinking 분량에 비해 작은 곳 — outline·제목 재생성·리뷰어 등)하고, 작게 잡힌 곳은 기본값을 적정하게. (3) 회복 가능한 단계(제목 재생성·편집자 패스·다듬기·병합 판정처럼 실패해도 원래 결과를 유지할 수 있는 단계)에서 잘림이 끝까지 나면 글 전체를 폐기하지 말고 그 단계만 건너뛰고 기록(review 또는 로그). 필수 단계(사실 카드·섹션 작성·최종 리뷰)는 기존대로 실패. 어떤 단계를 회복 가능으로 봤는지 handoff에 표로. (4) 회귀 테스트(모킹: 첫 응답 length → 늘린 상한으로 성공, 회복 가능 단계 잘림 → 글 계속, 필수 단계 잘림 → 폐기).
- 완료: 회귀 테스트 통과, 잘림 재시도 시 max_tokens가 커짐을 확인, 다른 오류 재시도 동작 불변, 회복 가능 단계 잘림이 pipeline-error 폐기로 이어지지 않음. `npm test`·`npm run typecheck` 통과.

### ai-social-stage-budget
- 배경: LM Studio 0.4 글 2·3번째 시도가 검수(verify) 단계에서 `deadline`(WRITER_DEADLINE_MS 기본 40분)으로 폐기(draft-1795737911264-e25yyw, draft-1795740329597-0sd0vn). 최근 작업들이 verify에 LLM 호출(병합 재시도·맥락 보충·이음 등)을 더했고, 호출 타임아웃이 남은 시간으로 깎여(`timed out after 4803ms`) 마지막 호출들이 연달아 실패.
- 요구: (1) 단계별(facts·outline·compose·verify 하위 단계·편집자·이미지 등) 경과 시간·LLM 호출 수를 기록(draft review 또는 trace 필드, 대시보드 노출은 선택). (2) 선택 단계(다듬기·병합 재시도·편집자 패스·dedup 추가 판정 등 건너뛰어도 원 문장이 남는 단계)는 남은 시간이 필수 마무리(최종 리뷰·content-gate·발행)에 필요한 예약분보다 적으면 건너뛰고 기록. 예약분은 실측 근거(이번 기록 또는 테스트 모킹 기준)로 설정값화. 필수 검증을 생략해 미검증 문장을 발행하는 경로는 만들지 않는다. (3) 호출 타임아웃이 남은 시간으로 수 초까지 깎이는 경우 그 호출을 보내지 않고 건너뛰기(선택 단계) 또는 즉시 deadline. (4) 회귀 테스트(모킹 시계·예산: 시간 부족 시 선택 단계 생략 후 passed, 필수 단계 시간 부족은 deadline 폐기, 기록 필드 채워짐). 기본 WRITER_DEADLINE_MS 변경이 필요하면 근거와 함께 handoff에 제안(설정 기본값 변경은 해도 됨, 근거 필수).
- 완료: 회귀 테스트 통과, 단계별 기록 존재, 시간 부족 시 선택 단계 생략으로 글이 deadline 폐기되지 않음, 필수 검증 생략 경로 없음. `npm test`·`npm run typecheck` 통과.

### ai-social-closing-register
- 배경: M9yEBLWTdTw(draft-1795755200553-e1mma8, gf-local, LM Studio 0.4, 합니다체 페르소나). 본문 마지막 단독 문단이 "최종 판단은 직접 확인해서." — 미완결·음슴체 같은 조각 문장. Bryan: "음슴체는 쓰지 말라고 했는데?? 수정해." 원인: `ai-social/src/personas/blog-styles.ts` CLOSING_GUIDE.generalization이 `"최종 판단은 직접 확인해서"라는 단서`를 따옴표로 주어 모델이 그대로 베낌. 말투 검사(register-fix.ts findRegisterMismatches/conformRegister)는 "~해서."(연결어미)로 끝난 문장을 어느 분류에도 넣지 않아 통과.
- 요구: (1) CLOSING_GUIDE·blog-styles.json의 예시 문구를 페르소나 말투와 무관한 지시문(따옴표 인용 없이, 또는 말투별 완결 문장)으로 바꿔 미완결 조각을 베끼지 않게. 다른 마무리 지침·프롬프트에도 같은 미완결 인용("~해서", "~하고" 등으로 끝나는 따옴표 예시)이 있으면 함께 정리. (2) 기계 검사: 문장(특히 마지막 문단·단독 문단)이 연결어미(~해서/~하고/~하며/~지만/~는데/~면 등)나 명사·명사형으로 마침표 앞에서 끝나는 조각이면 말투 위반(register 대상)으로 잡아 — 결정적으로 고칠 수 있으면(예: "~해서." → 앞 맥락상 "~해서 내리시기 바랍니다"처럼 억지 생성 금지; 결정적 변환이 없으면) 기존 수정 경로(LLM 고쳐 쓰기·재검증)로, 그것도 실패하면 그 문장 삭제(내용 없는 단서 문장이므로). 코드 줄·제목·소제목·이미지 줄·참고 목록은 제외. 음슴체(~함/~임/~됨/~듯) 기존 교정이 발행 직전 최종 단계에서도 다시 돌아 0개임을 보장(이미 그렇다면 테스트로 고정). (3) 실측 문장 회귀 테스트("최종 판단은 직접 확인해서."가 남지 않음, 정상 합니다체 문장·"~해서 ~합니다" 완결 문장 오탐 없음, 코드 줄 제외).
- 완료: 회귀 테스트 통과, 지침에서 미완결 인용 제거, 조각 문장이 발행 본문에 남지 않음. `npm test`·`npm run typecheck` 통과.

### ai-social-foreign-unit
- 배경: 2cVsTG13o7s(draft-1795759887193-qkt9uz, gf-local, LM Studio 0.4). 초안은 `curl -s http://127.0.0.1:3013/api/drafts/draft-1795759887193-qkt9uz`로 읽지 말고, 오케스트레이터가 저장한 사본 `/private/tmp/claude-503/-Users-server-src-goodfriends/4a16ebf1-c468-4dde-ae1a-5c797535edd4/scratchpad/draft-lms6.json`을 읽는다(review 필드 포함). 본문 "GPT-OSS 20B 모델은 자체적으로 12Гб 이상의 비디오 메모리를 차지하여…" — habr(러시아어) 원문의 키릴 단위 'Гб'가 그대로 들어감.
- 요구: (1) 원인 확인(카드 추출·작성·기계 대조 중 어디서 통과했는지; 수치 대조가 '12Гб'를 어떻게 다뤘는지). (2) 본문 문장 안의 키릴·그리스 등 한글·라틴 외 문자 토큰을 검출. 단위(Гб/ГБ/Мб/МБ/Тб/кб/тыс. 등)는 결정적으로 표준 단위(GB/MB/TB/KB)로 치환(수치 대조가 같은 값으로 보게), 그 밖의 외국 문자 낱말은 리뷰 위반으로 고쳐 쓰기 경로(번역·삭제). 참고 목록·URL·코드 줄·고유명사 인용은 제외. 카드 단계에서도 같은 정규화를 적용해 수치 대조가 어긋나지 않게. (3) 실측 문장 회귀 테스트.
- 완료: '12Гб'→'12GB'로 발행, 외국 문자 낱말 검출, 참고 목록의 러시아어 제목은 유지, 수치 대조 정상. `npm test`·`npm run typecheck` 통과.

### ai-social-para-split
- 배경: 2cVsTG13o7s(draft-1795759887193-qkt9uz, gf-local, LM Studio 0.4). 초안은 `curl -s http://127.0.0.1:3013/api/drafts/draft-1795759887193-qkt9uz`로 읽지 말고, 오케스트레이터가 저장한 사본 `/private/tmp/claude-503/-Users-server-src-goodfriends/4a16ebf1-c468-4dde-ae1a-5c797535edd4/scratchpad/draft-lms6.json`을 읽는다(review 필드 포함). 문단이 주어 없는 이어짐 문장으로 시작: "요청마다 다른 크기를 허용하며, 요청 간 자원을 고정된 분할 없이 동적으로 분배합니다."(앞 문단 끝 Unified KV Cache 문장의 연속), "이전 응답 ID를 전달하여 대화를 이어갈 수 있으며…"(앞 문단 끝 /v1/chat 문장의 연속). 앞 문장과 한 덩어리인데 문단이 끊김.
- 요구: (1) 원인 확인(compose의 문단 나누기, 병합·이동·dedup 뒤 문단 재구성, 편집자 패스 중 어디서 끊기는지). (2) 고친다: 문단 첫 문장이 주어·주제(~은/는/이/가, 지시어, 고유명사로 시작)가 없고 앞 문단 마지막 문장의 대상을 잇는 경우(동사·부사구로 시작, 연결어미 '~하며' 등) 앞 문단에 붙인다(결정적, LLM 없이). 원인 단계 자체도 수정. 코드 줄·이미지 줄 경계는 넘지 않는다. (3) 실측 회귀 테스트, 정상 문단 시작(주어 있음) 오탐 없음.
- 완료: 실측 두 쌍이 같은 문단으로, 정상 문단 영향 없음. `npm test`·`npm run typecheck` 통과.

### ai-social-intro-restate
- 배경: 2cVsTG13o7s(draft-1795759887193-qkt9uz, gf-local, LM Studio 0.4). 초안은 `curl -s http://127.0.0.1:3013/api/drafts/draft-1795759887193-qkt9uz`로 읽지 말고, 오케스트레이터가 저장한 사본 `/private/tmp/claude-503/-Users-server-src-goodfriends/4a16ebf1-c468-4dde-ae1a-5c797535edd4/scratchpad/draft-lms6.json`을 읽는다(review 필드 포함). (a) "llmster 데몬과 병렬 처리의 핵심" 절 첫 문장 "llmster는 GUI 의존성 없이 서버에서 실행되도록 패키징된 …"과 CLI 절 "llmster는 GUI 의존 없이 서버 네이티브로 패키징되어, 터미널 기반 워크플로우를 선호하는 경우 로컬 머신에서도 GUI 없이 실행할 수 있습니다." — 같은 요지 반복(뒤 문장의 고유 정보는 '로컬 머신에서도 터미널 워크플로우로'). (b) 도입 첫 문장 "LM Studio가 데스크톱 앱의 이미지를 넘어 서버 네이티브 배포를 …" — 영어 원문 표현(beyond … image 류)을 직역한 번역투로 뜻이 흐림.
- 요구: (1) (a) 왜 절 간 재진술 후보·판정에서 빠졌는지 확인하고 고친다(뒤 문장은 고유 정보만 남기는 병합/축약, 기존 mergeLosses 검증). (b) 번역투·뜻 흐린 직역 표현을 리뷰어/편집자 규칙으로 잡아 고쳐 쓰기(사실 보존·재검증). 기계 신호가 있으면(예: '~의 이미지를 넘어', '~를 넘어서는' 같은 비유 직역 목록) 보조로. 오탐 주의. (3) 실측 회귀 테스트.
- 완료: (a) 같은 요지 1회만, 고유 정보 보존 (b) 실측 도입 문장이 위반으로 걸려 고쳐짐, 정상 문장 오탐 없음. `npm test`·`npm run typecheck` 통과.

### ai-social-section-fit
- 배경: 2cVsTG13o7s(draft-1795759887193-qkt9uz, gf-local, LM Studio 0.4). 초안은 `curl -s http://127.0.0.1:3013/api/drafts/draft-1795759887193-qkt9uz`로 읽지 말고, 오케스트레이터가 저장한 사본 `/private/tmp/claude-503/-Users-server-src-goodfriends/4a16ebf1-c468-4dde-ae1a-5c797535edd4/scratchpad/draft-lms6.json`을 읽는다(review 필드 포함). 소제목 "서버 배포 및 CLI 사용 흐름" 절에 "/v1/chat 엔드포인트는 stateful 방식으로 작동합니다", 이전 응답 ID, 권한 키(Permission keys)·Settings > Server 탭 문장이 섞임 — 소제목과 무관한 REST API·권한 내용.
- 요구: (1) 원인 확인(개요의 카드 배정, 작성, 이동 단계). (2) 절 내용-소제목 적합성 검사: 문장이 소제목·절 주제와 맞지 않고 다른 절과 더 맞으면 그 절로 이동(기존 planFactMoves 등 재사용), 맞는 절이 없고 문장이 2개 이상 모이면 소제목을 내용에 맞게 보정(기존 소제목 재생성 경로, 예: "서버 배포·CLI와 상태 유지 API")하거나 새 절 분리는 하지 않는다. 결정적 신호(소제목 키워드·카드 배정) 우선, 필요 시 LLM 판정 1회(예산·선택 단계 규칙 준수). (3) 실측 회귀 테스트, 정상 절 오탐 없음.
- 완료: 실측 /v1/chat·권한 키 문장이 맞는 절로 가거나 소제목이 내용을 포함, 정상 절 영향 없음, 이동 뒤 지시 대상·문단 연결 유지. `npm test`·`npm run typecheck` 통과.

### ai-social-cross-near-repeat
- 배경: pqTydHVCmRc(draft-1795775513379-en252t, gf-local, LM Studio 0.4). 초안 사본 `/private/tmp/claude-503/-Users-server-src-goodfriends/4a16ebf1-c468-4dde-ae1a-5c797535edd4/scratchpad/draft-lms7.json`(review 포함, API로 읽지 말 것). "성능 측정 조건과 한계점" 절: 문단2 "GPT-OSS 20B 모델은 VRAM 사용량이 12GB를 초과하여 병렬 확장이 제한될 수 있습니다." ↔ 문단4 "특히 GPT-OSS 20B 모델이 VRAM 12GB 이상을 요구하는 점을 고려하면, … 병렬 처리 확장이 제한될 가능성이 높습니다." (같은 절 안 반복). 또 "Continuous Batching" 절 "설정된 동시 요청 수를 넘어서면 대기열에 들어갑니다." ↔ 한계 절 "요청 한계를 넘으면 큐잉되므로, …" (절 간, 대기열≡큐잉 동의어).
- 요구: (1) 기존 재진술 검사(절 안·절 간 restate, CROSS 후보, 편집자 repeat)가 왜 놓쳤는지 원인 확인. (2) 같은 고유명+같은 수치+단위(20B·12GB)를 공유하는 주장 쌍, 동의어(대기열/큐잉/큐/queue) 정규화 후 같은 조건-결과 쌍을 후보로 올려 병합·삭제(기존 판정·mergeLosses 경로 재사용, 정보 손실 금지). (3) 실측 회귀 테스트와 정상 글 오탐 방지 테스트(같은 수치가 다른 주장에 쓰인 경우 유지).
- 완료: 실측 두 쌍이 각각 한 번만 남거나(정보 보존 병합) 후보로 올라 처리됨, 다른 주장 오삭제 없음. `npm test`·`npm run typecheck` 통과.

### ai-social-setting-alias
- 배경: 같은 초안. "Continuous Batching과 KV Cache 설정" 절 문단1 "n_parallel 값을 설정하여 병렬 슬롯을 지정할 수 있으며, 기본값은 4입니다." 와 문단2 "두 가지 주요 설정은 Max Concurrent Predictions와 Unified KV Cache입니다. Max Concurrent Predictions는 … 최대 요청 수를 제한합니다." 가 같은 설정을 두 설정처럼 소개. 원문(LM Studio 0.4.0 블로그·0.4.2 changelog, 초안 review/sources에 저장된 본문)이 둘을 같은 설정(별칭)으로 쓰는지 먼저 확인.
- 요구: (1) 원문 근거로 별칭 관계 확인(원문에 "X (Y)"·"X, also called Y"·같은 문장 안 동격 등). 원문이 별칭으로 쓰지 않으면 코드 변경 없이 handoff에 근거와 함께 보고. (2) 별칭이면: 원문에서 결정적으로 별칭 쌍을 추출해 작성/편집 단계에 "같은 설정" 안내를 주고, 본문에서 별칭 두 이름이 각각 따로 정의되면 편집자 지적 또는 결정적 병합 후보로(정보 손실 금지). (3) 회귀 테스트·오탐 방지 테스트(별칭 아닌 두 설정).
- 완료: 실측 원문에서 별칭 쌍 추출, 본문에서 둘을 다른 설정처럼 소개하는 경우 검출·정리 경로 존재. `npm test`·`npm run typecheck` 통과.

### ai-social-version-anchor
- 배경: 같은 초안. "MLX 엔진의 경우 빌드 2에서 mlx-engine 1.0.0을 통해 연속 배치 처리 지원이 추가되었습니다." — 원문은 LM Studio 0.4.2 Build 2(changelog). 제품 버전 없이 "빌드 N"만 남아 어느 버전인지 모호.
- 요구: (1) 원인(사실 카드·작성 단계에서 버전이 떨어지는 지점) 확인. (2) 본문에 제품 버전 없이 "빌드 N"/"Build N"이 나오고 근거 원문(사실 카드·소스)에 "<버전> Build N"이 하나로 특정되면 결정적으로 "<버전> 빌드 N"으로 보강(이미 앞에 버전이 있으면 그대로, 원문에서 특정 불가하면 건드리지 않음). (3) 회귀·오탐 방지 테스트.
- 완료: 실측 문장이 "0.4.2 빌드 2"(또는 동등) 포함, 버전이 이미 있는 문장·특정 불가 경우 불변. `npm test`·`npm run typecheck` 통과.

### ai-social-eval-time
- 배경: PyRot3KRwb8(draft-1795807931438-9yiy7b, gf-local, LM Studio 0.4). 초안 사본 `/private/tmp/claude-503/-Users-server-src-goodfriends/4a16ebf1-c468-4dde-ae1a-5c797535edd4/scratchpad/draft-lms8.json`(review.stageTimings·skippedStages 포함, API로 읽지 말 것). 작성·검증 2057초/74호출 중 평가 550초(6회), 재평가 435초(7회)·314초(7회), 병합 재평가 415초(3회, 회당 ~140초). 남은 293초 < 예약 360초라 voice 중복·절 편집·절 안 재진술·절 적합성·편집자·보강 재진술·맥락 조각·제목 틀·이미지 9단계 건너뜀. 직전 lms7은 1231초.
- 요구: (1) 원인 확인 — 재평가가 바뀐 문장만이 아니라 넓은 범위(전체·절 전체)를 다시 보는지, 병합 재평가 1회가 왜 140초인지(입력 크기·reasoning 토큰), 고쳐 쓰기 2라운드가 필요한지. (2) 재평가를 바뀐 문장(+필요한 문맥)으로 좁히고, 개선 없는 라운드 반복은 멈추는 등 결정적 조건으로 호출·시간 감소. 검증 품질(위반 놓침) 저하 금지. (3) 필요 시 단계별 시간 상한/예산 배분으로 다듬기 단계 최소 시간 확보(필수 검증 우선 원칙 유지). (4) 모킹 테스트로 재평가 범위·호출 수 잠금.
- 완료: 실측 구조 재현(모킹)에서 재평가 입력·호출이 줄어듦을 테스트로 확인, 기존 검증 테스트 유지. `npm test`·`npm run typecheck` 통과.

### ai-social-intro-overflow
- 배경: 같은 초안. 본문 앞 소제목 없는 부분이 3문단: 도입(llmster 소개+의견) / "제가 이 자료에 주목한 이유는 'headless'라는 키워드 때문입니다. 자료에서는 Linux와 Mac에서는 curl 스크립트를… 설치를 진행하도록 안내" / "설치가 완료되면 lms daemon up…". 첫 소제목 절은 "LM Studio 0.4.0의 Continuous Batching 도입". 설치·데몬 내용이 소제목 없이 도입에 들어감.
- 요구: (1) 원인(개요가 설치 절을 만들지 않았나, 소제목이 빠졌나, 도입 길이 제한 없나). (2) 도입(소제목 없는 첫 부분) 문단·문장 상한을 두고, 넘는 본론 문단(설치·명령 등)은 소제목 절로 분리(기존 기본 소제목 생성 경로 재사용)하거나 개요 단계에서 막기. 개인 동기 문장이 도입 밖 중간에 홀로 있는 것도 정리. (3) 회귀·오탐 방지(짧은 정상 도입 불변).
- 완료: 실측 구조에서 도입 1문단(또는 상한 이내), 설치 내용은 소제목 절. `npm test`·`npm run typecheck` 통과.

### ai-social-cheap-polish
- 배경: 같은 초안, 다듬기 단계 건너뜀으로 남은 결함. (a) "Unified KV Cache 옵션이 활성화되면 사전 할당된 자원을 요청별로 하드 분할하지 않고 유연하게 분배할 수 있습니다. Unified KV Cache가 활성화되면 요청별 리소스 할당이 고정되지 않아 추가 메모리 오버헤드 없이 병렬 처리가 가능합니다." 인접 반복. (b) 성능 절 "자료에서는 LM Studio 0.4와 함께 llama.cpp 엔진이 2.0.0 버전으로 업그레이드되며, 기본 Max Concurrent Predictions 값은 4라고 언급합니다." — 앞 절에서 이미 말한 두 사실 재언급. (c) "플레이트 현상"(plateau 오역 → 정체 현상), "MCPs는 permission keys로 접근이 제한됩니다."(영문 낱말 그대로). (d) 마지막 절이 1문장 문단 2개로 끝남.
- 요구: (1) 시간이 없을 때도 도는 결정적(LLM 없음) 또는 저비용 정리: 같은 주어로 시작하는 인접 문장의 같은 내용 병합·삭제 후보(기존 근접 중복 경로 재사용, 정보 손실 금지), 앞 절 사실을 다시 말할 뿐 새 정보 없는 문장 삭제(모든 수치·고유명이 앞에 이미 있음), 번역투 표(plateau→정체, 플레이트 현상 등)·영문 일반명사 복수형(MCPs·permission keys가 한국어 문장 주어/목적어로 쓰인 경우) soft 위반·결정적 치환. (2) 1문장 문단이 연속하면 같은 절 안 앞 문단과 결합(기존 attach 경로). (3) 회귀·오탐 방지 테스트.
- 완료: 실측 (a)~(d)가 정리되거나 위반으로 잡혀 처리됨, 정상 문장 오삭제 없음. `npm test`·`npm run typecheck` 통과.

### ai-social-heading-fit
- 배경: Ce1tYmMyy_Y(draft-1795825550875-6t3sqa, gf-local, LM Studio 0.4). 초안 사본 `/private/tmp/claude-503/-Users-server-src-goodfriends/4a16ebf1-c468-4dde-ae1a-5c797535edd4/scratchpad/draft-lms9.json`(review 포함, API로 읽지 말 것). (a) 소제목 "병렬 요청 제어: n_parallel과 Unified KV Cache" — 절 본문에 n_parallel이 없음(Max Concurrent Predictions·Unified KV Cache만). (b) 소제목 5개 중 "1단계: llmster 설치 및 데몬 실행"·"2단계: 상태 유지 API와 터미널 채팅" 2개만 단계 번호 — 절차 글 아님.
- 요구: (1) 원인(개요·소제목 생성·절 적합성 단계가 왜 못 잡았나). (2) 소제목의 영문·코드 식별자(밑줄·백틱·영문 고유명)가 그 절 본문에 없으면 결정적으로 제거(남은 소제목이 자연스럽게, 비면 기본 소제목) 또는 본문에 있는 식별자로 교체. (3) "N단계:" 접두어가 일부 소제목에만 있거나 번호가 1부터 연속이 아니면 접두어 제거. 모든 본론 절이 1..N 연속 단계인 절차 글은 유지. (4) review에 기록, 회귀·오탐 방지 테스트(본문에 있는 식별자 유지, 정상 단계 글 유지).
- 완료: 실측 두 소제목이 정리됨, 정상 소제목 불변. `npm test`·`npm run typecheck` 통과.

### ai-social-sentence-boundary
- 배경: 같은 초안. "lms chat 명령어는 … 새 모델을 다운로드할 수 있게 해줍니다 /model, /download, /system-prompt, /help, /exit 같은 슬래시 커맨드를 지원하여 …" — 종결 어미 뒤 마침표 누락으로 두 문장이 한 문장으로 붙음.
- 요구: (1) 원인(작성·병합·다듬기 어느 단계에서 마침표가 빠졌나). (2) 문장 중간에 합니다체 종결형(…니다·…습니다) 뒤에 공백+다음 낱말이 오면(인용·코드·괄호 안 제외) 결정적으로 마침표를 넣어 분리. 연결형(…니다만 등)·인용 오탐 방지. (3) 분리 뒤 문장 단위 검증·근거 대조가 맞게 동작하는지 확인. (4) 회귀·오탐 방지 테스트.
- 완료: 실측 문장이 "…해줍니다. /model, …"로 분리, 정상 문장 불변. `npm test`·`npm run typecheck` 통과.

### ai-social-attribution-hedge
- 배경: 같은 초안. "자료에서는 … 연속 배치 구현을 채택하여 동일한 모델에 대한 동시 추론 요청을 지원하게 된 것이 주요 변화로 보입니다." — "자료에서는" 출처 서술과 추측 어미 "~로 보입니다"가 섞여 주술이 어긋남. ("Google Colabs"는 초안 원문에도 같은 표기라 대상 아님.)
- 요구: (1) 원인 확인. (2) "자료에서는/문서에서는/블로그에서는 …" 출처 주어 문장이 "~로 보입니다/~것 같습니다" 추측으로 끝나면 soft 위반 또는 결정적 보정(예: "자료에 따르면 … 지원하게 된 것이 주요 변화입니다", 의미 보존, 근거 확인된 문장에 한함). (3) 회귀·오탐 방지 테스트(출처 주어 없는 필자 추측 문장은 유지).
- 완료: 실측 문장이 정리되거나 위반으로 잡혀 처리됨, 정상 문장 불변. `npm test`·`npm run typecheck` 통과.

### ai-social-post-qa-loop
- 배경: 지금은 writePost → verifyDraft(문장 단위 근거·문체 검증, 편집자 패스) → passed면 바로 게시. 완성 글 전체를 읽는 검수가 없어 pjRrZ18rtDI처럼 개요 지시문 누출("…어떤 의미인지 서술합니다."), 도입 정의 중복, 설치 절에 명령 없음, 절 사이 사실 반복, 약한 마무리, 원문과 다른 설정 이름(n_parallel ↔ Max Concurrent Predictions)이 그대로 게시됨. 초안 사본 `/private/tmp/claude-503/-Users-server-src-goodfriends/4a16ebf1-c468-4dde-ae1a-5c797535edd4/scratchpad/draft-lms10.json`(API로 읽지 말 것).
- 요구: (1) verifyDraft가 passed인 뒤, 게시 전에 '글 QA' 단계: 로컬 LLM(기존 deps.llm)이 완성 글(소제목·번호 붙은 문장)과 근거 카드·원문 요약을 보고 지적 목록을 JSON으로 낸다 — 심각도(high/medium/low)·종류(지시문 누출·사실 오류/원문 불일치·핵심 정보 누락·절 간 반복·구조/마무리·문체)·위치(절·문장 번호)·근거·고칠 방향. (2) high·medium 지적이 있으면 해당 절만 고쳐 쓰기(근거 카드 안에서, 기존 기계 검사—수치·고유명 근거 대조, 합니다체, cheapPolish—를 다시 통과한 경우만 반영, 통과 못 하면 원문 유지), 다시 QA. QA는 최대 3회차(QA→수정→QA→수정→QA). (3) 3회차 뒤 high가 남으면 게시하지 않고 status discarded·reasons에 'qa-held: …'로 남긴다(초안은 DB에 보관). medium·low만 남으면 게시. (4) QA 응답 파싱 실패·호출 실패·시간/예산 부족으로 QA를 못 돌리면 기존처럼 게시하고 기록만 남긴다(skippedStages). (5) review.postQa에 회차별 지적·수정 절·반영/거절 사유·호출 수 기록, 대시보드 단계 시간에 '글 QA' 표시. (6) 모킹 테스트: 지적 없음→1회차 게시, 지적→수정→2회차 통과, 3회차 high 잔존→보류, medium만 잔존→게시, 파싱 실패→게시, 수정본 기계 검사 실패→원문 유지.
- 완료: 위 테스트 통과, 기존 테스트 유지. `npm test`·`npm run typecheck` 통과.

### ai-social-meta-leak
- 배경: lms10(pjRrZ18rtDI) 도입 "GUI 의존성 제거가 온프레미스 인프라 엔지니어에게 어떤 의미인지 서술합니다.", lms11(draft-1795944136876-hwrbjy) 도입 "온프레미스 서버 구축 관점에서 continuous batching 도입이 기존 순차 처리의 한계를 실질적으로 해결했는지를 살펴봅니다."(글 QA 2회차 고쳐 쓰기 결과)·"…확인하려고 자료를 정리했습니다". 초안 사본 scratchpad/draft-lms10.json·draft-lms11.json(`/private/tmp/claude-503/-Users-server-src-goodfriends/4a16ebf1-c468-4dde-ae1a-5c797535edd4/scratchpad/`, API로 읽지 말 것). 기존 판정 verify.ts isMetaSentence·isSectionAnnounceMeta·isMeaningAnnounceMeta·isResearchProcessMeta 등은 앞부분이 절(~는지를)이면 false라 놓침.
- 요구: (1) 원인(어느 판정이 왜 못 잡나). (2) 문장 끝 예고형 "…(인)지/는지/ㄴ지(를) 살펴봅니다·서술합니다·다룹니다·확인합니다·정리합니다·짚어 봅니다"(글 자체의 진행을 선언, 근거 표식·수치·명령 없음)와 "~하려고/위해 자료를 정리/확인했습니다" 과정 메타를 메타로 판정(기존 판정 확장, 판단 voice·내용 문장 오탐 방지). (3) 발행 전 결정적 정리(LLM 없음)에서 이런 문장을 삭제(도입·역할 절의 유일 voice 문장 보호 등 기존 삭제 보호 재사용, 문단 이음 정리), review에 기록. (4) 글 QA 고쳐 쓰기 결과에 메타 문장이 있으면 그 문장을 빼거나 수정본 거절, instruction-leak 지적 문장이 메타 판정에 걸리면 LLM 고쳐 쓰기 대신 결정적 삭제. (5) 회귀·오탐 테스트(실측 세 문장, 정상 의견·내용 문장 유지).
- 완료: 실측 세 문장이 메타로 판정·삭제, 정상 문장 불변. `npm test`·`npm run typecheck` 통과.

### ai-social-qa-fix-output
- 배경: lms11 글 QA 2회차 절 5 고쳐 쓰기가 "하지만 지시사항을 자세히 보면: 절5의 '1.2~1.8배에 그쳤습니다'…" 같은 모델의 사고·지시 해석 텍스트를 본문으로 출력 → 말투 검사로 거절(review.postQa.rounds[1].fixes).
- 요구: (1) post-qa.ts 고쳐 쓰기 출력 정제: 프롬프트 표지([QA 지적]·[절 N]·<절>·"지시사항"·"QA 지적"·"절N의 '…'"·"고친 절" 등)를 인용·해석하는 줄, <think> 잔여, "출력:" 류 머리말을 결정적으로 제거하고 남는 본문만 파싱. 제거 뒤에도 메타·해석 줄이 남으면 거절(사유 기록). (2) 프롬프트 끝에 "설명·해석 없이 본문만" 강화. (3) 테스트(실측 형태 누출 제거 후 정상 반영, 정상 본문 불변).
- 완료: 테스트 통과, `npm test`·`npm run typecheck` 통과.

### ai-social-qa-recall
- 배경: lms11 본문 절 3 "모델 로드 시 n_parallel 옵션을 선택하여…" vs 절 5 "Max Concurrent Predictions을 기본값 4에서 8로…"(같은 설정 두 이름 혼용, 블로그 정식 명칭은 Max Concurrent Predictions), 절 2 "해당 명령을 통해 독립적으로 실행됩니다"(앞에 명령 없음, QA는 low로만), 절 2 끝 "시맨틱 버전 번호 대신 커밋 해시를 사용하는 구조로 변경되었습니다."(무엇이 바뀌었는지 주어 없이 뜬 문장, 미지적).
- 요구: (1) QA 프롬프트에 같은 대상의 이름·표기 혼용(원문 정식 명칭 우선)을 factual-error medium 이상으로, 지시 대상이 앞에 없는 지시어("해당/이/그 + 명령·옵션·기능")와 주어·맥락 없이 뜬 문장을 medium으로 명시. (2) 결정적 보조: 지시 대상 없는 "해당 명령/옵션"(같은 절 앞 문장·직전 명령 줄에 대상이 없음)을 QA 입력에 힌트로 넘기거나 medium 지적으로 추가(LLM 없이). (3) 테스트(프롬프트 항목 잠금, 결정적 힌트 탐지·오탐 방지).
- 완료: 테스트 통과, `npm test`·`npm run typecheck` 통과.

### ai-social-qa-cost
- 배경: lms11 글 QA 421초/8호출(QA 3 + 고쳐 쓰기 3 + 재검사 2). 2회차 절 5 고쳐 쓰기 거절처럼 글이 바뀌지 않아도 다음 회차 QA를 다시 호출.
- 요구: (1) 직전 QA 이후 글이 바뀌지 않았으면(모든 수정 거절) QA를 다시 부르지 않고 직전 지적을 재사용해 다음 고쳐 쓰기로 간다(회차 상한·보류 판정은 그대로, 기록에 reused 표시). (2) 2회차 이후 QA는 바뀐 절과 직전 지적 위치 중심으로 입력을 줄이는 등 결정적 축소(단, 새 high 탐지 능력 저하 없이 — 바뀐 절은 전체 문맥과 함께). (3) 호출 수·입력 크기 테스트.
- 완료: 테스트 통과, `npm test`·`npm run typecheck` 통과.

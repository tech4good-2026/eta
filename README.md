# My ETA

> 노약자 · 휠체어 이용자 · 임산부의 이동 프로필과 학습된 개인 보행속도로 도착 시간을 보정하고, 서울 접근성 시설 근거를 함께 안내하는 배리어프리 길찾기

[포트폴리오 상세](https://sjh9714.vercel.app/projects/eta) · [API 명세 (OpenAPI)](docs/openapi.yaml) · [서비스 구조 안내](docs/SERVICE_GUIDE.md) · [접근성 병렬화 실험](docs/PERF_RESULT.md) · [검증 기록](docs/VERIFICATION.md)

| 항목 | 내용 |
|---|---|
| 성과 | 하나금융그룹 × SK텔레콤 **Tech4Good 2026** 해커톤 (15조 · 7인 팀 · 2026.07 ~ 2026.08) |
| 담당 | 기획 · 리서치(팀 협업) / **프론트엔드 · 백엔드 · 외부 API 5종 통합 · 병렬화/캐시/계약 보강 (코드 커밋 91%)** |
| 기술 | Python 3.12 · FastAPI · HTTPX · React 19 · TypeScript · Kakao Maps · TMAP · 서울 공공데이터 |

## 서비스 소개와 사용자 흐름

일반 지도 앱의 예상 도착시간(ETA)은 비장애 성인의 표준 보행속도만 사용합니다. 교통약자에게 이 오차는 단순한 지연이 아니라 **지하철 · 저상버스 환승을 놓치는 연쇄 실패**로 이어집니다. My ETA는 이동 유형 · 보조기구 프로필과 안내 중 관측한 실제 보행속도로 ETA를 보정하고, 미확인 시설은 임의로 '있음' 처리하지 않고 `UNKNOWN`으로 정직하게 고지합니다.

<table>
  <tr>
    <td align="center" width="20%"><img src="docs/assets/screens/profile-mobile.png" alt="이동 프로필 보조기구 설정 화면" width="160" /><br/><sub><b>1. 이동 프로필</b><br/>유형 · 보조기구</sub></td>
    <td align="center" width="20%"><img src="docs/assets/screens/preferences-mobile.png" alt="접근성 선호 조건과 UNKNOWN 안내 화면" width="160" /><br/><sub><b>2. 접근성 조건</b><br/>UNKNOWN 안전 고지</sub></td>
    <td align="center" width="20%"><img src="docs/assets/screens/routes-mobile.png" alt="일반 안내 11분과 내 속도 18분 ETA 비교 경로 화면" width="160" /><br/><sub><b>3. 개인화 경로</b><br/>일반 vs 내 속도 ETA</sub></td>
    <td align="center" width="20%"><img src="docs/assets/screens/map-mobile.png" alt="카카오 지도 실시간 현위치 및 출발지 탐색 화면" width="160" /><br/><sub><b>4. 실시간 지도</b><br/>현위치 · 장소 탐색</sub></td>
    <td align="center" width="20%"><img src="docs/assets/screens/arrival-mobile.png" alt="도착 완료와 보행속도 정밀 보정 리포트 화면" width="160" /><br/><sub><b>5. 도착 · 학습</b><br/>보행속도 정밀 보정</sub></td>
  </tr>
</table>

| 단계 | 화면 · 사용자 기능 | 연결 API · 핵심 동작 |
|---|---|---|
| **1. 이동 프로필** | 휠체어 · 유모차 · 고령자 등 보조기구 선택 | `PUT /api/v1/users/me/profile` · 휠체어/유모차 선택 시 계단 회피 · 엘리베이터 자동 활성화 |
| **2. 접근성 조건** | 계단 회피 · 엘리베이터 필수 · 저상버스 · 급경사 | 미확인(`UNKNOWN`) 인프라 안전 고지를 프로필 단계부터 명시 |
| **3. 개인화 경로** | 일반 ETA vs 내 속도 ETA 나란히 비교 + 지연 근거 | `POST /api/v1/routes/search` · TMAP + 서울 공공데이터 3종 병렬 결합 |
| **4. 안내 · 재탐색** | 구간 안내 및 이탈 · 대중교통 놓침 시 즉시 재탐색 | `POST /api/v1/navigation/sessions/{id}/reroute` · `routeRevision` 단위 갱신 |
| **5. 도착 · 학습** | 완주 요약 및 유효 보행속도 표본 반영 | `POST /api/v1/navigation/sessions/{id}/complete` · **원본 GPS 좌표 영구 미저장** |

## 시스템 구조

TMAP 경로 · Kakao 장소 · 서울 공공데이터(버스 · 지하철 · 엘리베이터) 5종을 `backend/app/providers/` 어댑터 계층으로 묶고, `asyncio.gather` 병렬화 · Singleflight 캐시 · 3초 타임아웃 격리로 응답 안정성을 확보했습니다.

```mermaid
flowchart LR
  App["React 19 지도 웹앱<br/>Kakao Maps · 일반 vs 개인 ETA"] -->|REST| Engine["FastAPI · HTTPX<br/>asyncio.gather · Singleflight"]
  Engine --> Route["TMAP 경로 · Kakao 장소<br/>후보 3경로"]
  Engine --> Public["서울 공공데이터 3종<br/>버스 · 지하철 · 엘리베이터 (60->20회)"]
  Engine --> Profile["개인 보행속도 프로필<br/>평균 속도만 저장 · 원본 GPS 미저장"]
```

## 핵심 API 계약과 상태 설계

```mermaid
sequenceDiagram
  actor User as 이동약자 사용자
  participant Engine as FastAPI 경로 엔진
  participant Cache as Singleflight 캐시
  participant APIs as 서울 공공데이터 3종 (3초 타임아웃)

  User->>Engine: POST /routes/search (이동 프로필 · 접근성 조건)
  Engine->>Engine: 후보 3경로 중복 역 · 정류장 제거 (60 -> 20건)
  Engine->>Cache: 중복 요청 병합 (asyncio.shield)
  Cache->>APIs: asyncio.gather 병렬 조회
  alt 3초 이내 정상 응답
    APIs-->>Engine: 엘리베이터 · 저상버스 · 계단 상태
  else 타임아웃 · 장애
    APIs-->>Engine: 해당 구간만 UNKNOWN 격리 (낙관적 기본값 배제)
  end
  Engine-->>User: 일반 ETA vs 개인 속도 ETA + 지연 근거 반환
  Note over User,Engine: 완주 시 평균 보행속도 표본만 반영 · 원본 GPS 좌표 영구 미저장
```

## 주요 설계 결정과 트레이드오프

### 1. 접근성 외부 호출 병렬화 및 중복 역 · 정류장 제거 (`60회 → 20회`)

- **원인**: 경로 후보 3개 × 구간 4개 × 항목 5개를 차례로 `await`하면 60회 호출과 대기가 그대로 누적되고, 후보끼리 겹치는 역도 중복 조회했습니다.
- **설계**: 중복 역 · 정류장을 제거한 뒤 `asyncio.gather`로 동시 조회하고, 공급자별 타임아웃(기본 3초)을 넘긴 항목만 `UNKNOWN`으로 격리해 전체 응답 지연을 막았습니다.

| 지하철 구간 | 경로 후보 | 외부 호출 (전 → 후) | 구조 실험 대기 중앙값 (호출당 50ms 주입) |
|---:|---:|---:|---:|
| 1 | 1 | 5 → 5 | 258.0ms → **52.3ms** |
| 4 | 1 | 20 → 20 | 1,031.2ms → **52.5ms** |
| 4 | 3 | **60 → 20** | 3,097.4ms → **51.9ms** |

### 2. 빈 캐시 동시 진입 중복 호출 차단 (Singleflight + `asyncio.shield`)

- **배경**: 캐시가 비어 있을 때 여러 요청이 동시에 들어오면 서울 엘리베이터 원본 API를 중복 호출합니다. 단순히 하나의 `asyncio.Task`만 공유하면 대기자 한 명이 연결을 끊었을 때 취소 신호가 전파돼 다른 정상 요청까지 실패합니다.
- **설계**: 공유 `Task`를 각 대기자가 `asyncio.shield`로 감싸 대기해 취소 전파를 차단하고, 성공 응답만 600초 TTL로 캐시하며 실패는 캐시하지 않습니다.
- **제약**: 단일 이벤트 루프 기준 인메모리 캐시이므로 다중 프로세스 환경에서는 Redis 기반 Singleflight나 분산 락으로 전환해야 합니다.

### 3. 프라이버시 경계: 원본 GPS 동선 미저장

- **설계**: 안내 중 위치 표본은 세션 재탐색과 유효 보행속도 산출에만 쓰고 DB에 영구 저장하지 않으며, 완료 시 평균 보행속도 집계치만 사용자 프로필에 반영합니다.

<details>
<summary>접근성 병렬화 · UNKNOWN 격리 검증 명령 및 근거 파일</summary>

- 호출 수 60→20회 및 타임아웃 격리 테스트: [`backend/tests/test_accessibility_provider.py`](backend/tests/test_accessibility_provider.py)
- Singleflight + `asyncio.shield` 취소 비전파 테스트: [`backend/tests/test_seoul_client.py`](backend/tests/test_seoul_client.py)
- 구조 실험 스크립트: [`backend/tools/measure_accessibility.py`](backend/tools/measure_accessibility.py) · 결과 요약: [`docs/PERF_RESULT.md`](docs/PERF_RESULT.md)

</details>

## 코드 읽기 지도 (Start Here)

| 관심 주제 | 핵심 파일 | 확인할 내용 |
|---|---|---|
| 병렬 접근성 통합 | [`backend/app/providers/accessibility.py`](backend/app/providers/accessibility.py) | 중복 역 제거 · `asyncio.gather` · 3초 타임아웃 `UNKNOWN` 격리 |
| Singleflight 캐시 | [`backend/app/providers/seoul.py`](backend/app/providers/seoul.py) | 빈 캐시 `asyncio.Task` 공유 + `asyncio.shield` 취소 차단 |
| 개인화 보행속도 · 안내 | [`backend/app/personalization.py`](backend/app/personalization.py) · [`backend/app/navigation.py`](backend/app/navigation.py) | 프로필 기반 ETA 보정 · 이탈 재탐색 · 완료 시 속도 학습 |
| API 계약 (OpenAPI ↔ TS) | [`docs/openapi.yaml`](docs/openapi.yaml) · [`frontend/src/api/types.ts`](frontend/src/api/types.ts) | `exists` · `status(UNKNOWN)` · `dataMode` 계약 일치 |
| 모바일 화면 구현 | [`frontend/src/App.tsx`](frontend/src/App.tsx) · [`frontend/src/components/NavigationScreen.tsx`](frontend/src/components/NavigationScreen.tsx) | 프로필 · 경로 비교 · 실시간 안내 · 재탐색 UI |

## 실행 및 검증

```bash
# 1. 데모 API 실행 (외부 키 불필요 · API 문서: http://localhost:18083/docs)
docker compose -p eta-rebuild -f compose.demo.yml up -d --build

# 2. 웹 화면 실행 (데모 계정: test@eta.com / password123)
cd frontend && npm ci
VITE_API_BASE_URL=http://localhost:18083/api/v1 npm run dev

# 3. 백엔드 · 프론트 테스트
cd backend && uv sync --frozen --python 3.12 && uv run pytest && uv run ruff check app tests
cd ../frontend && npm test && npm run lint && npm run build
```

## 한계 및 문서

- 기본 실행은 합성 경로 · 접근성 데이터를 쓰는 데모 모드이며, 실데이터 모드는 TMAP · 서울 공공데이터 · Kakao 키 설정이 필요합니다.
- 접근성 대기 시간(`3,097ms → 52ms`)은 외부 호출당 50ms 고정 지연을 주입한 호출 구조 실험값이며 실제 운영 API 응답 분포가 아닙니다.
- **상세 문서**: [접근성 병렬화 실험](docs/PERF_RESULT.md) · [서비스 구조와 코드 안내](docs/SERVICE_GUIDE.md) · [검증 기록](docs/VERIFICATION.md) · [기존 팀 README 보존본](docs/archive/README-team-before-rebuild.md) · [화면 이미지 출처](docs/assets/README.md)

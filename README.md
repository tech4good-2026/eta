# My ETA

> 노약자 · 휠체어 이용자 · 임산부의 이동 조건을 반영하는 배리어프리 개인화 길찾기 서비스

하나금융그룹 × SK텔레콤 **Tech4Good 2026** 해커톤(15조 피프틴피프틴 · 7인 팀) 프로젝트입니다. 표준 보행속도 대신 이동 유형 · 보조기구 · 실제 보행속도로 예상 도착시간(ETA)을 계산하고, 서울의 엘리베이터 · 저상버스 접근성 정보를 함께 안내합니다.

[포트폴리오 상세](https://sjh9714.vercel.app/projects/eta) · [API 명세](docs/openapi.yaml) · [서비스 구조](docs/SERVICE_GUIDE.md) · [검증 기록](docs/VERIFICATION.md)

| 문제 | 한 일 | 결과 |
|---|---|---|
| [접근성 조회가 구간 · 후보마다 외부를 차례로 기다린다](#1-접근성-조회가-구간--후보마다-외부를-차례로-기다린다) | `asyncio.gather` 병렬화 · 중복 역/정류장 제거 · 3초 타임아웃 격리 | 경로 후보 3개 기준 외부 호출 `60회 → 20회` (주입 50ms 구조 실험 대기 `3,097ms → 52ms`) |
| [빈 캐시에 동시 요청이 몰리면 엘리베이터 API를 중복 호출한다](#2-빈-캐시에-동시-요청이-몰리면-엘리베이터-api를-중복-호출한다) | 캐시 채우기 `asyncio.Task` 공유 + `asyncio.shield`로 취소 전파 차단 | 동시 캐시 미스 시 원본 요청 1회 병합 · 한 대기자 취소가 타 요청에 영향 없음 |
| [확인 못 한 시설을 이용 가능으로 안내하면 교통약자에게 치명적이다](#3-확인-못-한-시설을-이용-가능으로-안내하면-교통약자에게-치명적이다) | `exists` · `status(UNKNOWN)` · `observedAt` · `dataMode(DEMO/LIVE)` 계약 분리 | 미관측 · 오류 · 타임아웃 시설을 `UNKNOWN`으로 분리해 오안내 차단 |

## 1. 접근성 조회가 구간 · 후보마다 외부를 차례로 기다린다

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/architecture/story-parallel-fanout-dark.svg"><img src="docs/assets/architecture/story-parallel-fanout-light.svg" alt="접근성 외부 API 순차 호출을 병렬화하고 중복 정류장을 제거한 구조 비교" width="880"/></picture>

**문제**

- 경로에 접근성 정보를 붙일 때 `providers/accessibility.py`가 경로 후보마다, 구간마다, 구간 안 독립 호출(승 · 하차역 엘리베이터 · 승강기 목록 · 실시간 도착) 5개를 전부 순차 `await`했습니다.
- 여러 경로 후보가 같은 역 · 정류장을 공유해도 매번 다시 호출해 외부 호출 수와 대기가 그대로 누적됐습니다.

**해결**

- 서로 무관한 구간별 · 항목별 외부 호출을 `asyncio.gather`로 묶어 동시에 조회했습니다.
- 후보 간 겹치는 역 · 정류장은 한 번만 조회해 결과를 나눠 쓰고, 공급자마다 시간 한도(기본 3초)를 넘어가는 항목만 `UNKNOWN`으로 내려 전체 경로 응답이 붙들리지 않게 격리했습니다.

**결과**

| 지하철 구간 | 경로 후보 | 외부 호출 (전 → 후) | 구조 실험 대기 중앙값 (주입 50ms) |
|---:|---:|---:|---:|
| 1 | 1 | 5 → 5 | 258.0ms → **52.3ms** |
| 4 | 1 | 20 → 20 | 1,031.2ms → **52.5ms** |
| 4 | 3 | **60 → 20** | 3,097.4ms → **51.9ms** |

호출 수 감소(60회 → 20회)와 타임아웃 격리는 `backend/tests/test_accessibility_provider.py`로 고정했습니다. 위 대기 시간은 외부 호출당 50ms 고정 지연을 주입한 호출 구조 실험값이며 실제 API 응답 분포가 아닙니다([`docs/PERF_RESULT.md`](docs/PERF_RESULT.md)).

## 2. 빈 캐시에 동시 요청이 몰리면 엘리베이터 API를 중복 호출한다

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/architecture/story-singleflight-cache-dark.svg"><img src="docs/assets/architecture/story-singleflight-cache-light.svg" alt="빈 캐시에 동시 요청이 몰릴 때 Task 공유와 asyncio.shield로 중복 호출과 취소 전파를 막는 구조" width="880"/></picture>

**문제**

- 한 요청 안의 중복 역 제거만으로는, 캐시가 비어 있는 순간 동시에 들어온 여러 사용자의 요청이 서울 엘리베이터 원본 API를 중복 호출하는 캐시 스탬피드를 막지 못합니다.
- 단순히 하나의 비동기 작업을 공유하면, 대기자 중 한 명이 연결을 끊어 작업을 취소했을 때 다른 정상 요청까지 함께 취소됩니다.

**해결**

- `providers/seoul.py`에서 빈 캐시에 동시 진입한 요청들이 하나의 `asyncio.Task`를 공유하도록 묶고, 각 대기자는 `asyncio.shield`로 기다려 한 요청의 취소가 공유 조회 작업에 번지지 않게 분리했습니다.
- 성공한 응답만 600초 TTL 캐시에 저장하고, 실패는 캐시하지 않아 다음 요청이 바로 다시 시도할 수 있게 했습니다.

**결과**

- 빈 캐시에 동시 요청이 몰려도 원본 호출이 1회로 병합되고, 대기자 하나가 취소돼도 나머지 요청이 정상 응답을 받는 동작을 테스트로 검증했습니다.

## 3. 확인 못 한 시설을 이용 가능으로 안내하면 교통약자에게 치명적이다

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/architecture/story-unknown-contract-dark.svg"><img src="docs/assets/architecture/story-unknown-contract-light.svg" alt="시설 목록 존재 여부와 실시간 운행 확인을 분리해 미확인 항목을 UNKNOWN으로 응답하는 계약" width="880"/></picture>

**문제**

- 공공데이터 시설 목록에 엘리베이터가 등재돼 있다는 사실과 지금 실제로 운행 중이라는 사실은 다릅니다.
- 확인하지 못한 시설을 '이용 가능'으로 표시하면 휠체어 이용자가 현장에서 이동이 막히는 치명적인 오안내로 이어집니다.

**해결**

- API 응답과 프론트 계약(`docs/openapi.yaml` → `frontend/src/api/types.ts`)에서 `exists`(목록 존재), `status`(`UNKNOWN`), `fetchedAt`(목록 조회 시각), `observedAt`(실시간 관측 시각), `dataMode`(`DEMO`/`LIVE`)를 명시적으로 분리했습니다.
- 실시간 관측 시각이 없거나 공급자 조회가 실패 · 시간 초과한 항목은 `UNKNOWN`(확인 필요)으로 내려 화면에서 주의 표시로 드러냅니다.

**결과**

- 이동 프로필 보정 · 이탈 재탐색과 함께, 데모/실제 모드 구분과 `UNKNOWN` 표시가 API에서 모바일 화면까지 일관되게 이어집니다.

## 서비스 화면

![My ETA의 경로 비교와 안내 화면](docs/assets/screens/demo-desktop.png)

로컬 데모 화면입니다. 경로와 시간은 합성 값이며 장소 SDK만 테스트 대역을 사용했습니다.

| 기능 | 제공하는 내용 |
|---|---|
| 이동 프로필 | 이동 유형 · 보조기구 · 계단 회피 · 엘리베이터 · 저상버스 조건을 설정합니다. |
| 개인화 경로 · ETA | 표준 보행속도 기준과 내 이동 조건이 반영된 예상 시간을 나란히 비교합니다. |
| 접근성 · 주의 안내 | 구간별 엘리베이터 · 저상버스 정보와 `UNKNOWN`(확인 필요) 항목을 함께 보여 줍니다. |
| 이동 안내 · 재탐색 | 안내 중 이탈하거나 대중교통을 놓치면 현재 위치 기준으로 경로와 ETA를 재계산합니다. |

<details>
<summary>모바일 경로 화면</summary>

<img src="docs/assets/screens/demo-mobile.png" alt="My ETA 모바일 경로 비교 화면" width="320" />

</details>

## 실행 방법

```bash
# 1. 데모 API 실행 (API 문서: http://localhost:18083/docs)
docker compose -p eta-rebuild -f compose.demo.yml up -d --build

# 2. 웹 화면 실행 (데모 계정: test@eta.com / password123)
cd frontend
npm ci
VITE_API_BASE_URL=http://localhost:18083/api/v1 npm run dev
```

지도 · 장소 검색에는 Kakao JavaScript 키 설정이 필요합니다(`frontend/.env.example` 참고).

```bash
# 백엔드 · 프론트 검증
cd backend && uv sync --frozen --python 3.12 && uv run pytest && uv run ruff check app tests
cd ../frontend && npm test && npm run lint && npm run build
```

## 한계

- 기본 실행은 외부 키 없이 동작하는 데모 모드(합성 경로 · 접근성 데이터)입니다. 실제 API 모드는 TMAP · 서울 공공데이터 키 설정이 필요합니다.
- 접근성 조회 대기 시간(`3,097ms → 52ms`)은 외부 호출당 50ms 고정 지연을 주입한 함수 단위 호출 구조 실험이며, 실제 외부 API 응답 분포나 운영 처리량이 아닙니다.
- Singleflight 캐시는 단일 이벤트 루프 기준이며 다중 프로세스 분산 캐시나 회로 차단기는 포함하지 않았습니다. 실제 현장의 도착시간 정확도 검증을 마친 서비스는 아닙니다.

## 사용 기술

| 영역 | 기술 |
|---|---|
| 웹 | React · TypeScript · Vite · Tailwind CSS |
| API | Python 3.12 · FastAPI · Pydantic · HTTPX |
| 지도 · 경로 · 교통 | Kakao · TMAP · 서울 공공데이터 |
| 실행 · 검증 | Docker Compose · Pytest · Vitest · Playwright |

## 문서

- [접근성 병렬화 구조 실험](docs/PERF_RESULT.md) · [서비스 구조와 코드 안내](docs/SERVICE_GUIDE.md) · [API 명세](docs/openapi.yaml) · [검증 기록](docs/VERIFICATION.md)
- [기존 팀 README 보존본](docs/archive/README-team-before-rebuild.md) · [화면 이미지 출처](docs/assets/README.md)

기획 · 리서치는 팀 작업이며, 프론트엔드 · 백엔드 구현 및 외부 API 병렬 통합 · 캐시 · `UNKNOWN` 응답 계약 보강을 담당했습니다.

# 부산·경남 신규 업장 지도 (무료 지도 · OpenStreetMap)

- **공개 주소**: <https://sang11usang11u-del.github.io/busan-gn-permit-map/>
- **지도**: Leaflet 1.9.4 + OpenStreetMap 표준 타일 + `leaflet.markercluster` (API 키·로그인 없음, 최대 확대 `19`)
- **위성 지도**: Esri World Imagery 무료 타일 (지도 우측 `위성` / `일반` 버튼)
- **데이터**: `data.js` (`window.MAP_DATA`) — 최근 4일 신규 인허가 **16건** + 프랜차이즈 오픈예정 **1건** (기준일 2026-12-30)

## 화면 구성

- 헤더: `부산·경남 신규 업장 지도` + `무료 지도` 배지 + 기준일 배지 + 검색창(상호·주소·지역)
- 탭: `신규 인허가 16` / `프랜차이즈 오픈예정 1`
- 필터 칩: 지역(`전체·부산·창원·김해·양산·진주·거제·통영·사천·기타`) + 업종(`전체·이자카야·일식·술집·포차·펍·호프·바·한식·고기·기타`)
- 지도: 클러스터 숫자 묶음(확대하면 개별 마커 분리), 우측 `+`/`−`·`위성`/`일반`·`내 위치`·`전체 보기`
- 하단 목록 카드 → 누르면 해당 위치로 부드럽게 이동(건물 단위 `zoom 17`) + 상세 바텀 시트
- 상세 시트: 상호·업종·지역·인허가일/오픈예정일·면적(㎡·평)·도로명·지번·전화(있을 때)
  - 바로 열기: `카카오맵` · `네이버지도` · `구글지도` · `길찾기` · `전화` · `브랜드 홈페이지`(프랜차이즈)
  - `담당자 전달문구 복사` (눌러서 바로 복사)
- Leaflet CDN을 못 불러오면(오프라인) 개략 위치 미리보기로 자동 폴백

## 매일 데이터 갱신

매일 06:05 인허가·프랜차이즈 업데이트가 끝난 뒤 아래 한 줄을 실행하면 로컬 데이터가 동기화됩니다.

```bash
python3 work/kakao-permit-map/sync_data.py
```

- 원본: `work/busan-gn-permit-map/data.js`
- 대상: `work/kakao-permit-map/data.js` + `index.html`의 `data.js?v=YYYYMMDD` 캐시 버전
- 옵션: `--check`(최신 여부만 확인), `--src PATH`, `--no-index`, `--quiet`

### 배포(공개 주소 반영)

이 폴더가 그대로 GitHub 저장소 `sang11usang11u-del/busan-gn-permit-map` 의 `main` 브랜치입니다.
GitHub Pages가 `main` 루트에서 자동 배포되므로, 동기화 뒤 커밋·푸시하면 1분 안에 반영됩니다.

```bash
cd work/kakao-permit-map
git add data.js index.html
git commit -m "데이터 갱신 2026-12-30"
git push
```

## 파일 구성

| 파일 | 역할 |
|---|---|
| `index.html` | 페이지 마크업·스타일 (Leaflet / markercluster CSS CDN 포함) |
| `app.js` | 검색·필터·목록·상세 시트·클러스터 지도 로직 |
| `data.js` | `window.MAP_DATA` 데이터 (`sync_data.py`가 생성) |
| `sync_data.py` | 인허가 지도 데이터 동기화 스크립트 |
| `_test_map.py` | Playwright 모바일(412×915) 검증 스크립트 (저장소 제외) |

## 지도 타일 안내

- 기본: `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png` — `© OpenStreetMap contributors` 표기, `referrerPolicy: strict-origin-when-cross-origin`
- 기본 타일에서 오류가 4건 이상 나면 자동으로 CARTO Voyager(`basemaps.cartocdn.com`) 대체 타일로 바뀝니다.
- 위성: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}` — `Tiles © Esri`

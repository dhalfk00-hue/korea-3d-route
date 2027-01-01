# 전국 3D 테마 코스 지도 · 1단계 MVP

대한민국 전국 3D 지도 위에서 **낮(기본) ↔ 🌙 야경**을 한 번에 바꾸고, 시드 코스 3개를 빛나는 코스선과 번호 핀으로 따라가는 가벼운 웹 프로토타입입니다.

- 지도 엔진: MapLibre GL JS 5.24.2 (`vendor/`에 포함, BSD-3 라이선스)
- 지도 타일: OpenFreeMap `liberty`(낮) · `dark`(야경), API 키 없음
- 3D 건물: OpenMapTiles `building` 레이어의 `render_height` / `render_min_height`로 `fill-extrusion`
- 배포: GitHub Pages (빌드 없음, 정적 파일 그대로)

## 파일

| 파일 | 내용 |
| --- | --- |
| `index.html` | 화면 뼈대 |
| `css/app.css` | 낮/야경 테마, PC 좌측 카드, 모바일 바텀 시트 |
| `js/app.js` | 지도, 낮/야경 전환, 코스선, 핀, 카드, URL 해시 공유 |
| `data/courses.json` | 코스 데이터 (여기에 코스를 추가하면 됩니다) |

## 코스 추가하는 법 (`data/courses.json`)

`courses` 배열에 객체 하나를 추가합니다.

- `id`: 영문 소문자와 하이픈 (공유 링크 `#course=<id>`에 쓰임)
- `themes`: 필터 칩과 같은 단어 (`데이트`, `드라이브`, `여행`, `라이딩`, `캠핑`, `트래킹`)
- `camera`: 코스를 눌렀을 때 비행할 시점 (`center` [경도, 위도], `zoom`, `pitch`, `bearing`)
- `path`: 코스선 좌표 배열 [경도, 위도]
- `stops`: 스톱 배열. `menu`, `hours`, `closed`, `parking`을 모르면 `null`로 두세요. 화면에 **"예시 · 확인 필요"**로 표시됩니다. 지어낸 값은 넣지 않습니다.

## 공유 링크

`#course=seoul-han&theme=night&stop=2` 형태입니다. `theme`은 `day` 또는 `night`, `stop`은 1부터 셉니다.

## 알려진 한계 (1단계)

- 핀 좌표와 코스선은 대략값입니다. 실제 도로를 따르는 경로가 아닙니다. 2단계에서 카카오 로컬 경로 API로 바꿀 예정입니다.
- 영업시간·메뉴·후기 링크는 비어 있습니다 (`예시 · 확인 필요`). 2단계에서 TourAPI와 크리에이터 큐레이션으로 채웁니다.
- 주차 정보는 블로그 안내를 옮긴 것이라 "확인 필요"로 표시합니다.

## 출처 표기

지도 © OpenFreeMap, © OpenMapTiles, 데이터 © OpenStreetMap 기여자. 지도 오른쪽 아래 ⓘ에 표시됩니다.

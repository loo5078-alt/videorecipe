# VideoRecipe

주제 한 줄로 유튜브 영상을 만드는 데스크톱 앱 (Windows · macOS, Electron).

- **롱폼 제작**: 기획 → 대본 → 목소리·화풍 → 영상. 스타일 템플릿(이슈 리포트, 세피아 실루엣 역사, 잉크 회화 역사)을 고르면 근거 메모, 장 구성 대본, AI 채점, 장면 설계, 컷 시트, 첫 장 미리보기까지.
- **순위 쇼츠**: 영상 검색·링크로 담기 → 1~N위 → 랭킹모음형 화면, 반응 자막, 효과음 46종(직접 합성, 저작권 걱정 없음), Freesound 검색.
- **자동 업데이트**: 앱을 켤 때 `updates/latest.json`을 확인하고 버튼 한 번으로 새 버전 설치.

## 실행
- 맥: `VideoRecipe 실행.command` 더블클릭 (처음 한 번 설치 2~5분)
- 윈도우: Node.js 설치 후 `npm install`, `npm start`

API 키(Claude/OpenAI, 타입캐스트, 이미지, Pexels 등)는 각 컴퓨터의 앱 설정에만 저장되고 이 저장소에는 들어가지 않아요.

## 새 버전 배포
1. `src/version.js`의 `VERSION`과 `CHANGELOG` 수정
2. `python3 tools/release.py` → `updates/`에 zip과 `latest.json` 생성
3. 커밋하고 푸시하면, 각 컴퓨터의 앱이 다음에 켜질 때 업데이트 알림을 띄워요.

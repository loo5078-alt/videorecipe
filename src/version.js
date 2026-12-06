// 앱 버전: 패치할 때마다 여기 숫자와 변경 내역을 올립니다.
const VERSION = '2.1.1';
// 새 버전 정보가 올라가는 곳 (GitHub 공개 저장소)
const DEFAULT_UPDATE_URL = 'https://raw.githubusercontent.com/loo5078-alt/videorecipe/main/updates/latest.json';
const CHANGELOG = [
  { version: '2.1.1', notes: 'GitHub 저장소를 기본 업데이트 주소로 설정 (따로 입력할 필요 없음)' },
  { version: '2.1', notes: '자동 업데이트: 앱을 켤 때 새 버전을 확인하고 버튼 한 번으로 설치 (설치 전 지금 버전 백업, 변조된 파일은 설치 거부)' },
  { version: '2.0', notes: '스타일 템플릿 롱폼(이슈 리포트·세피아 실루엣 역사·잉크 회화 역사): 근거 메모, 장 구성 대본, AI 채점·고치기, 장면 설계·규칙 검사, 예상 비용 확인, 컷 시트, 첫 장 미리보기, 장 제목 카드, 숫자 한글 읽기, 타임라인·출처·AI 고지 설명란' },
  { version: '1.4', notes: '링크로 영상 가져오기 (유튜브·쇼츠·틱톡 등, 여러 개 한 번에, ?t= 시작 시간 반영), 순위마다 🔗 링크 버튼' },
  { version: '1.3', notes: '효과음 46종 기본 팩, 효과음 라이브러리(미리듣기·내 파일 추가·Freesound 검색), 반응 자막에 [효과음] 태그, 상황별 자동 효과음' },
  { version: '1.2', notes: '순위 쇼츠 랭킹모음형 스타일(상단 제목 띠·왼쪽 순위 목록·반응 자막), 순위 최대 10개, 버전 표시' },
  { version: '1.1', notes: '순위 쇼츠 탭 추가 (영상 검색·담기, 순위 자막, 효과음·배경음악, 출처 관리)' },
  { version: '1.0', notes: '기본 영상 제작 (기획·대본·목소리·화풍·제작)' }
];
module.exports = { VERSION, CHANGELOG, DEFAULT_UPDATE_URL };

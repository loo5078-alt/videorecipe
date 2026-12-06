// 주제 → 순위 후보·이유·검색어·제목·후킹 문구 추천 (Claude 또는 OpenAI)
const { chat, extractJson } = require('../pipeline/llm');

const SYSTEM = `당신은 조회수 높은 한국어 유튜브 '순위 쇼츠' 채널의 기획자입니다.
시청자가 끝까지 보게 만드는 카운트다운 구성을 짭니다. 1위는 가장 놀랍고 확실한 것으로 둡니다.
사실이 불확실한 수치는 지어내지 않고, 모르면 수치 없이 씁니다. 항상 요청된 JSON 형식만 출력합니다.`;

async function suggest(settings, { topic, count = 5, scoreLabel, style }) {
  if (!topic || !topic.trim()) throw new Error('주제를 입력하세요.');
  if (settings.mockMode) return mock(topic, count, scoreLabel);
  const user = `주제: ${topic}
항목 수: ${count}개
점수 이름: ${scoreLabel || '(주제에 맞게 정해 주세요. 예: 위험도, 충격도, 난이도)'}

아래 JSON으로 답하세요. items는 1위부터 ${count}위 순서입니다.
{
  "title": "상단 고정 제목 2줄, 줄바꿈은 \\n. 1줄: 주제(12자 이내), 2줄: '랭킹모음 TOP5'처럼 TOP 숫자 포함",
  "subtitle": "제목 아래 작은 댓글 유도 문구 (예: (1번 제목 추천좀))",
  "hook": "영상 첫 2초에 띄울 후킹 문구 (2줄, 줄바꿈은 \\n, 줄당 12자 이내)",
  "scoreLabel": "점수 이름 (2~4자)",
  "items": [
    { "name": "항목 이름 (12자 이내)", "nickname": "왼쪽 순위 목록에 뜰 2~6자 짧은 별명이나 반응 (예: 초짜, 원펀치, 잔기술 명기!)", "captions": ["영상 위에 뜰 짧은 반응 자막 2~3개 (예: (애기가 한번 던져보는데?), (!!!), 겁먹음 ㅋㅋ)"], "reason": "선정 이유 한 줄 (24자 이내, 구체적 사실)", "score": 1~5 정수, "keyword": "스톡/유튜브에서 영상 찾을 영어 검색어" }
  ],
  "hashtags": ["해시태그 5개, # 없이"]
}`;
  const j = extractJson(await chat(settings, SYSTEM, user, 2000));
  j.items = (j.items || []).slice(0, count);
  return j;
}

function mock(topic, count, scoreLabel) {
  return {
    title: `${topic}\n랭킹모음 TOP${count}`, subtitle: '(1번 제목 추천좀)',
    hook: '5위도 놀라운데\n1위는 진짜 소름',
    scoreLabel: scoreLabel || '충격도',
    items: Array.from({ length: count }, (_, i) => ({
      name: `테스트 항목 ${i + 1}`, nickname: ['레전드', '고수', '중수', '초보', '초짜', '뉴비', '입문', '체험', '구경', '관객'][i], reason: `${i + 1}위인 이유 한 줄 설명`,
      captions: ['(테스트 상황 설명)', '(!!!)'],
      score: Math.max(1, 5 - i), keyword: `test ${i + 1}`
    })),
    hashtags: ['순위', '쇼츠', 'TOP5', '랭킹', '테스트']
  };
}

module.exports = { suggest };

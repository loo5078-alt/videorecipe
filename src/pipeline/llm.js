// 대본·제목 생성 (Claude 또는 OpenAI)
const { fetchRetry } = require('./util');

const GENRES = {
  '역사': '사료에 근거한 사실 위주, 극적인 장면 묘사와 "그런데 여기서 반전이 있습니다" 같은 전환',
  '과학': '쉬운 비유로 원리를 설명, 호기심을 자극하는 질문으로 장면 전환',
  '경제': '숫자와 사례 중심, 시청자의 지갑과 연결되는 실용적 메시지',
  '야담·이야기': '옛날이야기 구연체, 인물과 갈등, 마지막에 교훈이나 반전',
  '근현대사': '실존 인물과 사건 중심, 시대 분위기 묘사, 사실 확인이 된 내용만',
  '심리': '일상 사례로 시작해 심리학 개념과 연구로 설명, 시청자 자가 점검',
  '자기계발': '공감되는 고민 → 원인 → 구체적 실천법 3~5가지',
  '노후·시니어': '50~70대 시청자 눈높이, 건강·돈·관계의 현실적 조언, 존댓말',
  '사연·로맨스': '1인칭 사연 낭독체, 감정선이 살아있는 전개와 여운 있는 결말'
};

function extractJson(text) {
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if (s < 0 || e < 0) throw new Error('AI 응답에서 JSON을 찾지 못했습니다.');
  return JSON.parse(text.slice(s, e + 1));
}

async function chat(settings, system, user, maxTokens = 8000) {
  if (settings.llmProvider === 'openai') {
    if (!settings.openaiKey) throw new Error('설정에서 OpenAI API 키를 입력하세요.');
    const res = await fetchRetry('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${settings.openaiKey}` },
      body: JSON.stringify({
        model: settings.openaiModel, max_completion_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
      })
    }, { label: 'OpenAI' });
    const j = await res.json();
    return j.choices[0].message.content;
  }
  if (!settings.anthropicKey) throw new Error('설정에서 Claude(Anthropic) API 키를 입력하세요.');
  const res = await fetchRetry('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json', 'x-api-key': settings.anthropicKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: settings.anthropicModel, max_tokens: maxTokens, system,
      messages: [{ role: 'user', content: user }]
    })
  }, { label: 'Claude' });
  const j = await res.json();
  return j.content.filter(c => c.type === 'text').map(c => c.text).join('');
}

const SYSTEM = `당신은 조회수 높은 한국어 유튜브 정보·스토리 채널의 기획 작가입니다.
원본 영상의 문장을 베끼지 않습니다. 원본에서는 "왜 잘 됐는지"(훅, 구성, 감정선, 정보 밀도)만 배우고,
내용과 문장은 완전히 새로 씁니다. 사실이 불확실한 내용은 단정하지 않습니다.
항상 요청된 JSON 형식만 출력합니다.`;

async function analyze(settings, { meta, transcript, genre, topic }) {
  if (settings.mockMode) return mockAnalyze(genre, topic, meta);
  const src = meta ? `[원본 영상]
제목: ${meta.title}
채널: ${meta.channel} / 조회수: ${meta.views ?? '알 수 없음'} / 길이: ${meta.duration ?? '?'}초
설명: ${meta.description}
자막(일부): ${(transcript || '(자막 없음)').slice(0, 12000)}` : '[원본 영상 없음 — 주제만으로 기획]';
  const user = `${src}

[새 영상 조건]
장르: ${genre} (${GENRES[genre] || ''})
새 주제: ${topic || '원본과 같은 장르에서 원본과 겹치지 않는 새 주제를 직접 정하세요'}

아래 JSON으로 답하세요.
{
  "analysis": {
    "hook": "원본 도입부가 시청자를 붙잡은 방식 (1~2문장)",
    "structure": ["구성 단계 1", "구성 단계 2", "..."],
    "why_it_worked": ["잘 된 이유 1", "잘 된 이유 2", "잘 된 이유 3"]
  },
  "topic": "확정한 새 주제 한 줄",
  "titles": ["클릭하고 싶은 제목 후보 5개 (각 40자 이내)"],
  "thumbnail_texts": ["썸네일 문구 후보 3개 (각 2줄, 줄바꿈은 \\n, 한 줄 10자 이내)"]
}`;
  return extractJson(await chat(settings, SYSTEM, user, 3000));
}

async function writeScript(settings, { analysis, topic, title, genre, minutes, imageStyle }) {
  if (settings.mockMode) return mockScript(title, minutes);
  const chars = Math.round(minutes * 330); // 한국어 낭독 약 분당 330자
  const scenes = Math.max(6, Math.round(minutes * 5));
  const user = `[기획]
장르: ${genre} (${GENRES[genre] || ''})
주제: ${topic}
제목: ${title}
참고할 구성: ${JSON.stringify(analysis || {})}

[작성 규칙]
- 전체 낭독 분량 약 ${chars}자, 장면 ${scenes}개 내외.
- 첫 장면은 15초 안에 궁금증을 만드는 훅. 마지막 장면은 요약과 자연스러운 구독 유도 한 문장.
- 낭독용 문장: 짧고 리듬감 있게. 괄호, 이모지, 특수기호, 영어 약어 남발 금지. 숫자에는 반드시 단위를 붙이기(예: 1950년, 3만 명).
- 각 장면에 그 장면을 그릴 이미지 프롬프트를 영어로. 화풍: ${imageStyle}. 텍스트·글자·로고가 이미지에 들어가지 않게 "no text" 포함.
- 실존 인물의 얼굴을 사실적으로 묘사하지 말고 뒷모습·실루엣·시대 소품으로 표현.

아래 JSON으로 답하세요.
{
  "scenes": [
    { "narration": "이 장면의 낭독 문장", "image_prompt": "English prompt ..." }
  ],
  "thumbnail_prompt": "썸네일 배경 이미지용 영어 프롬프트 (강렬한 대비, 한 가지 중심 피사체, no text)",
  "description": "유튜브 설명란 (3~5줄)",
  "tags": ["태그 10개"]
}`;
  return extractJson(await chat(settings, SYSTEM, user, 16000));
}

// ---------- 테스트 모드용 더미 데이터 ----------
function mockAnalyze(genre, topic, meta) {
  return {
    analysis: {
      hook: '첫 문장에서 결론을 숨긴 질문을 던져 끝까지 보게 만듭니다.',
      structure: ['충격적인 질문', '배경 설명', '반전', '교훈과 정리'],
      why_it_worked: ['제목과 썸네일의 궁금증', '짧은 문장 리듬', '마지막 반전']
    },
    topic: topic || `${genre} 테스트 주제`,
    titles: ['아무도 몰랐던 그날의 진실', '이것 하나로 모든 게 바뀌었다', '왜 아무도 말해주지 않았을까', '끝까지 보면 소름 돋는 이야기', '3분 만에 이해하는 핵심'],
    thumbnail_texts: ['아무도 몰랐던\n그날의 진실', '이것 하나로\n인생이 바뀜', '끝까지 보면\n소름']
  };
}

function mockScript(title, minutes) {
  const lines = [
    '여러분, 혹시 이런 생각 해보신 적 있으신가요? 오늘 이야기는 바로 그 질문에서 시작합니다.',
    '때는 아주 오래전, 작은 마을에 한 사람이 살고 있었습니다.',
    '그는 매일 같은 길을 걸으며 같은 생각을 했습니다. 이 길 끝에는 무엇이 있을까.',
    '그런데 어느 날, 아무도 예상하지 못한 일이 벌어집니다.',
    '사람들은 처음에 그를 비웃었습니다. 하지만 결과는 완전히 달랐습니다.',
    '오늘 이야기의 핵심은 이것입니다. 작은 선택이 큰 차이를 만든다는 것.',
    '재미있으셨다면 구독과 좋아요 부탁드립니다. 다음 이야기에서 또 만나요.'
  ];
  return {
    scenes: lines.map((t, i) => ({ narration: t, image_prompt: `test scene ${i + 1}, no text` })),
    thumbnail_prompt: 'dramatic test background, no text',
    description: `${title}\n테스트 모드로 만든 영상입니다.`,
    tags: ['테스트']
  };
}

module.exports = { analyze, writeScript, GENRES, chat, extractJson };

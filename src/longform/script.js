// 스타일 템플릿 롱폼: 근거 메모 → 장 구성 대본 → AI 채점 → 고치기 → 장면 설계
const fs = require('fs');
const path = require('path');
const { chat, extractJson } = require('../pipeline/llm');

const STYLE_DIR = path.join(__dirname, 'styles');

function listStyles() {
  return fs.readdirSync(STYLE_DIR).filter(f => f.endsWith('.json'))
    .map(f => JSON.parse(fs.readFileSync(path.join(STYLE_DIR, f), 'utf8')))
    .sort((a, b) => (a.order || 99) - (b.order || 99));
}
function getStyle(id) {
  const s = listStyles().find(x => x.id === id);
  if (!s) throw new Error('스타일을 찾을 수 없어요: ' + id);
  return s;
}

const WRITER = `당신은 조회수 높은 한국어 유튜브 롱폼 다큐 채널의 작가입니다.
사실을 지어내지 않습니다. 숫자와 날짜는 근거 메모에 있는 것만 씁니다.
낭독용 문장은 짧고 리듬감 있게 쓰고, 괄호·이모지·특수기호를 쓰지 않습니다.
항상 요청된 JSON 형식만 출력합니다.`;

// 1) 근거 메모: 숫자마다 출처. 확실하지 않으면 low로 표시
async function research(settings, { topic, style }) {
  if (settings.mockMode) return mockMemo(topic);
  const user = `주제: ${topic}
스타일: ${style.name} (${style.summary})

이 주제로 대본을 쓰기 전에 근거 메모를 만드세요.
- 대본에 쓸 만한 핵심 사실 12~20개. 날짜, 숫자, 인물, 장소, 사건 위주.
- 각 사실마다 출처(기관·문헌·자료 이름과 연도)를 적으세요. 출처를 모르면 쓰지 마세요.
- 학계에서 논란이 있거나 기억이 확실하지 않은 사실은 confidence를 "low"로 표시하세요.

{ "facts": [ { "fact": "사실 한 문장", "source": "출처", "confidence": "high|medium|low" } ] }`;
  const j = extractJson(await chat(settings, WRITER, user, 4000));
  j.facts = (j.facts || []).filter(f => f.fact);
  return j;
}

// 2) 장 구성 대본
async function writeChapters(settings, { topic, title, style, minutes, memo }) {
  if (settings.mockMode) return mockChapters(title, minutes);
  const chars = Math.round(minutes * 330);
  const nCh = minutes <= 6 ? 4 : minutes <= 12 ? 5 : 6;
  const facts = (memo.facts || []).filter(f => f.confidence !== 'low')
    .map((f, i) => `${i + 1}. ${f.fact} (출처: ${f.source})`).join('\n');
  const user = `[주제] ${topic}
[제목] ${title}
[스타일] ${style.name}: ${style.summary}

[근거 메모] (숫자와 날짜는 여기 있는 것만 쓰기)
${facts || '(없음: 숫자 없이 쓰기)'}

[구성 규칙]
- 전체 낭독 분량 약 ${chars}자, ${nCh}개의 장.
- 첫 장은 배경 설명이 아니라 결론이나 가장 놀라운 사실로 시작한다.
- 장마다 질문으로 시작하고, 장이 끝나기 전에 답을 준다. 각 장의 마지막 문장은 다음 장의 질문을 연다. 마지막 장은 전체를 정리하고 구독을 자연스럽게 부탁하는 한 문장으로 끝낸다.
- 같은 말을 되풀이해서 길이를 채우지 않는다.
- 숫자에는 반드시 단위를 붙인다 (1944년, 15만 명).
${(style.scriptRules || []).map(r => '- ' + r).join('\n')}

아래 JSON으로 답하세요. sentences는 낭독 문장을 한 문장씩 나눈 배열입니다.
{
  "chapters": [ { "title": "장 제목 (12자 이내)", "question": "이 장이 답할 질문", "sentences": ["문장", "문장"] } ],
  "description": "유튜브 설명란 본문 (3~5줄)",
  "tags": ["태그 10개"],
  "thumbnail_prompt": "썸네일 배경 이미지 영어 프롬프트 (한 가지 중심 피사체, no text)",
  "sources": ["설명란에 넣을 참고 자료 목록"]
}`;
  return normalizeChapters(extractJson(await chat(settings, WRITER, user, 16000)));
}

function normalizeChapters(j) {
  j.chapters = (j.chapters || []).map(c => ({ title: c.title || '', question: c.question || '', sentences: (c.sentences || []).filter(Boolean) }))
    .filter(c => c.sentences.length);
  if (!j.chapters.length) throw new Error('대본을 만들지 못했어요. 다시 시도해 주세요.');
  return j;
}

function scriptText(chapters) {
  return chapters.map((c, i) => `[${i + 1}장 ${c.title}]\n${c.sentences.join(' ')}`).join('\n\n');
}

// 3) AI 채점: 근거 메모를 보지 않은 '처음 보는 시청자 겸 편집자'
const REVIEWER = `당신은 이 대본을 처음 보는 깐깐한 유튜브 편집자입니다. 대본만 보고 판단합니다.
칭찬보다 고칠 점을 구체적으로 찾습니다. 항상 요청된 JSON 형식만 출력합니다.`;

async function review(settings, { chapters, title }) {
  if (settings.mockMode) return { score: 82, verdict: 'pass', strengths: ['장마다 질문으로 시작해요.'], issues: [{ chapter: 2, problem: '테스트용 지적: 두 번째 장 중간이 조금 늘어져요.', fix: '비슷한 문장 두 개를 하나로 합치세요.' }] };
  const user = `[제목] ${title}
[대본]
${scriptText(chapters)}

아래 기준으로 100점 만점 채점하세요.
- 첫 15초가 계속 보고 싶게 만드는가
- 장마다 질문 → 답 → 다음 질문 흐름이 살아 있는가
- 같은 말 반복, 늘어지는 구간이 없는가
- 사실처럼 단정하는데 근거가 의심스러운 문장이 없는가
- 낭독하기 어색한 문장이 없는가

{ "score": 0~100, "verdict": "pass(80점 이상) 또는 revise", "strengths": ["좋은 점 2~3개"], "issues": [ { "chapter": 장번호, "problem": "문제", "fix": "어떻게 고칠지" } ] }`;
  return extractJson(await chat(settings, REVIEWER, user, 3000));
}

// 4) 채점 반영해 고치기
async function revise(settings, { chapters, title, style, issues }) {
  if (settings.mockMode) return { chapters: chapters.map(c => ({ ...c, sentences: c.sentences.slice() })) };
  const user = `[제목] ${title}
[스타일] ${style.name}
[지금 대본]
${JSON.stringify({ chapters }, null, 1)}

[편집자 지적]
${(issues || []).map(i => `- ${i.chapter}장: ${i.problem} → ${i.fix}`).join('\n')}

지적을 반영해 대본을 고치세요. 장 구성과 근거 없는 숫자를 새로 넣지 않는 규칙은 그대로 지키세요.
{ "chapters": [ { "title": "", "question": "", "sentences": [""] } ] }`;
  return normalizeChapters(extractJson(await chat(settings, WRITER, user, 16000)));
}

// 5) 장면 설계: 문장 1~3개를 한 장면으로 묶고, 종류를 붙이고, 이미지 프롬프트를 씁니다
async function planScenes(settings, { chapters, style }) {
  let plan;
  if (settings.mockMode) plan = mockPlan(chapters, style);
  else {
    const types = style.sceneTypes.map(t => `${t.id}: ${t.label} (${t.when})`).join('\n');
    const user = `[스타일] ${style.name}
[그림 화풍] ${style.imageStyle}
[장면 종류]
${types}
[장면 규칙]
${(style.sceneRules || []).map(r => '- ' + r).join('\n')}
- 같은 장면 종류를 3번 연속 쓰지 않는다. 1분(낭독 약 330자) 안에 장면 종류를 3가지 이상 섞는다.
- 한 장면은 낭독 6~12초(약 35~65자) 분량. 너무 길면 나눈다.

[대본] (장 번호와 문장 번호를 그대로 쓰세요)
${chapters.map((c, ci) => `${ci + 1}장 ${c.title}\n` + c.sentences.map((s, si) => `  ${si + 1}) ${s}`).join('\n')).join('\n')}

모든 문장을 빠짐없이 순서대로 장면에 넣으세요.
{ "scenes": [ { "chapter": 장번호, "sentences": [문장번호들], "kind": "장소|숫자|인물|사건|설명", "type": "장면 종류 id", "number": "화면에 강조할 숫자(없으면 빈 문자열)", "image_prompt": "English image prompt, ${'consistent with the style'}, no text" } ] }`;
    plan = extractJson(await chat(settings, WRITER, user, 16000));
  }
  return buildScenes(chapters, plan.scenes || [], style);
}

// 계획을 실제 장면 목록으로: 빠진 문장은 채우고, 장마다 제목 카드를 넣습니다
function buildScenes(chapters, planned, style) {
  const out = [];
  const ORD = ['첫', '두', '세', '네', '다섯', '여섯', '일곱', '여덟'];
  chapters.forEach((c, ci) => {
    out.push({ type: 'chapter', chapter: ci + 1, kind: '장 제목', narration: `${ORD[ci] || ci + 1} 번째 장. ${c.title}.`, cardTitle: c.title, image_prompt: '' });
    const used = new Set();
    planned.filter(p => Number(p.chapter) === ci + 1).forEach(p => {
      const idx = (p.sentences || []).map(Number).filter(n => n >= 1 && n <= c.sentences.length && !used.has(n));
      if (!idx.length) return;
      idx.forEach(n => used.add(n));
      out.push({
        type: p.type || 'illustration', chapter: ci + 1, kind: p.kind || '설명', number: p.number || '',
        narration: idx.sort((a, b) => a - b).map(n => c.sentences[n - 1]).join(' '),
        image_prompt: p.image_prompt || ''
      });
    });
    // 계획에서 빠진 문장은 두 문장씩 묶어 기본 장면으로
    const missing = c.sentences.map((s, i) => i + 1).filter(n => !used.has(n));
    for (let k = 0; k < missing.length; k += 2) {
      const ns = missing.slice(k, k + 2);
      out.push({ type: style.sceneTypes[0].id, chapter: ci + 1, kind: '설명', number: '', narration: ns.map(n => c.sentences[n - 1]).join(' '), image_prompt: '', filled: true });
    }
  });
  return out;
}

// 규칙 검사: 고쳐야 할 점 목록
function checkScenes(scenes) {
  const warn = [];
  const body = scenes.filter(s => s.type !== 'chapter');
  for (let i = 2; i < body.length; i++) {
    if (body[i].type === body[i - 1].type && body[i].type === body[i - 2].type) warn.push(`같은 장면 종류(${body[i].type})가 3번 연속이에요: "${body[i].narration.slice(0, 20)}…"`);
  }
  body.forEach(s => { if (s.narration.length > 90) warn.push(`한 장면이 길어요(약 ${Math.round(s.narration.length / 5.5)}초): "${s.narration.slice(0, 20)}…" → 나누는 걸 추천해요`); });
  // 1분(약 330자) 단위로 장면 종류 다양성
  let acc = 0, types = new Set(), minute = 1;
  for (const s of body) {
    acc += s.narration.length; types.add(s.type);
    if (acc >= 330) { if (types.size < 3) warn.push(`${minute}분 구간에 장면 종류가 ${types.size}가지뿐이에요 (3가지 이상 추천)`); acc = 0; types = new Set(); minute++; }
  }
  const prompts = body.map(s => s.image_prompt).filter(Boolean);
  if (new Set(prompts).size < prompts.length) warn.push('똑같은 이미지 프롬프트를 쓰는 장면이 있어요.');
  if (body.some(s => !s.image_prompt)) warn.push(`이미지 프롬프트가 빈 장면이 ${body.filter(s => !s.image_prompt).length}개 있어요 (낭독 문장으로 그려요).`);
  return warn;
}

// ---------- 테스트 모드 ----------
function mockMemo(topic) {
  return { facts: [
    { fact: `${topic} 관련 테스트 사실 1: 1944년 6월 6일에 일이 일어났다.`, source: '테스트 자료 (2020)', confidence: 'high' },
    { fact: '테스트 사실 2: 약 15만 명이 참여했다.', source: '테스트 통계 (2019)', confidence: 'medium' },
    { fact: '테스트 사실 3: 확실하지 않은 숫자.', source: '기억', confidence: 'low' }
  ] };
}
function mockChapters(title, minutes) {
  const n = 4;
  return { chapters: Array.from({ length: n }, (_, i) => ({
    title: `테스트 ${i + 1}장`, question: `${i + 1}장의 질문은 무엇일까요?`,
    sentences: [`${i + 1}장에서는 무엇이 일어났을까요?`, '1944년 6월 6일, 약 15만 명이 움직였습니다.', '그 결과는 아무도 예상하지 못한 것이었습니다.', i < n - 1 ? '그렇다면 다음에는 어떻게 됐을까요?' : '재미있으셨다면 구독 부탁드립니다.']
  })), description: `${title}\n테스트 모드 대본입니다.`, tags: ['테스트'], thumbnail_prompt: 'dramatic test background, no text', sources: ['테스트 자료 (2020)'] };
}
function mockPlan(chapters, style) {
  const scenes = [];
  chapters.forEach((c, ci) => {
    for (let k = 0; k < c.sentences.length; k += 2) {
      scenes.push({ chapter: ci + 1, sentences: [k + 1, k + 2].filter(n => n <= c.sentences.length), kind: k === 0 ? '사건' : '숫자', type: style.sceneTypes[(ci + k / 2) % style.sceneTypes.length].id, number: k === 0 ? '' : '15만 명', image_prompt: `test scene ${ci + 1}-${k}, no text` });
    }
  });
  return { scenes };
}

module.exports = { listStyles, getStyle, research, writeChapters, review, revise, planScenes, checkScenes, scriptText };

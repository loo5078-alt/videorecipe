// 설정 저장소: API 키는 OS 보안 저장소(safeStorage)로 암호화해서 저장합니다.
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const SECRET_KEYS = ['anthropicKey', 'openaiKey', 'elevenlabsKey', 'falKey', 'typecastKey', 'pexelsKey', 'pixabayKey', 'youtubeKey', 'freesoundKey'];

const DEFAULTS = {
  mockMode: false,            // 테스트 모드: API 호출 없이 더미 데이터로 전체 흐름 확인
  llmProvider: 'anthropic',   // anthropic | openai
  anthropicModel: 'claude-sonnet-5-5',
  openaiModel: 'gpt-4.1',
  ttsProvider: 'openai',      // openai | elevenlabs | typecast
  typecastVoiceId: '',
  typecastModel: 'ssfm-v30',
  typecastEmotion: 'smart',  // smart(문맥 자동) | normal | happy | sad | angry | whisper | toneup | tonedown
  openaiTtsModel: 'gpt-4o-mini-tts',
  openaiVoice: 'nova',
  elevenVoiceId: '',
  elevenModel: 'eleven_multilingual_v2',
  ttsSpeed: 1.0,
  imageProvider: 'openai',    // openai | fal
  openaiImageModel: 'gpt-image-2',
  openaiImageQuality: 'low',
  falModel: 'fal-ai/flux/schnell',
  imageStyle: '디지털 일러스트',
  imageConcurrency: 3,
  outputDir: '',
  anthropicKey: '', openaiKey: '', elevenlabsKey: '', falKey: '', typecastKey: '',
  pexelsKey: '', pixabayKey: '', youtubeKey: '',  // 순위 쇼츠 영상 검색용
  freesoundKey: '',                               // 효과음 검색용
  readNumbers: true,                              // 낭독 시 숫자를 한글 읽기로
  priceTtsPer1k: 0, priceImage: 0,                // 예상 비용 계산용 단가 (원)
  updateUrl: '', autoUpdate: true                 // 자동 업데이트 (latest.json 주소)
};

function file() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function canEncrypt() {
  try { return safeStorage.isEncryptionAvailable(); } catch { return false; }
}

function load() {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { /* 처음 실행 */ }
  const s = { ...DEFAULTS, ...raw };
  for (const k of SECRET_KEYS) {
    const v = raw[k];
    if (v && typeof v === 'object' && v.enc) {
      try { s[k] = safeStorage.decryptString(Buffer.from(v.enc, 'base64')); } catch { s[k] = ''; }
    }
  }
  if (!s.outputDir) s.outputDir = path.join(app.getPath('documents'), 'VideoRecipe');
  return s;
}

function save(partial) {
  const merged = { ...load(), ...partial };
  const out = { ...merged };
  for (const k of SECRET_KEYS) {
    if (out[k] && canEncrypt()) {
      out[k] = { enc: safeStorage.encryptString(out[k]).toString('base64') };
    }
  }
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(out, null, 2));
  return merged;
}

// 화면에는 키 원문 대신 "저장됨" 여부만 보냅니다.
function publicView() {
  const s = load();
  const v = { ...s };
  for (const k of SECRET_KEYS) v[k] = s[k] ? '__SET__' : '';
  return v;
}

module.exports = { load, save, publicView, SECRET_KEYS };

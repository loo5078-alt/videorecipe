// 음성(TTS)과 이미지 생성
const fs = require('fs');
const path = require('path');
const { fetchRetry, ffmpeg, mediaDuration } = require('./util');

// ---------------- TTS ----------------
async function synthesize(settings, text, outFile) {
  const raw = outFile.replace(/\.mp3$/, '.raw.mp3');
  if (settings.mockMode) {
    // 글자 수에 비례한 길이의 조용한 톤 (낭독 속도 약 초당 6자)
    const dur = Math.max(1.5, text.length / 6).toFixed(2);
    await ffmpeg(['-f', 'lavfi', '-i', `sine=frequency=220:duration=${dur}`, '-af', 'volume=0.05', '-ar', '44100', '-ac', '1', raw]);
  } else if (settings.ttsProvider === 'typecast') {
    await typecastSpeak(settings, text, raw);
  } else if (settings.ttsProvider === 'elevenlabs') {
    if (!settings.elevenlabsKey) throw new Error('설정에서 ElevenLabs API 키를 입력하세요.');
    if (!settings.elevenVoiceId) throw new Error('ElevenLabs 목소리를 선택하세요.');
    const res = await fetchRetry(
      `https://api.elevenlabs.io/v1/text-to-speech/${settings.elevenVoiceId}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'xi-api-key': settings.elevenlabsKey },
        body: JSON.stringify({ text, model_id: settings.elevenModel })
      }, { label: 'ElevenLabs' });
    fs.writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
  } else {
    if (!settings.openaiKey) throw new Error('설정에서 OpenAI API 키를 입력하세요.');
    const res = await fetchRetry('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${settings.openaiKey}` },
      body: JSON.stringify({
        model: settings.openaiTtsModel, voice: settings.openaiVoice, input: text,
        response_format: 'mp3',
        instructions: '한국어 유튜브 내레이션. 또렷하고 자연스럽게, 문장 끝을 흐리지 말 것.'
      })
    }, { label: 'OpenAI TTS' });
    fs.writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
  }
  // 속도 조절 + 음량 맞춤 + 끝에 0.35초 여백
  const speed = Math.min(2, Math.max(0.5, Number(settings.ttsSpeed) || 1));
  await ffmpeg(['-i', raw, '-af', `atempo=${speed},loudnorm=I=-16:TP=-1.5:LRA=11,apad=pad_dur=0.35`, '-ar', '44100', '-ac', '2', '-b:a', '192k', outFile]);
  fs.unlinkSync(raw);
  return { file: outFile, duration: await mediaDuration(outFile) };
}

// ---------------- 타입캐스트 ----------------
function typecastPrompt(settings) {
  const e = settings.typecastEmotion || 'smart';
  if (settings.typecastModel === 'ssfm-v21') {
    return { emotion_preset: e === 'smart' ? 'normal' : e, emotion_intensity: 1 };
  }
  if (e === 'smart') return { emotion_type: 'smart' };
  return { emotion_type: 'preset', emotion_preset: e, emotion_intensity: 1 };
}

async function typecastOnce(settings, text, outFile) {
  const res = await fetchRetry('https://api.typecast.ai/v1/text-to-speech', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-API-KEY': settings.typecastKey },
    body: JSON.stringify({
      voice_id: settings.typecastVoiceId, text, model: settings.typecastModel || 'ssfm-v30',
      language: 'kor', prompt: typecastPrompt(settings),
      output: { audio_format: 'mp3' }
    })
  }, { label: '타입캐스트' });
  fs.writeFileSync(outFile, Buffer.from(await res.arrayBuffer()));
}

async function typecastSpeak(settings, text, outFile) {
  if (!settings.typecastKey) throw new Error('설정에서 타입캐스트 API 키를 입력하세요.');
  if (!settings.typecastVoiceId) throw new Error('3단계에서 타입캐스트 목소리를 불러와 선택하세요.');
  // 한 번에 2000자까지라 길면 문장 단위로 나눠 만든 뒤 이어 붙입니다.
  if (text.length <= 1900) return typecastOnce(settings, text, outFile);
  const parts = [];
  let cur = '';
  for (const s of text.split(/(?<=[.?!…])\s+/)) {
    if ((cur + ' ' + s).length > 1900 && cur) { parts.push(cur); cur = s; } else cur = (cur + ' ' + s).trim();
  }
  if (cur) parts.push(cur);
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const f = outFile.replace(/\.mp3$/, `.part${i}.mp3`);
    await typecastOnce(settings, parts[i], f);
    files.push(f);
  }
  const list = outFile + '.txt';
  fs.writeFileSync(list, files.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', outFile]);
  files.concat(list).forEach(f => fs.unlinkSync(f));
}

async function listTypecastVoices(settings) {
  if (!settings.typecastKey) throw new Error('타입캐스트 API 키를 먼저 설정에 저장하세요.');
  const model = settings.typecastModel || 'ssfm-v30';
  const res = await fetchRetry(`https://api.typecast.ai/v3/voices?model=${encodeURIComponent(model)}`, {
    headers: { 'X-API-KEY': settings.typecastKey }
  }, { label: '타입캐스트' });
  const j = await res.json();
  const G = { male: '남', female: '여' };
  const A = { child: '아이', teenager: '10대', young_adult: '청년', middle_age: '중년', elder: '노년' };
  return j.map(v => {
    const name = (v.voice_name && (v.voice_name.kor || v.voice_name.eng)) || v.voice_id;
    const meta = [G[v.gender], A[v.age]].filter(Boolean).join('·');
    return { id: v.voice_id, name: meta ? `${name} (${meta})` : name, preview: v.preview_url };
  });
}

async function listElevenVoices(settings) {
  if (!settings.elevenlabsKey) throw new Error('ElevenLabs API 키를 먼저 저장하세요.');
  const res = await fetchRetry('https://api.elevenlabs.io/v1/voices', {
    headers: { 'xi-api-key': settings.elevenlabsKey }
  }, { label: 'ElevenLabs' });
  const j = await res.json();
  return j.voices.map(v => ({ id: v.voice_id, name: v.name, labels: v.labels }));
}

// ---------------- 이미지 ----------------
const MOCK_COLORS = ['#2d3a8c', '#8c2d5a', '#2d8c6a', '#8c6a2d', '#5a2d8c', '#2d6a8c', '#8c3a2d'];

async function generateImage(settings, prompt, outFile, { index = 0, size = 'landscape', style } = {}) {
  const fullPrompt = `${prompt}. Style: ${style || settings.imageStyle}. 16:9 cinematic composition, high detail, no text, no letters, no watermark.`;
  if (settings.mockMode) {
    const c = MOCK_COLORS[index % MOCK_COLORS.length];
    await ffmpeg(['-f', 'lavfi', '-i', `gradients=s=1536x1024:c0=${c}:c1=#111111:x0=0:y0=0:x1=1536:y1=1024:nb_colors=2`, '-frames:v', '1', outFile]);
    return outFile;
  }
  if (settings.imageProvider === 'fal') {
    if (!settings.falKey) throw new Error('설정에서 fal.ai API 키를 입력하세요.');
    const res = await fetchRetry(`https://fal.run/${settings.falModel}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Key ${settings.falKey}` },
      body: JSON.stringify({ prompt: fullPrompt, image_size: 'landscape_16_9', num_images: 1 })
    }, { label: 'fal.ai' });
    const j = await res.json();
    const img = await fetchRetry(j.images[0].url, {}, { label: '이미지 다운로드' });
    fs.writeFileSync(outFile, Buffer.from(await img.arrayBuffer()));
    return outFile;
  }
  if (!settings.openaiKey) throw new Error('설정에서 OpenAI API 키를 입력하세요.');
  const d = await openaiImage(settings, fullPrompt);
  if (d.b64_json) fs.writeFileSync(outFile, Buffer.from(d.b64_json, 'base64'));
  else {
    const img = await fetchRetry(d.url, {}, { label: '이미지 다운로드' });
    fs.writeFileSync(outFile, Buffer.from(await img.arrayBuffer()));
  }
  return outFile;
}

// OpenAI 이미지 모델은 이름이 자주 바뀌어서, 설정한 모델이 없으면 다음 후보로 자동 전환합니다.
const IMAGE_MODEL_CANDIDATES = ['gpt-image-2', 'gpt-image-2.5-flare', 'gpt-image-1.5', 'gpt-image-1-mini', 'gpt-image-1'];
let workingImageModel = null;

async function openaiImage(settings, prompt) {
  const first = workingImageModel || settings.openaiImageModel;
  const models = [first, ...IMAGE_MODEL_CANDIDATES.filter(m => m !== first)].filter(Boolean);
  let lastErr;
  for (const model of models) {
    for (const size of ['1536x1024', 'auto']) {
      try {
        const res = await fetchRetry('https://api.openai.com/v1/images/generations', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${settings.openaiKey}` },
          body: JSON.stringify({ model, prompt, n: 1, size, quality: settings.openaiImageQuality || 'low' })
        }, { label: 'OpenAI 이미지' });
        const j = await res.json();
        if (model !== settings.openaiImageModel) {
          workingImageModel = model;
          try { require('../settings').save({ openaiImageModel: model }); } catch { /* 저장 실패는 무시 */ }
        }
        return j.data[0];
      } catch (e) {
        lastErr = e;
        const msg = e.message || '';
        if (/model/i.test(msg) && /(does not exist|not found|invalid|access|verified|verify)/i.test(msg)) break; // 다음 모델
        if (/size/i.test(msg) && size !== 'auto') continue; // 크기만 바꿔서 재시도
        throw e; // 다른 오류(키·잔액 등)는 그대로 보여줌
      }
    }
  }
  throw new Error('사용할 수 있는 OpenAI 이미지 모델을 찾지 못했어요. 조직 인증(Verify organization)이 필요할 수 있어요.\n' + (lastErr ? lastErr.message : ''));
}

module.exports = { synthesize, listElevenVoices, listTypecastVoices, generateImage };

/* global api, Compose */
const $ = id => document.getElementById(id);
const SELFTEST = new URLSearchParams(location.search).get('selftest') === '1';

let settings = {};
let state = freshState();

function freshState() {
  return {
    dir: null, url: '', genre: '', topic: '', minutes: 8,
    meta: null, transcript: '', analysis: null, titles: [], thumbTexts: [],
    title: '', thumbText: '', scenes: [], thumbnailPrompt: '', description: '', tags: [],
    subOn: true, subSize: 58, bgm: '', bgmVolume: 12, output: null,
    // v2.0 스타일 템플릿
    styleId: '', memo: null, chapters: [], review: null, lfWarnings: [], sources: [], costOk: ''
  };
}

// ---------- 공통 ----------
const sep = () => (state.dir && state.dir.includes('\\') ? '\\' : '/');
const join = (...p) => p.join(sep());

function toast(msg, err = false) {
  const t = $('toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), err ? 8000 : 3000);
}
function log(m) { const l = $('log'); l.textContent += m + '\n'; l.scrollTop = l.scrollHeight; }

// 버튼을 잠그고 작업 실행, 에러는 토스트로
async function busy(btn, fn) {
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = '처리 중...';
  try { return await fn(); }
  catch (e) { toast(e.message, true); log('❌ ' + e.message); if (SELFTEST) throw e; }
  finally { btn.disabled = false; btn.textContent = label; }
}

function go(step) {
  document.querySelectorAll('.step').forEach(b => b.classList.toggle('active', b.dataset.step === step));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === step));
}
document.querySelectorAll('.step').forEach(b => b.onclick = () => go(b.dataset.step));

async function save() {
  if (state.dir) await api.saveProject(state.dir, state);
}

// ---------- 설정 ----------
const SETTING_FIELDS = ['mockMode', 'llmProvider', 'anthropicKey', 'anthropicModel', 'openaiKey', 'openaiModel', 'openaiTtsModel',
  'elevenlabsKey', 'elevenModel', 'typecastKey', 'typecastModel', 'openaiImageModel', 'openaiImageQuality', 'falKey', 'falModel', 'imageConcurrency', 'outputDir',
  'pexelsKey', 'pixabayKey', 'youtubeKey', 'freesoundKey', 'priceTtsPer1k', 'priceImage', 'readNumbers', 'updateUrl', 'autoUpdate'];

async function loadSettings() {
  settings = await api.getSettings();
  for (const k of SETTING_FIELDS) {
    const el = $('s_' + k);
    if (el.type === 'checkbox') el.checked = !!settings[k];
    else if (el.type === 'password') { el.value = ''; el.placeholder = settings[k] ? '저장됨 (바꾸려면 새로 입력)' : el.placeholder; }
    else el.value = settings[k] ?? '';
  }
  ['ttsProvider', 'openaiVoice', 'imageProvider', 'imageStyle'].forEach(k => { if (settings[k]) $(k).value = settings[k]; });
  $('ttsSpeed').value = settings.ttsSpeed || 1; $('speedVal').textContent = Number($('ttsSpeed').value).toFixed(2);
  if (settings.typecastVoiceId && !$('typecastVoiceId').value) {
    $('typecastVoiceId').innerHTML = `<option value="${settings.typecastVoiceId}">저장된 목소리</option>`;
  }
  if (settings.typecastEmotion) $('typecastEmotion').value = settings.typecastEmotion;
  if (settings.elevenVoiceId) {
    $('elevenVoiceId').innerHTML = `<option value="${settings.elevenVoiceId}">저장된 목소리</option>`;
  }
  $('mockBadge').classList.toggle('hidden', !settings.mockMode);
  syncTtsUi();
}

$('btnSettings').onclick = () => $('settingsModal').classList.remove('hidden');
$('btnCloseSettings').onclick = () => $('settingsModal').classList.add('hidden');
$('btnPickDir').onclick = async () => { const d = await api.pickDir(); if (d) $('s_outputDir').value = d; };
$('btnSaveSettings').onclick = async () => {
  const p = {};
  for (const k of SETTING_FIELDS) {
    const el = $('s_' + k);
    if (el.type === 'checkbox') p[k] = el.checked;
    else if (el.type === 'password') { if (el.value.trim()) p[k] = el.value.trim(); }
    else if (el.type === 'number') p[k] = Number(el.value);
    else p[k] = el.value.trim();
  }
  await api.setSettings(p);
  await loadSettings();
  $('settingsModal').classList.add('hidden');
  toast('설정을 저장했어요.');
};

// 3단계 화면의 선택값도 설정에 저장 (다음 영상에도 유지)
async function saveStyleSettings() {
  await api.setSettings({
    ttsProvider: $('ttsProvider').value, openaiVoice: $('openaiVoice').value,
    elevenVoiceId: $('elevenVoiceId').value || settings.elevenVoiceId || '',
    typecastVoiceId: $('typecastVoiceId').value || settings.typecastVoiceId || '',
    typecastEmotion: $('typecastEmotion').value,
    ttsSpeed: Number($('ttsSpeed').value), imageProvider: $('imageProvider').value, imageStyle: $('imageStyle').value
  });
  settings = await api.getSettings();
}

// ---------- 1. 기획 ----------
async function initGenres() {
  const g = await api.genres();
  $('genre').innerHTML = g.map(x => `<option>${x}</option>`).join('');
}

$('btnAnalyze').onclick = () => busy($('btnAnalyze'), async () => {
  state.url = $('url').value.trim();
  state.genre = $('genre').value;
  state.topic = $('topic').value.trim();
  state.minutes = Number($('minutes').value) || 8;
  state.styleId = $('lfStyle').value;
  if (!state.dir) state.dir = await api.createProject(state.topic || state.genre);
  state.meta = null; state.transcript = '';
  if (state.url) {
    log('원본 영상 분석 중...');
    try {
      const v = await api.fetchVideo(state.url, state.dir);
      state.meta = v.meta; state.transcript = v.transcript;
      if (v.warning) toast(v.warning);
    } catch (e) {
      // 영상 정보를 못 가져와도 주제만으로 계속 진행
      log('⚠️ 원본 영상을 못 가져왔어요: ' + e.message.split('\n').pop());
      toast('원본 영상 정보를 가져오지 못해서 주제만으로 기획할게요.\n(주소가 맞는지, 비공개 영상이 아닌지 확인해 주세요)');
    }
  }
  log('기획 생성 중...');
  const r = await api.analyze({ meta: state.meta, transcript: state.transcript, genre: state.genre, topic: state.topic });
  state.analysis = r.analysis; state.titles = r.titles || []; state.thumbTexts = r.thumbnail_texts || [];
  state.topic = r.topic || state.topic;
  state.title = state.titles[0] || ''; state.thumbText = state.thumbTexts[0] || '';
  renderPlan(); await save();
});

function renderPlan() {
  if (!state.analysis) return;
  $('analysisBox').classList.remove('hidden');
  const m = state.meta;
  $('srcMeta').textContent = m ? `원본: ${m.title} · ${m.channel || ''} · 조회수 ${m.views ? m.views.toLocaleString() : '?'}` : '원본 영상 없이 기획';
  const a = state.analysis;
  $('analysisText').innerHTML = `<p><b>훅</b> ${esc(a.hook || '')}</p><p><b>구성</b> ${(a.structure || []).map(esc).join(' → ')}</p>` +
    `<ul>${(a.why_it_worked || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  $('finalTopic').value = state.topic;
  choiceList($('titleList'), state.titles, state.title, v => { state.title = v; $('customTitle').value = ''; });
  choiceList($('thumbList'), state.thumbTexts, state.thumbText, v => { state.thumbText = v; $('customThumb').value = ''; });
}

function choiceList(el, items, selected, onPick) {
  el.innerHTML = '';
  items.forEach(t => {
    const d = document.createElement('div');
    d.className = 'choice' + (t === selected ? ' sel' : '');
    d.textContent = t;
    d.onclick = () => { el.querySelectorAll('.choice').forEach(c => c.classList.remove('sel')); d.classList.add('sel'); onPick(t); };
    el.appendChild(d);
  });
}

$('toScript').onclick = async () => {
  if ($('customTitle').value.trim()) state.title = $('customTitle').value.trim();
  if ($('customThumb').value.trim()) state.thumbText = $('customThumb').value.trim();
  state.topic = $('finalTopic').value.trim() || state.topic;
  if (!state.title) return toast('제목을 골라주세요.', true);
  await save(); go('script');
  if (!state.scenes.length && !SELFTEST) $('btnScript').click();
};

// ---------- 2. 대본 ----------
$('btnScript').onclick = () => busy($('btnScript'), async () => {
  if (!state.title) { go('plan'); throw new Error('먼저 1단계에서 제목을 정하세요.'); }
  if (state.scenes.length && !SELFTEST && !confirm('지금 대본을 지우고 새로 만들까요?')) return;
  state.styleId = $('lfStyle').value || state.styleId;
  if (state.styleId) return Longform.run();
  $('lfPanel').classList.add('hidden');
  log('대본 작성 중... (1~2분 걸릴 수 있어요)');
  const r = await api.writeScript({
    analysis: state.analysis, topic: state.topic, title: state.title, genre: state.genre,
    minutes: state.minutes, imageStyle: $('imageStyle').value
  });
  state.scenes = r.scenes.map(s => ({ narration: s.narration, image_prompt: s.image_prompt }));
  state.thumbnailPrompt = r.thumbnail_prompt || '';
  state.description = r.description || ''; state.tags = r.tags || [];
  renderScenes(); await save();
});

$('btnAddScene').onclick = () => { state.scenes.push({ narration: '', image_prompt: '' }); renderScenes(); };

function renderScenes() {
  const list = $('sceneList');
  list.innerHTML = '';
  state.scenes.forEach((s, i) => {
    const el = document.createElement('div');
    el.className = 'scene' + (s.type === 'chapter' ? ' chapter' : '');
    const badges = s.kind ? `<div class="badges"><span class="badge">${s.chapter ? s.chapter + '장' : ''}</span><span class="badge">${esc(s.kind)}</span>` +
      (s.type && s.type !== 'chapter' ? `<span class="badge">${esc(Longform.typeLabel(s.type))}</span>` : '') + (s.number ? `<span class="badge num">${esc(s.number)}</span>` : '') + '</div>' : '';
    el.innerHTML = `<div class="num">${i + 1}</div>
      <div>${badges}<textarea class="narr"></textarea><textarea class="prompt" placeholder="이미지 프롬프트 (영어)"></textarea>
        <div class="tools"><button data-a="up">↑</button><button data-a="down">↓</button><button data-a="del">삭제</button></div></div>
      <div><div class="thumb">이미지 없음</div><div class="tools"><button data-a="img">이미지 만들기</button></div></div>`;
    const [narr, prompt] = el.querySelectorAll('textarea');
    narr.value = s.narration; prompt.value = s.image_prompt;
    narr.oninput = () => { s.narration = narr.value; updateStat(); };
    prompt.oninput = () => { s.image_prompt = prompt.value; };
    el.querySelectorAll('button').forEach(b => b.onclick = () => sceneAction(b, i));
    if (s.image) api.dataUrl(s.image).then(u => { el.querySelector('.thumb').innerHTML = `<img src="${u}">`; }).catch(() => {});
    list.appendChild(el);
  });
  $('toStyle').classList.toggle('hidden', !state.scenes.length);
  updateStat();
}

function updateStat() {
  const chars = state.scenes.reduce((a, s) => a + s.narration.length, 0);
  $('scriptStat').textContent = state.scenes.length ? `장면 ${state.scenes.length}개 · ${chars.toLocaleString()}자 · 예상 ${(chars / 330).toFixed(1)}분` : '';
}

async function sceneAction(btn, i) {
  const a = btn.dataset.a, sc = state.scenes;
  if (a === 'up' && i > 0) [sc[i - 1], sc[i]] = [sc[i], sc[i - 1]];
  else if (a === 'down' && i < sc.length - 1) [sc[i + 1], sc[i]] = [sc[i], sc[i + 1]];
  else if (a === 'del') sc.splice(i, 1);
  else if (a === 'img') {
    await saveStyleSettings();
    await busy(btn, () => makeImage(sc[i], i, true));
  }
  renderScenes(); await save();
}

$('toStyle').onclick = async () => { await save(); go('style'); };

// ---------- 3. 목소리·화풍 ----------
function syncTtsUi() {
  const p = $('ttsProvider').value;
  $('elevenVoiceWrap').classList.toggle('hidden', p !== 'elevenlabs');
  $('openaiVoiceWrap').classList.toggle('hidden', p !== 'openai');
  $('typecastVoiceWrap').classList.toggle('hidden', p !== 'typecast');
  $('typecastEmotionWrap').classList.toggle('hidden', p !== 'typecast');
}
$('ttsProvider').onchange = syncTtsUi;
$('ttsSpeed').oninput = () => $('speedVal').textContent = Number($('ttsSpeed').value).toFixed(2);
$('bgmVolume').oninput = () => $('bgmVal').textContent = $('bgmVolume').value;
$('btnLoadVoices').onclick = () => busy($('btnLoadVoices'), async () => {
  const v = await api.voices('elevenlabs');
  $('elevenVoiceId').innerHTML = v.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('');
});
$('btnLoadTcVoices').onclick = () => busy($('btnLoadTcVoices'), async () => {
  const keep = $('typecastVoiceId').value || settings.typecastVoiceId;
  const v = await api.voices('typecast');
  $('typecastVoiceId').innerHTML = v.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('');
  if (keep && v.some(x => x.id === keep)) $('typecastVoiceId').value = keep;
  toast(`목소리 ${v.length}개를 불러왔어요.`);
});
$('btnBgm').onclick = async () => { const f = await api.pickAudio(); if (f) { state.bgm = f; $('bgm').value = f; } };
$('btnPreviewVoice').onclick = () => busy($('btnPreviewVoice'), async () => {
  await saveStyleSettings();
  const text = state.scenes[0]?.narration || '안녕하세요. 오늘도 흥미로운 이야기를 준비했습니다.';
  const f = await api.ttsPreview(text.slice(0, 200));
  const a = $('previewAudio'); a.src = fileUrl(f); a.classList.remove('hidden'); a.play();
});
$('toMake').onclick = async () => { await saveStyleSettings(); readStyle(); await save(); go('make'); };

function readStyle() {
  state.subOn = $('subOn').value === '1';
  state.subSize = Number($('subSize').value) || 58;
  state.bgmVolume = Number($('bgmVolume').value);
}

// ---------- 4. 제작 ----------
function setProgress(pct, text) { $('bar').style.width = pct + '%'; if (text) $('stageText').textContent = text; }

const voiceKey = () => [settings.mockMode, settings.ttsProvider,
  settings.ttsProvider === 'elevenlabs' ? settings.elevenVoiceId : settings.ttsProvider === 'typecast' ? settings.typecastVoiceId + settings.typecastModel + settings.typecastEmotion : settings.openaiVoice,
  settings.ttsSpeed].join('|');
const imageKey = s => [settings.mockMode, settings.imageProvider, Longform.style() ? Longform.style().id : settings.imageStyle, s.type === 'chapter' ? 'ch:' + s.cardTitle : s.image_prompt].join('|');

async function makeImage(s, i, force = false) {
  if (!force && s.image && s.imageKey === imageKey(s) && await api.exists(s.image)) return;
  const out = join(state.dir, 'images', `scene_${String(i).padStart(3, '0')}_${Date.now() % 100000}.png`);
  const st = Longform.style();
  if (s.type === 'chapter') s.image = await api.writeBase64(out, await Compose.chapterCard(s.chapter, s.cardTitle || '', st ? st.palette : {}));
  else s.image = await api.image(s.image_prompt || s.narration, out, { index: i, style: st ? st.imageStyle : undefined });
  s.imageKey = imageKey(s);
}

// 음성 → 이미지 → 자막 PNG 를 준비합니다 (영상 만들기, 첫 장 미리보기에서 함께 사용)
async function prepareScenes(scenes, { from = 0, to = 70, images = true, voice = true } = {}) {
  const n = scenes.length, span = to - from;
  let done = 0;
  if (voice) {
    await pool(scenes, 3, async (s, i) => {
      const key = voiceKey() + '|' + s.narration;
      if (!(s.audio && s.audioKey === key && await api.exists(s.audio))) {
        const r = await api.tts(s.narration, join(state.dir, 'audio', `scene_${String(state.scenes.indexOf(s)).padStart(3, '0')}.mp3`));
        s.audio = r.file; s.duration = r.duration; s.audioKey = key;
      }
      setProgress(from + ++done / n * span * 0.45, `음성 만드는 중 ${done}/${n}`);
    });
    log('✅ 음성 완료'); await save();
  }
  if (images) {
    done = 0;
    await pool(scenes, settings.imageConcurrency || 3, async s => {
      await makeImage(s, state.scenes.indexOf(s));
      setProgress(from + span * 0.45 + ++done / n * span * 0.45, `그림 만드는 중 ${done}/${n}`);
    });
    log('✅ 그림 완료'); await save();
  }
  if (voice) {
    setProgress(from + span * 0.92, '자막 만드는 중');
    const cap = Longform.style() ? Longform.style().caption : null;
    for (const s of scenes) {
      const i = state.scenes.indexOf(s);
      const timed = Compose.timeSubs(Compose.splitSubs(s.narration), s.duration);
      s.subs = [];
      for (let k = 0; k < timed.length; k++) {
        const png = join(state.dir, 'subs', `s${String(i).padStart(3, '0')}_${String(k).padStart(2, '0')}.png`);
        if (s.type === 'chapter') continue; // 장 제목 카드는 화면에 제목이 크게 있으니 자막 생략
        if (state.subOn) await api.writeBase64(png, await Compose.subtitlePng(timed[k].text, state.subSize, 1920, 1080, cap));
        s.subs.push({ ...timed[k], png });
      }
    }
  }
}

$('btnMake').onclick = () => busy($('btnMake'), async () => {
  readStyle(); await saveStyleSettings();
  const scenes = state.scenes.filter(s => s.narration.trim());
  if (!scenes.length) { go('script'); throw new Error('대본이 비어 있어요.'); }
  if (!(await Longform.confirmCost(scenes))) return null;
  $('result').classList.add('hidden'); $('log').textContent = '';
  await prepareScenes(scenes, { from: 0, to: 68 });

  // 4) 썸네일
  setProgress(70, '썸네일 만드는 중');
  const thumbBg = join(state.dir, 'images', 'thumbnail_bg.png');
  if (!(await api.exists(thumbBg)) || state.thumbBgKey !== imageKey({ image_prompt: state.thumbnailPrompt })) {
    await api.image(state.thumbnailPrompt || state.title, thumbBg, { index: 99 });
    state.thumbBgKey = imageKey({ image_prompt: state.thumbnailPrompt });
  }
  const thumbFile = join(state.dir, 'output', 'thumbnail.png');
  await api.writeBase64(thumbFile, await Compose.thumbnail(await api.dataUrl(thumbBg), state.thumbText || state.title));
  log('✅ 썸네일 완료');

  // 5) 영상 합치기
  const renderScenesArg = scenes.map(s => ({
    image: s.image, audio: s.audio, duration: s.duration,
    subs: state.subOn ? s.subs : []
  }));
  const final = await api.renderVideo(state.dir, renderScenesArg, {
    bgm: state.bgm || null, bgmVolume: state.bgmVolume / 100
  });
  // 자막 파일용 타이밍은 자막을 꺼도 남겨둡니다
  const script = scenes.map((s, i) => `[${i + 1}] ${s.narration}`).join('\n\n');
  await api.writeText(join(state.dir, 'output', 'script.txt'), `${state.title}\n\n${script}`);
  await api.writeText(join(state.dir, 'output', 'description.txt'), fullDescription());
  state.output = { video: final, thumbnail: thumbFile };
  await save();
  setProgress(100, '완성!');
  log('🎉 완성: ' + final);
  showResult();
  renderScenes(); // 대본 화면의 장면 이미지도 새로 고침
  return final;
});

api.onProgress(p => {
  if (p.stage === 'render') setProgress(72 + p.current / p.total * 25, `영상 합치는 중 ${p.current}/${p.total}`);
  else if (p.stage === 'concat') setProgress(97, '이어 붙이는 중');
  else if (p.stage === 'bgm') setProgress(98, '배경음악 넣는 중');
});
api.onLog(log);

async function showResult() {
  if (!state.output) return;
  $('result').classList.remove('hidden');
  $('resultVideo').src = fileUrl(state.output.video);
  $('resultThumb').src = await api.dataUrl(state.output.thumbnail);
  $('resultDesc').value = fullDescription();
}
function fullDescription() {
  let d = `${state.title}\n\n${state.description}\n\n${state.tags.map(t => '#' + t.replace(/\s/g, '')).join(' ')}`;
  if (state.styleId) {
    if (state.chapters.length) {
      // 장 시작 시각 (챕터)
      let t = 0; const marks = [];
      state.scenes.forEach(s => { if (s.type === 'chapter') marks.push(`${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')} ${s.chapter}장 ${s.cardTitle}`); t += s.duration || 0; });
      if (marks.length && marks[0].startsWith('0:00')) d += `\n\n⏱ 타임라인\n${marks.join('\n')}`;
    }
    if (state.sources.length) d += `\n\n📚 참고 자료\n${state.sources.map(x => '- ' + x).join('\n')}`;
    d += '\n\n※ 이 영상은 AI(대본·그림·목소리)를 활용해 제작했습니다. 유튜브 업로드 시 "변경되거나 합성된 콘텐츠" 항목도 확인해 주세요.';
  }
  return d;
}
$('btnOpenFolder').onclick = () => api.open(join(state.dir, 'output'));
$('btnOpenVideo').onclick = () => api.open(state.output.video);

// ---------- 자동 업데이트 ----------
const Updater = {
  async check(manual = false) {
    const c = await api.updateCheck();
    if (!c.configured) { if (manual) toast('업데이트 주소가 비어 있어요. 설정에 latest.json 주소를 넣어 주세요.', true); return c; }
    if (!c.available) { if (manual) toast(`최신 버전이에요 (v${c.current}).`); return c; }
    $('updateText').textContent = `새 버전 v${c.latest}이 나왔어요 (지금 v${c.current})\n${c.notes}`;
    $('updateBar').classList.remove('hidden');
    return c;
  },
  async apply() {
    const btn = $('btnDoUpdate');
    btn.disabled = true; btn.textContent = '설치 중...';
    try {
      const r = await api.updateApply();
      if (!r.installed) { $('updateBar').classList.add('hidden'); return toast('이미 최신 버전이에요.'); }
      $('updateText').textContent = `v${r.installed} 설치 완료! 앱을 다시 시작할게요...`;
      setTimeout(() => api.relaunch(), 1200);
    } catch (e) {
      toast('업데이트 실패: ' + e.message + '\n(지금 버전은 그대로예요)', true);
      btn.disabled = false; btn.textContent = '다시 시도';
    }
  }
};
$('btnDoUpdate').onclick = () => Updater.apply();
$('btnLaterUpdate').onclick = () => $('updateBar').classList.add('hidden');
$('btnCheckUpdate').onclick = async () => {
  const url = $('s_updateUrl').value.trim();
  if (url !== (settings.updateUrl || '')) await api.setSettings({ updateUrl: url });
  settings = await api.getSettings();
  try { await Updater.check(true); } catch (e) { toast(e.message, true); }
};

// ---------- 프로젝트 열기 ----------
$('btnOpenProject').onclick = async () => {
  try {
    const r = await api.openProject();
    if (!r) return;
    if (r.data && r.data.kind === 'ranking') { Ranking.load(r.dir, r.data); go('ranking'); toast('순위 쇼츠 프로젝트를 불러왔어요.'); return; }
    state = { ...freshState(), ...r.data, dir: r.dir };
    $('url').value = state.url; $('topic').value = state.topic; $('minutes').value = state.minutes;
    if (state.genre) $('genre').value = state.genre;
    $('subOn').value = state.subOn ? '1' : '0'; $('subSize').value = state.subSize;
    $('bgm').value = state.bgm || ''; $('bgmVolume').value = state.bgmVolume; $('bgmVal').textContent = state.bgmVolume;
    renderPlan(); renderScenes(); showResult(); Longform.restore();
    go(state.scenes.length ? 'script' : 'plan');
    toast('프로젝트를 불러왔어요.');
  } catch (e) { toast(e.message, true); }
};

// ---------- 도우미 ----------
async function pool(items, limit, fn) {
  let idx = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) { const i = idx++; await fn(items[i], i); }
  }));
}
// Windows 경로(C:\...)도 올바른 file:/// 주소로 바꿉니다.
function fileUrl(p) { return encodeURI('file:///' + p.replace(/\\/g, '/').replace(/^\/+/, '')).replace(/#/g, '%23') + '?t=' + Date.now(); }
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---------- 시작 ----------
(async () => {
  await initGenres();
  await loadSettings();
  try {
    const v = await api.appVersion();
    $('appVersion').textContent = 'v' + v.version;
    document.title = 'VideoRecipe v' + v.version;
    $('appVersion').onclick = () => toast(v.changelog.map(c => `v${c.version}: ${c.notes}`).join('\n'));
  } catch (e) { /* 버전 표시는 실패해도 앱 사용에 지장 없음 */ }
  if (SELFTEST) await new Promise(r => (document.readyState === 'complete' ? r() : window.addEventListener('load', r)));
  if (!SELFTEST && settings.autoUpdate !== false) Updater.check().catch(() => { /* 인터넷이 없으면 조용히 넘어감 */ });
  if (SELFTEST) {
    const suite = new URLSearchParams(location.search).get('suite');
    if (suite === 'ranking') Ranking.selftest(); else if (suite === 'longform') Longform.selftest(); else runSelftest();
  }
})();

// 자가 테스트: 테스트 모드로 기획 → 대본 → 제작까지 자동 실행
async function runSelftest() {
  try {
    await api.setSettings({ mockMode: true });
    await loadSettings();
    $('url').value = 'https://www.youtube.com/watch?v=test';
    $('topic').value = '자가 테스트 주제';
    $('minutes').value = 2;
    await $('btnAnalyze').onclick();
    await $('toScript').onclick();
    await $('btnScript').onclick();
    go('style'); await $('toMake').onclick();
    const final = await $('btnMake').onclick();
    api.selftestDone({ ok: !!final, final, dir: state.dir, scenes: state.scenes.length });
  } catch (e) {
    api.selftestDone({ ok: false, error: e.message, stack: e.stack });
  }
}

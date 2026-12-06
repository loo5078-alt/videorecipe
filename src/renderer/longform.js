// v2.0 스타일 템플릿 롱폼: 근거 메모 → 장 구성 대본 → AI 채점 → 장면 설계 → 비용 확인 → 컷 시트 → 첫 장 미리보기
/* global api, $, state, settings, toast, busy, log, save, go, esc, renderScenes, prepareScenes, makeImage, fileUrl, join, SELFTEST, setProgress, readStyle, saveStyleSettings */
const Longform = (() => {
  let styles = [];
  const STEPS = ['근거 메모', '장 구성 대본', 'AI 채점', '장면 설계'];

  const style = () => styles.find(s => s.id === state.styleId) || null;
  const typeLabel = id => { const st = style(); const t = st && st.sceneTypes.find(x => x.id === id); return t ? t.label : id; };

  async function init() {
    styles = await api.lfStyles();
    $('lfStyle').innerHTML = '<option value="">기본 (장면 나열형)</option>' +
      styles.map(s => `<option value="${esc(s.id)}">${s.order}. ${esc(s.name)}</option>`).join('');
    $('lfStyle').onchange = () => { state.styleId = $('lfStyle').value; showInfo(); save(); };
    showInfo();
  }

  function showInfo() {
    const st = style() || styles.find(s => s.id === $('lfStyle').value);
    $('lfStyleInfo').innerHTML = st
      ? `<b>${esc(st.name)}</b> · ${esc(st.summary)}<br>어울리는 주제: ${esc(st.suits)}<br>장면 종류: ${st.sceneTypes.map(t => esc(t.label)).join(', ')}`
      : '기본 방식은 장면마다 그림 한 장과 낭독으로 만들어요. 스타일을 고르면 장 구성 대본, AI 채점, 장면 설계, 컷 시트가 추가돼요.';
  }

  function setStep(k) {
    $('lfSteps').innerHTML = STEPS.map((n, i) => `<span class="${i < k ? 'done' : i === k ? 'on' : ''}">${i < k ? '✓ ' : ''}${n}</span>`).join('');
  }

  // 대본 만들기 전체 흐름
  async function run() {
    const st = style();
    if (!st) throw new Error('스타일을 찾을 수 없어요.');
    $('lfPanel').classList.remove('hidden');
    $('lfReview').classList.add('hidden'); $('lfReport').classList.add('hidden'); $('lfWarnings').innerHTML = '';
    state.scenes = []; renderScenes();

    setStep(0); log('📝 근거 메모 만드는 중...');
    state.memo = await api.lfResearch({ topic: state.topic, styleId: st.id });
    renderMemo(); await save();

    setStep(1); log('✍️ 장 구성 대본 쓰는 중... (1~2분)');
    const w = await api.lfWrite({ topic: state.topic, title: state.title, styleId: st.id, minutes: state.minutes, memo: state.memo });
    state.chapters = w.chapters; state.description = w.description || ''; state.tags = w.tags || [];
    state.thumbnailPrompt = w.thumbnail_prompt || ''; state.sources = w.sources || [];
    await save();

    setStep(2); log('🧐 다른 AI가 대본을 채점하는 중...');
    state.review = await api.lfReview({ chapters: state.chapters, title: state.title });
    renderReview(); await save();

    await plan();
  }

  async function plan() {
    setStep(3); log('🎬 장면 설계 중...');
    const r = await api.lfPlan({ chapters: state.chapters, styleId: state.styleId });
    state.scenes = r.scenes; state.lfWarnings = r.warnings;
    setStep(4);
    renderScenes(); renderReport(); await save();
    log(`✅ 대본 완료: ${state.chapters.length}개 장, 장면 ${state.scenes.length}개`);
  }

  function renderMemo() {
    const facts = (state.memo && state.memo.facts) || [];
    $('lfMemoCount').textContent = `(${facts.length}개)`;
    $('lfMemo').innerHTML = facts.map(f => `<div class="fact ${f.confidence === 'low' ? 'low' : ''}">${esc(f.fact)}
      <div class="src">출처: ${esc(f.source || '없음')} · ${f.confidence === 'high' ? '확실' : f.confidence === 'medium' ? '대체로 확실' : '확실하지 않음 (대본에 안 씀)'}</div></div>`).join('');
  }

  function renderReview() {
    const r = state.review;
    if (!r) return;
    const ok = (r.score || 0) >= 80;
    $('lfReview').classList.remove('hidden');
    $('lfReview').innerHTML = `<div><span class="score ${ok ? 'ok' : 'no'}">${r.score ?? '?'}점</span> ${ok ? '통과' : '고치는 걸 추천해요'}</div>
      ${(r.strengths || []).length ? `<div class="muted small">좋은 점: ${r.strengths.map(esc).join(' / ')}</div>` : ''}
      <ul>${(r.issues || []).map(i => `<li><b>${i.chapter}장</b> ${esc(i.problem)} → <span class="muted">${esc(i.fix)}</span></li>`).join('')}</ul>
      <div class="row"><button id="lfBtnRevise" class="ghost" ${(r.issues || []).length ? '' : 'disabled'}>✏️ 지적 반영해서 고치기</button><button id="lfBtnReplan" class="ghost">🎬 장면 다시 설계</button></div>`;
    $('lfBtnRevise').onclick = () => busy($('lfBtnRevise'), revise);
    $('lfBtnReplan').onclick = () => busy($('lfBtnReplan'), async () => { if (!state.chapters.length) throw new Error('대본이 없어요.'); await plan(); });
  }

  async function revise() {
    log('✏️ 지적 반영해서 고치는 중...');
    const r = await api.lfRevise({ chapters: state.chapters, title: state.title, styleId: state.styleId, issues: state.review.issues });
    state.chapters = r.chapters;
    log('🧐 고친 대본 다시 채점 중...');
    state.review = await api.lfReview({ chapters: state.chapters, title: state.title });
    renderReview(); await plan();
  }

  function estimate(scenes = state.scenes) {
    const chars = scenes.reduce((a, s) => a + (s.narration || '').length, 0);
    const imgs = scenes.filter(s => s.type !== 'chapter').length + 1; // + 썸네일
    const won = (Number(settings.priceTtsPer1k) || 0) * chars / 1000 + (Number(settings.priceImage) || 0) * imgs;
    return { chars, imgs, won, minutes: chars / 330 };
  }

  function renderReport() {
    const e = estimate();
    $('lfReport').classList.remove('hidden');
    $('lfReport').innerHTML = `<div class="nums">
      <div><b>${state.chapters.length}개</b>장</div><div><b>${e.chars.toLocaleString()}자</b>글자 수</div>
      <div><b>약 ${e.minutes.toFixed(1)}분</b>예상 길이</div><div><b>${state.scenes.length}개</b>장면</div>
      <div><b>${e.won ? '약 ₩' + Math.round(e.won).toLocaleString() : '단가 미설정'}</b>예상 비용 (목소리 ${e.chars.toLocaleString()}자 + 그림 ${e.imgs}장)</div></div>
      ${e.won ? '' : '<div class="muted small">⚙️ 설정에 목소리·그림 단가를 넣으면 예상 금액도 보여요.</div>'}`;
    $('lfWarnings').innerHTML = (state.lfWarnings || []).map(w => `<li>${esc(w)}</li>`).join('');
  }

  // 돈이 드는 단계 전에 한 번 확인 (같은 내용이면 다시 묻지 않음)
  async function confirmCost(scenes) {
    if (settings.mockMode || SELFTEST) return true;
    const e = estimate(scenes);
    const key = `${e.chars}|${e.imgs}`;
    if (state.costOk === key) return true;
    const money = e.won ? ` (예상 약 ₩${Math.round(e.won).toLocaleString()})` : '';
    if (!confirm(`이제 비용이 드는 단계예요.\n목소리 약 ${e.chars.toLocaleString()}자, 그림 최대 ${e.imgs}장${money}\n이미 만든 음성·그림은 다시 만들지 않아요. 진행할까요?`)) return false;
    state.costOk = key; await save();
    return true;
  }

  // ---------- 컷 시트 ----------
  async function cutSheet() {
    const scenes = state.scenes.filter(s => s.narration.trim());
    if (!scenes.length) { go('script'); throw new Error('대본이 비어 있어요.'); }
    await saveStyleSettings();
    const body = scenes.filter(s => s.type !== 'chapter' || true);
    if (!(await confirmCost(body.map(s => ({ ...s, narration: '' }))))) return;
    $('log').textContent = '';
    await prepareScenes(body, { from: 0, to: 100, voice: false });
    setProgress(100, '컷 시트 준비 완료');
    await renderCutSheet();
  }

  async function renderCutSheet() {
    $('cutSheet').classList.remove('hidden');
    const grid = $('cutGrid'); grid.innerHTML = '';
    for (const s of state.scenes) {
      if (!s.image) continue;
      const i = state.scenes.indexOf(s);
      const el = document.createElement('div');
      el.className = 'cut';
      el.innerHTML = `<img><div class="cap">${i + 1}. ${esc(s.narration)}</div>` +
        (s.type === 'chapter' ? '' : `<textarea>${esc(s.image_prompt || '')}</textarea><button class="ghost">🔄 다시 그리기</button>`);
      api.dataUrl(s.image).then(u => { el.querySelector('img').src = u; }).catch(() => {});
      const btn = el.querySelector('button');
      if (btn) btn.onclick = () => busy(btn, async () => {
        s.image_prompt = el.querySelector('textarea').value;
        await makeImage(s, i, true);
        el.querySelector('img').src = await api.dataUrl(s.image);
        await save(); renderScenes();
      });
      grid.appendChild(el);
    }
  }

  // ---------- 첫 장 미리보기 ----------
  async function previewFirstChapter() {
    readStyle(); await saveStyleSettings();
    let scenes = state.scenes.filter(s => s.narration.trim());
    if (!scenes.length) { go('script'); throw new Error('대본이 비어 있어요.'); }
    if (scenes.some(s => s.chapter)) scenes = scenes.filter(s => s.chapter === 1);
    else scenes = scenes.slice(0, Math.min(4, scenes.length));
    if (!(await confirmCost(scenes))) return null;
    $('log').textContent = '';
    await prepareScenes(scenes, { from: 0, to: 85 });
    setProgress(88, '미리보기 합치는 중');
    const file = await api.renderVideo(state.dir, scenes.map(s => ({ image: s.image, audio: s.audio, duration: s.duration, subs: state.subOn ? s.subs : [] })),
      { bgm: state.bgm || null, bgmVolume: state.bgmVolume / 100, outName: 'preview_ch1.mp4', clipsName: 'clips_preview' });
    setProgress(100, '첫 장 미리보기 완성');
    $('previewBox').classList.remove('hidden');
    $('previewVideo').src = fileUrl(file);
    log('▶ 미리보기: ' + file);
    return file;
  }

  // 프로젝트를 다시 열었을 때
  function restore() {
    $('lfStyle').value = state.styleId || '';
    showInfo();
    if (!state.styleId || !state.chapters.length) { $('lfPanel').classList.add('hidden'); return; }
    $('lfPanel').classList.remove('hidden');
    setStep(4); renderMemo(); renderReview(); renderReport();
  }

  // 자가 테스트 (테스트 모드): 기획 → 스타일 대본 → 컷 시트 → 첫 장 미리보기 → 전체 영상
  async function selftest() {
    try {
      await api.setSettings({ mockMode: true });
      $('topic').value = '노르망디 상륙작전'; $('minutes').value = 3;
      await new Promise(r => setTimeout(r, 300));
      $('lfStyle').value = 'sepia_history'; $('lfStyle').onchange();
      await $('btnAnalyze').onclick();
      await $('toScript').onclick();
      await $('btnScript').onclick();
      if (state.chapters.length !== 4) throw new Error('장 수가 이상해요: ' + state.chapters.length);
      if (!state.scenes.some(s => s.type === 'chapter')) throw new Error('장 제목 카드가 없어요');
      go('make');
      await cutSheet();
      const prev = await previewFirstChapter();
      const video = await $('btnMake').onclick();
      $('cutSheet').scrollIntoView();
      const reading = await api.ttsReading('1944년 6월 6일, 약 15만 명이 33명을 구했다. 2.3%');
      api.selftestDone({ ok: !!video && !!prev, video, prev, chapters: state.chapters.length, scenes: state.scenes.length,
        warnings: state.lfWarnings, reading, desc: $('resultDesc').value.slice(-400) });
    } catch (e) { api.selftestDone({ ok: false, error: e.message, stack: e.stack }); }
  }

  $('btnCutSheet').onclick = () => busy($('btnCutSheet'), cutSheet);
  $('btnPreviewCh1').onclick = () => busy($('btnPreviewCh1'), previewFirstChapter);
  init().catch(e => toast('스타일 목록을 못 불러왔어요: ' + e.message, true));

  return { style, typeLabel, run, confirmCost, restore, previewFirstChapter, cutSheet, estimate, selftest };
})();

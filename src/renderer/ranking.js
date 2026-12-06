// 순위 쇼츠 화면
/* global api, $, toast, busy, go, fileUrl, esc, settings, SELFTEST, RankCompose */
const Ranking = (() => {
  const PERMITS = {
    free: '무료 라이선스 (Pexels·Pixabay)',
    cc: 'CC 라이선스 (출처 표기)',
    own: '직접 촬영',
    bought: '라이선스 구매',
    allowed: '원작자 허락 받음',
    unknown: '확인 안 됨'
  };
  const SOURCE_NAME = { pexels: 'Pexels', pixabay: 'Pixabay', youtube: '유튜브 CC', mock: '테스트', local: '내 파일', link: '링크' };

  let rk = fresh();
  let results = [], lastQuery = null, page = 1;

  function fresh() {
    return {
      kind: 'ranking', dir: null, style: 'list', topic: '', title: '', subtitle: '', hook: '', scoreLabel: '', count: 5, order: 'desc', clipLen: 5,
      fit: 'band', origVol: 80, sfx: true, bgm: '', bgmVol: 25, bgmCredit: '', suspense: false, list: true,
      ending: '', hashtags: [], slots: [], output: null,
      sfxVolume: 90, sfxTransition: 'swoosh', sfxRank: '', sfxTop: 'impact', sfxCaption: 'pop'
    };
  }
  const emptySlot = () => ({ name: '', reason: '', captions: '', score: 0, keyword: '', file: null, duration: 0, start: 0, end: 0, speed: 1, src: null, permit: 'unknown', note: '' });

  const sep = () => (rk.dir && rk.dir.includes('\\') ? '\\' : '/');
  const pjoin = (...p) => p.join(sep());
  const fmt = n => (Math.round((Number(n) || 0) * 10) / 10).toFixed(1);
  function rlog(m) { const l = $('rk_log'); l.textContent += m + '\n'; l.scrollTop = l.scrollHeight; }

  // ---------- 상태 ↔ 화면 ----------
  const FIELDS = { sfxTransition: 'rk_sfxTransition', sfxRank: 'rk_sfxRank', sfxTop: 'rk_sfxTop', sfxCaption: 'rk_sfxCaption', style: 'rk_style', subtitle: 'rk_subtitle', topic: 'rk_topic', title: 'rk_title', hook: 'rk_hook', scoreLabel: 'rk_scoreLabel', order: 'rk_order', bgmCredit: 'rk_bgmCredit', ending: 'rk_ending', bgm: 'rk_bgm', fit: 'rk_fit' };
  const NUMS = { sfxVolume: 'rk_sfxVolume', count: 'rk_count', clipLen: 'rk_clipLen', origVol: 'rk_origVol', bgmVol: 'rk_bgmVol' };
  const BOOLS = { sfx: 'rk_sfx', suspense: 'rk_suspense', list: 'rk_list' };

  function readForm() {
    for (const [k, id] of Object.entries(FIELDS)) { const el = $(id); if (el.tagName === 'SELECT' && !el.options.length) continue; rk[k] = el.value; }
    for (const [k, id] of Object.entries(NUMS)) rk[k] = Number($(id).value);
    for (const [k, id] of Object.entries(BOOLS)) rk[k] = $(id).value === '1';
    syncCount();
  }
  function writeForm() {
    for (const [k, id] of Object.entries(FIELDS)) $(id).value = rk[k] ?? '';
    for (const [k, id] of Object.entries(NUMS)) $(id).value = rk[k];
    for (const [k, id] of Object.entries(BOOLS)) $(id).value = rk[k] ? '1' : '0';
    $('rk_origVolVal').textContent = rk.origVol; $('rk_bgmVolVal').textContent = rk.bgmVol; $('rk_sfxVolumeVal').textContent = rk.sfxVolume;
  }
  function syncCount() {
    while (rk.slots.length < rk.count) rk.slots.push(emptySlot());
    if (rk.slots.length > rk.count) rk.slots.length = rk.count;
  }

  async function ensureDir() {
    if (!rk.dir) rk.dir = await api.rankCreate(rk.title || rk.topic || '순위 쇼츠');
    return rk.dir;
  }
  async function save() { if (rk.dir) await api.saveProject(rk.dir, rk); }

  // ---------- 순위 슬롯 ----------
  function renderTargets() {
    const t = $('rk_target'), keep = t.value;
    t.innerHTML = '<option value="auto">빈 순위 자동</option>' + rk.slots.map((_, i) => `<option value="${i}">${i + 1}위</option>`).join('');
    if ([...t.options].some(o => o.value === keep)) t.value = keep;
  }

  function renderSlots() {
    syncCount(); renderTargets();
    const box = $('rk_slots'); box.innerHTML = '';
    rk.slots.forEach((s, i) => {
      const el = document.createElement('div');
      el.className = 'rk-slot' + (i === 0 ? ' top' : '');
      const src = s.src ? `${SOURCE_NAME[s.src.source] || s.src.source} · ${esc(s.src.author || '')} ${s.src.pageUrl ? '· ' + esc(s.src.pageUrl) : ''}` : '';
      el.innerHTML = `
        <div class="rank">${i + 1}위<div class="mv"><button data-a="up" title="순위 올리기">▲</button><button data-a="down" title="순위 내리기">▼</button></div></div>
        <div class="pv">${s.file ? `<video src="${fileUrl(s.file)}" controls preload="metadata"></video>` : (s.loading ? '내려받는 중...' : '영상 없음<br>위에서 검색해 담거나 📁 내 파일')}</div>
        <div>
          <div class="fields">
            <input data-k="name" placeholder="${rk.style === 'list' ? '목록에 뜰 짧은 이름 (예: 초짜, 원펀치, wtf?)' : '항목 이름 (예: 볼리비아 융가스 도로)'}" value="${esc(s.name)}">
            <select data-k="score">${[0, 1, 2, 3, 4, 5].map(n => `<option value="${n}" ${+s.score === n ? 'selected' : ''}>${n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '점수 표시 안 함'}</option>`).join('')}</select>
            ${rk.style === 'list' ? '' : `<input data-k="reason" class="full" placeholder="선정 이유 한 줄 (예: 절벽 600m, 가드레일 없음)" value="${esc(s.reason)}">`}
            <textarea data-k="captions" class="full" rows="2" placeholder="반응 자막 (한 줄에 하나) 예: (풍선 맞추기 게임 중) / 2.5 (뭐야?) ← 앞에 초를 쓰면 그 시점에 떠요">${esc(s.captions || '')}</textarea>
            <div class="trim full">
              <span class="muted small">구간</span>
              <input data-k="start" type="number" step="0.1" min="0" value="${fmt(s.start)}"> ~
              <input data-k="end" type="number" step="0.1" min="0" value="${fmt(s.end)}"> 초
              <button data-a="setStart" title="미리보기 재생 위치를 시작으로">⏮ 현재=시작</button>
              <button data-a="setEnd" title="미리보기 재생 위치를 끝으로">현재=끝 ⏭</button>
              <select data-k="speed" class="auto">${[[1, '1배속'], [0.75, '0.75배 느리게'], [0.5, '0.5배 슬로모션']].map(([v, t]) => `<option value="${v}" ${+s.speed === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
              <span class="muted small">${s.duration ? `원본 ${fmt(s.duration)}초 · 사용 ${fmt((s.end - s.start) / (s.speed || 1))}초` : ''}</span>
            </div>
            <select data-k="permit">${Object.entries(PERMITS).map(([k, v]) => `<option value="${k}" ${s.permit === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
            <input data-k="note" placeholder="출처 메모 (예: 원작자 OOO, 메일로 허락 받음)" value="${esc(s.note)}">
          </div>
          <div class="src">${src}${s.file && s.permit === 'unknown' ? ' <span class="warn">⚠ 사용 권한을 확인하세요</span>' : ''}</div>
          <div class="tools">
            <button data-a="search">🔍 ${s.keyword ? esc(s.keyword) : '이 순위 검색'}</button>
            <button data-a="link">🔗 링크</button>
            <button data-a="pick">📁 내 파일</button>
            <button data-a="clear">비우기</button>
          </div>
        </div>`;
      el.querySelectorAll('[data-k]').forEach(inp => {
        inp.onchange = () => {
          const k = inp.dataset.k;
          s[k] = ['score', 'start', 'end', 'speed'].includes(k) ? Number(inp.value) : inp.value;
          if (k === 'start' || k === 'end' || k === 'speed' || k === 'permit') renderSlots();
          save();
        };
      });
      const cap = el.querySelector('[data-k=captions]');
      if (cap) cap.addEventListener('focus', () => { lastCap = { el: cap, i }; });
      const video = el.querySelector('video');
      el.querySelectorAll('[data-a]').forEach(b => { b.onclick = () => slotAction(b.dataset.a, i, video, b); });
      box.appendChild(el);
    });
  }

  async function slotAction(a, i, video, btn) {
    const s = rk.slots[i];
    if (a === 'up' && i > 0) [rk.slots[i - 1], rk.slots[i]] = [rk.slots[i], rk.slots[i - 1]];
    else if (a === 'down' && i < rk.slots.length - 1) [rk.slots[i + 1], rk.slots[i]] = [rk.slots[i], rk.slots[i + 1]];
    else if (a === 'setStart' && video) { s.start = video.currentTime; if (s.end <= s.start) s.end = Math.min(s.duration, s.start + rk.clipLen); }
    else if (a === 'setEnd' && video) { if (video.currentTime > s.start) s.end = video.currentTime; else return toast('끝은 시작보다 뒤여야 해요.', true); }
    else if (a === 'clear') rk.slots[i] = { ...emptySlot(), name: s.name, reason: s.reason, score: s.score, keyword: s.keyword };
    else if (a === 'search') {
      $('rk_query').value = s.keyword || s.name || rk.topic; $('rk_target').value = String(i);
      return $('rk_btnSearch').onclick();
    } else if (a === 'link') {
      $('rk_target').value = String(i); $('rk_link').focus(); $('rk_link').scrollIntoView({ block: 'center' });
      return toast(`${i + 1}위에 넣을 링크를 붙여넣고 "링크로 담기"를 누르세요.`);
    } else if (a === 'pick') {
      return busy(btn, async () => {
        const r = await api.rankPickVideo();
        if (!r) return;
        setClip(i, r, { source: 'local', title: r.file.split(/[\\/]/).pop() }, 'unknown');
      });
    }
    renderSlots(); save();
  }

  function setClip(i, info, src, permit) {
    const s = rk.slots[i];
    Object.assign(s, { file: info.file, duration: info.duration, start: 0, end: Math.min(info.duration, rk.clipLen), speed: 1, src, permit, loading: false });
    renderSlots(); save();
  }

  // ---------- 검색 ----------
  function renderResults() {
    const box = $('rk_results'); box.innerHTML = '';
    results.forEach((r, k) => {
      const el = document.createElement('div');
      el.className = 'rk-res';
      const bg = r.thumb ? `background-image:url('${r.thumb.replace(/'/g, '%27')}')` : `background:${(r.color || '#333').replace('0x', '#')}`;
      el.innerHTML = `<div class="th" style="${bg}">${r.duration ? `<span>${Math.round(r.duration)}초</span>` : ''}</div>
        <div class="meta" title="${esc(r.title)}">${esc(r.title)}</div>
        <div class="meta">${esc(SOURCE_NAME[r.source] || r.source)} · ${esc(r.author || '')}</div>
        <div class="acts"><button data-a="add" class="primary flat">담기</button><button data-a="open">원본 보기</button></div>`;
      el.querySelector('[data-a=add]').onclick = e => addResult(k, e.target);
      el.querySelector('[data-a=open]').onclick = () => r.pageUrl && /^https:/.test(r.pageUrl) ? api.openExternal(r.pageUrl) : toast('원본 주소가 없어요.');
      box.appendChild(el);
    });
    $('rk_more').classList.toggle('hidden', !results.length || results[0].source === 'mock');
  }

  async function doSearch(more = false) {
    const q = $('rk_query').value.trim(), source = $('rk_source').value;
    page = more ? page + 1 : 1;
    const r = await api.rankSearch(source, q, page);
    results = more ? results.concat(r) : r;
    lastQuery = { q, source };
    renderResults();
    if (!r.length) toast('검색 결과가 없어요. 다른 검색어(영어)로 해보세요.');
  }

  async function addResult(k, btn) {
    const r = results[k];
    const t = $('rk_target').value;
    let i = t === 'auto' ? rk.slots.findIndex(s => !s.file && !s.loading) : Number(t);
    if (i < 0) return toast('빈 순위가 없어요. "담을 순위"를 골라서 바꿔 넣으세요.', true);
    return busy(btn, async () => {
      await ensureDir();
      rk.slots[i].loading = true; renderSlots();
      try {
        const info = await api.rankDownload(r, rk.dir);
        const permit = r.source === 'youtube' ? 'cc' : r.source === 'mock' ? 'own' : 'free';
        setClip(i, info, { source: r.source, id: r.id, title: r.title, author: r.author, pageUrl: r.pageUrl, license: r.license }, permit);
        toast(`${i + 1}위에 담았어요.`);
      } finally { rk.slots[i].loading = false; renderSlots(); }
    });
  }


  // ---------- 링크로 가져오기 ----------
  async function importLinks() {
    const urls = $('rk_link').value.split(/\s+/).map(u => u.trim()).filter(u => /^https?:\/\//i.test(u));
    if (!urls.length) throw new Error('영상 링크(https://...)를 붙여넣어 주세요.');
    await ensureDir();
    const t = $('rk_target').value;
    let done = 0;
    const failed = [];
    for (let k = 0; k < urls.length; k++) {
      let i = (t !== 'auto' && k === 0) ? Number(t) : rk.slots.findIndex(s => !s.file && !s.loading);
      if (i < 0) { failed.push(`${urls[k]} (빈 순위 없음)`); continue; }
      rk.slots[i].loading = true; renderSlots();
      rlog(`🔗 ${i + 1}위 가져오는 중: ${urls[k]}`);
      try {
        const r = await api.rankImportLink(urls[k], rk.dir);
        setClip(i, r, r.src, 'unknown');
        const s = rk.slots[i];
        s.start = Math.min(r.start || 0, Math.max(0, r.duration - 0.5));
        s.end = Math.min(r.duration, s.start + rk.clipLen);
        done++;
      } catch (e) {
        failed.push(`${i + 1}위: ${e.message}`);
      } finally { rk.slots[i].loading = false; }
    }
    renderSlots(); save();
    if (done) $('rk_link').value = '';
    if (failed.length) { rlog('⚠ ' + failed.join('\n⚠ ')); toast(failed.join('\n'), true); }
    else toast(`${done}개 담았어요. 미리보기로 쓸 구간을 고르세요.`);
    $('rk_target').value = 'auto';
  }

  // ---------- AI 추천 ----------
  async function suggest() {
    readForm();
    const j = await api.rankSuggest({ topic: rk.topic, count: rk.count, scoreLabel: rk.scoreLabel, style: rk.style });
    if (j.title) rk.title = j.title;
    if (j.hook && rk.style !== 'list') rk.hook = j.hook;
    if (j.subtitle) rk.subtitle = j.subtitle;
    if (j.scoreLabel) rk.scoreLabel = j.scoreLabel;
    rk.hashtags = j.hashtags || [];
    (j.items || []).forEach((it, i) => {
      if (!rk.slots[i]) return;
      Object.assign(rk.slots[i], {
        name: (rk.style === 'list' ? it.nickname || it.name : it.name) || '', reason: it.reason || '', score: Number(it.score) || 0,
        keyword: it.keyword || '', captions: (it.captions || []).join('\n')
      });
    });
    writeForm(); renderSlots(); save();
    toast('추천을 채웠어요. 각 순위의 🔍 버튼으로 영상을 찾아 담으세요.');
  }

  // ---------- 만들기 ----------
  function setProgress(pct, text) { $('rk_bar').style.width = pct + '%'; if (text) $('rk_stage').textContent = text; }

  async function make() {
    readForm();
    const missing = rk.slots.map((s, i) => (!s.file ? `${i + 1}위` : null)).filter(Boolean);
    if (missing.length) throw new Error(`영상이 없는 순위가 있어요: ${missing.join(', ')}`);
    const unknown = rk.slots.map((s, i) => (s.permit === 'unknown' ? `${i + 1}위` : null)).filter(Boolean);
    if (unknown.length && !SELFTEST &&
      !confirm(`${unknown.join(', ')} 영상의 사용 권한이 "확인 안 됨"이에요.\n저작권 신고나 수익 정지의 원인이 될 수 있어요. 그래도 만들까요?`)) return null;

    await ensureDir();
    $('rk_result').classList.add('hidden'); $('rk_log').textContent = '';
    setProgress(2, '자막 이미지 만드는 중');

    const n = rk.slots.length;
    const playRanks = rk.order === 'asc' ? [...Array(n).keys()].map(i => i + 1) : [...Array(n).keys()].map(i => n - i);
    const listFor = (shown) => rk.list ? [...Array(n).keys()].map(i => i + 1)
      .sort((a, b) => (rk.order === 'asc' ? a - b : b - a))
      .map(r => ({ rank: r, name: rk.slots[r - 1].name, revealed: shown.includes(r) })) : null;

    const segs = [], stamp = Date.now() % 100000;
    if (rk.style === 'list') return makeList(n, playRanks, stamp);
    const png = name => pjoin(rk.dir, 'overlays', `${name}_${stamp}.png`);
    for (let k = 0; k < playRanks.length; k++) {
      const rank = playRanks[k], s = rk.slots[rank - 1];
      const shown = playRanks.slice(0, k + 1);
      const isTop = rank === 1;
      if (isTop && rk.suspense && rk.order === 'desc' && k > 0) {
        const f = png('suspense');
        await api.writeBase64(f, await RankCompose.card({ title: rk.title, big: '대망의 1위는...?', list: listFor(playRanks.slice(0, k)), current: 0 }));
        segs.push({ type: 'card', png: f, dur: 1.6, sfx: rk.sfx ? 'drumroll' : null });
      }
      const f = png(`rank${rank}`);
      await api.writeBase64(f, await RankCompose.item({ title: rk.title, rank, name: s.name, reason: s.reason, score: s.score, scoreLabel: rk.scoreLabel, list: listFor(shown), isTop }));
      const { captions, sfx } = await buildCaptions(s, rank, png);
      const seg = { type: 'item', file: s.file, start: s.start, end: s.end, speed: s.speed, overlay: f, isTop, captions, sfx };
      if (k === 0 && rk.hook.trim()) {
        const h = png('hook');
        await api.writeBase64(h, await RankCompose.hook(rk.hook.trim()));
        seg.hook = { png: h, dur: 2.0 };
      }
      segs.push(seg);
    }
    if (rk.ending.trim()) {
      const f = png('ending');
      await api.writeBase64(f, await RankCompose.card({ title: rk.title, big: rk.ending.trim(), list: listFor(playRanks), current: 1 }));
      segs.push({ type: 'card', png: f, dur: 1.8, sfx: rk.sfx ? 'pop' : null });
    }
    rlog(`✅ 자막 이미지 ${segs.length}개 완료`);
    return finishRender(segs);
  }

  async function finishRender(segs) {
    const r = await api.rankRender(rk.dir, {
      segments: segs, fit: rk.fit, origVolume: rk.origVol / 100,
      bgm: rk.bgm || null, bgmVolume: rk.bgmVol / 100, sfx: rk.sfx, sfxVolume: rk.sfxVolume / 100,
      autoSfx: { transition: rk.sfxTransition || null, rank: rk.sfxRank || null, top: rk.sfxTop || null }
    });
    if (r.missingSfx && r.missingSfx.length) {
      rlog(`⚠ 못 찾은 효과음: ${r.missingSfx.map(n => '[' + n + ']').join(', ')}`);
      toast(`못 찾은 효과음이 있어요: ${r.missingSfx.join(', ')} (이름을 확인하세요)`, true);
    }
    const desc = description();
    await api.writeText(pjoin(rk.dir, 'output', 'description.txt'), desc);
    rk.output = { video: r.video, duration: r.duration };
    await save();
    setProgress(100, '완성!');
    rlog(`🎉 완성 (${fmt(r.duration)}초): ${r.video}`);
    showResult();
    return r.video;
  }


  // 반응 자막: "2.5 (뭐야?)" → 2.5초에, 시간 없는 줄은 클립 길이를 나눠서 차례로
  function parseCaptions(text, len) {
    const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
    const items = lines.map(l => {
      const m = /^(\d+(?:\.\d+)?)\s*[:초]?\s+(.+)$/.exec(l) || /^(\d+(?:\.\d+)?)\s*[:초]?\s*(\[.+)$/.exec(l);
      const body = m ? m[2] : l;
      const sfx = [...body.matchAll(/\[([^\]]+)\]/g)].map(x => x[1].trim()).filter(Boolean);
      return { at: m ? Number(m[1]) : null, text: body.replace(/\[[^\]]*\]/g, '').trim(), sfx };
    });
    const untimed = items.filter(c => c.at === null);
    untimed.forEach((c, k) => { c.at = len * k / untimed.length; });
    items.sort((a, b) => a.at - b.at);
    // 다음 '글자 있는' 자막이 나올 때까지 보여줍니다 (소리만 있는 줄은 자막을 끊지 않음)
    return items.map((c, k) => {
      const next = items.slice(k + 1).find(n => n.text);
      return { text: c.text, sfx: c.sfx, start: c.at, end: next ? next.at : len };
    }).filter(c => c.start < len);
  }


  // 반응 자막 이미지 + 자막에 붙은 효과음 이벤트
  async function buildCaptions(s, rank, png) {
    const len = Math.max(0.5, ((s.end || s.duration) - s.start) / (s.speed || 1));
    const captions = [], sfx = [];
    const parsed = parseCaptions(s.captions, len);
    for (let c = 0; c < parsed.length; c++) {
      const p = parsed[c];
      if (p.text) {
        const cf = png(`cap${rank}_${c}`);
        await api.writeBase64(cf, await RankCompose.caption(p.text));
        captions.push({ png: cf, start: p.start, end: p.end });
      }
      if (p.sfx.length) p.sfx.forEach(n => sfx.push({ name: n, at: p.start }));
      else if (p.text && rk.sfxCaption) sfx.push({ name: rk.sfxCaption, at: p.start, vol: 0.8 });
    }
    return { captions, sfx };
  }

  // 랭킹모음 스타일: 상단 검은 띠 제목 + 왼쪽 순위 목록 + 반응 자막
  async function makeList(n, playRanks, stamp) {
    const png = name => pjoin(rk.dir, 'overlays', `${name}_${stamp}.png`);
    const band = rk.fit === 'band';
    const segs = [];
    for (let k = 0; k < playRanks.length; k++) {
      const rank = playRanks[k], s = rk.slots[rank - 1];
      const shown = playRanks.slice(0, k + 1);
      const list = rk.list ? [...Array(n).keys()].map(i => ({ rank: i + 1, name: rk.slots[i].name, revealed: shown.includes(i + 1) })) : null;
      const f = png(`rank${rank}`);
      await api.writeBase64(f, await RankCompose.listItem({ title: rk.title, subtitle: rk.subtitle, list, current: rank, band }));
      const len = Math.max(0.5, ((s.end || s.duration) - s.start) / (s.speed || 1));
      const { captions, sfx } = await buildCaptions(s, rank, png);
      const seg = { type: 'item', file: s.file, start: s.start, end: s.end, speed: s.speed, overlay: f, isTop: rank === 1, captions, sfx };
      if (k === 0 && rk.hook.trim()) {
        const h = png('hook');
        await api.writeBase64(h, await RankCompose.hook(rk.hook.trim()));
        seg.hook = { png: h, dur: 2.0 };
      }
      segs.push(seg);
    }
    rlog(`✅ 자막 이미지 완료`);
    return finishRender(segs);
  }

  function description() {
    const lines = [];
    if (rk.title) lines.push(rk.title, '');
    const ranks = [...rk.slots.keys()].map(i => i + 1);
    ranks.forEach(r => { const s = rk.slots[r - 1]; lines.push(`${r}위 ${s.name}${s.reason ? ' - ' + s.reason : ''}`); });
    if (rk.hashtags && rk.hashtags.length) lines.push('', rk.hashtags.map(t => '#' + String(t).replace(/[#\s]/g, '')).join(' '));
    lines.push('', '[출처]');
    rk.slots.forEach((s, i) => {
      const src = s.src || {};
      let line = `${i + 1}위 영상: `;
      if (src.source === 'pexels' || src.source === 'pixabay') line += `${src.author || ''} / ${SOURCE_NAME[src.source]} (${src.pageUrl})`;
      else if (src.source === 'youtube') line += `"${src.title}" - ${src.author} (${src.pageUrl}) / CC BY 라이선스`;
      else if (src.source === 'link') line += `"${src.title}" - ${src.author} (${src.pageUrl})`;
      else line += `${src.title || ''}${s.note ? ' - ' + s.note : ''}`;
      if (s.note && src.source !== 'local') line += ` / ${s.note}`;
      lines.push(line);
    });
    if (rk.bgm) lines.push(`배경음악: ${rk.bgmCredit || rk.bgm.split(/[\\/]/).pop()}`);
    lines.push(...sfxCredits());
    return lines.join('\n');
  }

  function showResult() {
    if (!rk.output) return;
    $('rk_result').classList.remove('hidden');
    $('rk_video').src = fileUrl(rk.output.video);
    const d = rk.output.duration || 0;
    $('rk_resultInfo').textContent = `길이 ${fmt(d)}초` + (d > 180 ? ' · ⚠ 쇼츠 최대 길이(3분)를 넘어요' : d > 60 ? ' · 60초가 넘어요 (쇼츠는 3분까지 가능)' : '');
    $('rk_desc').value = description();
  }


  // ---------- 효과음 라이브러리 ----------
  let sfxAll = [], sfxCat = '전체', lastCap = null, fsResults = [];
  const player = new Audio();
  const SFX_CATS = ['전체', '전환', '등장', '놀람', '웃김', '실패', '성공', '긴장', '내 효과음'];

  const shortLabel = l => String(l || '').replace(/\s*\(.*?\)\s*/g, '').trim();
  // 자막에 넣을 태그 이름: 겹치지 않으면 한글 이름, 겹치면 영문 id
  function tagName(x) {
    const sl = shortLabel(x.label);
    return sl && sfxAll.filter(y => shortLabel(y.label) === sl).length === 1 ? sl : x.id;
  }
  function findSfx(name) {
    const k = String(name || '').trim();
    return sfxAll.find(x => x.id === k.toLowerCase()) || sfxAll.find(x => shortLabel(x.label) === k) || sfxAll.find(x => x.label.includes(k)) || null;
  }

  function play(url) { player.pause(); player.src = url; player.currentTime = 0; player.play().catch(() => toast('소리를 재생할 수 없어요.', true)); }

  async function loadSfx() {
    sfxAll = await api.sfxList();
    renderSfxPickers(); renderSfxGrid();
  }

  function renderSfxPickers() {
    const groups = SFX_CATS.slice(1).map(c => [c, sfxAll.filter(x => x.category === c)]).filter(([, l]) => l.length);
    const opts = '<option value="">없음</option>' + groups.map(([c, l]) =>
      `<optgroup label="${esc(c)}">${l.map(x => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('')}</optgroup>`).join('');
    for (const [k, id] of [['sfxTransition', 'rk_sfxTransition'], ['sfxRank', 'rk_sfxRank'], ['sfxTop', 'rk_sfxTop'], ['sfxCaption', 'rk_sfxCaption']]) {
      $(id).innerHTML = opts; $(id).value = rk[k] || '';
      if ($(id).value !== (rk[k] || '')) { $(id).value = ''; }
    }
    // 선택 칸 옆 미리듣기: 값이 바뀌면 바로 들려줌
    document.querySelectorAll('#rk_sfxCard select.sfx-pick').forEach(sel => {
      sel.onchange = () => { readForm(); save(); const x = sfxAll.find(y => y.id === sel.value); if (x) play(fileUrl(x.file)); };
    });
  }

  function renderSfxGrid() {
    $('rk_sfxCats').innerHTML = SFX_CATS.map(c => {
      const n = c === '전체' ? sfxAll.length : sfxAll.filter(x => x.category === c).length;
      return `<button class="ghost sfx-cat ${c === sfxCat ? 'on' : ''}" data-c="${esc(c)}">${esc(c)} ${n}</button>`;
    }).join('');
    $('rk_sfxCats').querySelectorAll('button').forEach(b => { b.onclick = () => { sfxCat = b.dataset.c; renderSfxGrid(); }; });
    const list = sfxCat === '전체' ? sfxAll : sfxAll.filter(x => x.category === sfxCat);
    $('rk_sfxGrid').innerHTML = list.length ? '' : '<div class="muted small">아직 없어요. 아래에서 파일을 추가하거나 Freesound에서 담아 보세요.</div>';
    list.forEach(x => {
      const el = document.createElement('div');
      el.className = 'sfx-chip';
      el.innerHTML = `<button data-a="play" title="미리듣기">▶</button><button class="nm" data-a="tag" title="반응 자막에 [${esc(tagName(x))}] 넣기">${esc(x.label)}</button>` +
        (sfxCat === '전체' ? `<span class="cat">${esc(x.category)}</span>` : '') + (x.builtin ? '' : '<button data-a="del" title="내 효과음에서 지우기">✕</button>');
      el.querySelector('[data-a=play]').onclick = () => play(fileUrl(x.file));
      el.querySelector('[data-a=tag]').onclick = () => insertTag(tagName(x), x);
      const del = el.querySelector('[data-a=del]');
      if (del) del.onclick = () => busy(del, async () => { await api.sfxRemove(x.id); await loadSfx(); toast('지웠어요.'); });
      $('rk_sfxGrid').appendChild(el);
    });
  }

  function insertTag(name, x) {
    play(fileUrl(x.file));
    const tag = `[${name}]`;
    const ta = lastCap && document.body.contains(lastCap.el) ? lastCap.el : null;
    if (!ta) {
      navigator.clipboard && navigator.clipboard.writeText(tag).catch(() => {});
      return toast(`${tag} 복사했어요. 반응 자막 칸을 먼저 누르면 바로 들어가요.`);
    }
    const v = ta.value, pos = ta.selectionStart ?? v.length;
    const lineEnd = v.indexOf('\n', pos) === -1 ? v.length : v.indexOf('\n', pos);
    const before = v.slice(0, lineEnd), after = v.slice(lineEnd);
    ta.value = before + (before && !/\s$/.test(before) ? ' ' : '') + tag + after;
    const caret = (before + ' ' + tag).length;
    ta.focus(); ta.setSelectionRange(caret, caret);
    rk.slots[lastCap.i].captions = ta.value; save();
    toast(`${lastCap.i + 1}위 자막에 ${tag} 넣었어요.`);
  }

  async function fsSearch() {
    fsResults = await api.sfxSearchFreesound($('rk_fsQuery').value.trim(), { cc0Only: $('rk_fsCc0').checked });
    const box = $('rk_fsResults'); box.innerHTML = '';
    if (!fsResults.length) box.innerHTML = '<div class="muted small">결과가 없어요. 다른 영어 단어로 검색해 보세요.</div>';
    const catOpts = SFX_CATS.slice(1).map(c => `<option ${c === (sfxCat === '전체' ? '내 효과음' : sfxCat) ? 'selected' : ''}>${esc(c)}</option>`).join('');
    fsResults.forEach(r => {
      const el = document.createElement('div');
      el.className = 'fs-row';
      const cc0 = /zero|Creative Commons 0/i.test(r.license || '');
      el.innerHTML = `<button data-a="play">▶</button><span class="nm" title="${esc(r.name)}">${esc(r.name)}</span>
        <span class="muted small">${(r.duration || 0).toFixed(1)}초 · ${esc(r.author || '')} · ${cc0 ? 'CC0' : '출처 표기 필요'}</span>
        <select>${catOpts}</select><button data-a="add" class="primary flat">담기</button>`;
      el.querySelector('[data-a=play]').onclick = () => play(r.preview);
      const add = el.querySelector('[data-a=add]');
      add.onclick = () => busy(add, async () => {
        const id = await api.sfxAddFreesound(r, el.querySelector('select').value);
        await loadSfx(); add.textContent = '담음 ✓'; add.disabled = true;
        toast(`라이브러리에 담았어요: [${tagName(findSfx(id) || { id, label: id })}]`);
      });
      box.appendChild(el);
    });
  }

  function bindSfx() {
    $('rk_sfxVolume').oninput = () => { $('rk_sfxVolumeVal').textContent = $('rk_sfxVolume').value; };
    $('rk_btnSfxAdd').onclick = () => busy($('rk_btnSfxAdd'), async () => {
      const ids = await api.sfxPickAndAdd(sfxCat === '전체' ? '내 효과음' : sfxCat);
      if (ids.length) { await loadSfx(); toast(`${ids.length}개 추가했어요.`); }
    });
    $('rk_btnFsSearch').onclick = () => busy($('rk_btnFsSearch'), fsSearch);
    $('rk_fsQuery').onkeydown = e => { if (e.key === 'Enter') $('rk_btnFsSearch').onclick(); };
    const card = $('rk_sfxCard');
    card.addEventListener('dragover', e => { e.preventDefault(); card.classList.add('drop'); });
    card.addEventListener('dragleave', () => card.classList.remove('drop'));
    card.addEventListener('drop', async e => {
      e.preventDefault(); card.classList.remove('drop');
      const paths = [...e.dataTransfer.files].map(f => api.filePath(f)).filter(Boolean);
      if (!paths.length) return;
      try {
        const ids = await api.sfxAddFiles(paths, sfxCat === '전체' ? '내 효과음' : sfxCat);
        await loadSfx(); toast(ids.length ? `${ids.length}개 추가했어요.` : '소리 파일(mp3, wav 등)만 추가할 수 있어요.', !ids.length);
      } catch (err) { toast(err.message, true); }
    });
  }

  // 설명란에 넣을 효과음 출처 (출처 표기가 필요한 소리만)
  function sfxCredits() {
    const used = new Set([rk.sfxTransition, rk.sfxRank, rk.sfxTop, rk.sfxCaption].filter(Boolean));
    rk.slots.forEach(s => [...String(s.captions || '').matchAll(/\[([^\]]+)\]/g)].forEach(m => used.add(m[1].trim())));
    return [...used].map(findSfx).filter(x => x && x.credit).map(x => `효과음: ${x.credit}`);
  }

  // ---------- 이벤트 ----------
  function bind() {
    for (const id of [...Object.values(FIELDS), ...Object.values(NUMS), ...Object.values(BOOLS)]) {
      $(id).addEventListener('change', () => { readForm(); if (id === 'rk_count' || id === 'rk_style') renderSlots(); if (id === 'rk_style') syncStyleUi(); save(); });
    }
    $('rk_origVol').oninput = () => { $('rk_origVolVal').textContent = $('rk_origVol').value; };
    $('rk_bgmVol').oninput = () => { $('rk_bgmVolVal').textContent = $('rk_bgmVol').value; };
    $('rk_btnSuggest').onclick = () => busy($('rk_btnSuggest'), suggest);
    $('rk_btnSearch').onclick = () => busy($('rk_btnSearch'), () => doSearch(false));
    $('rk_btnLink').onclick = () => busy($('rk_btnLink'), importLinks);
    $('rk_link').onkeydown = e => { if (e.key === 'Enter') $('rk_btnLink').onclick(); };
    $('rk_btnMore').onclick = () => busy($('rk_btnMore'), () => doSearch(true));
    $('rk_query').onkeydown = e => { if (e.key === 'Enter') $('rk_btnSearch').onclick(); };
    $('rk_btnBgm').onclick = async () => { const f = await api.pickAudio(); if (f) { rk.bgm = f; $('rk_bgm').value = f; save(); } };
    $('rk_btnBgmClear').onclick = () => { rk.bgm = ''; $('rk_bgm').value = ''; save(); };
    $('rk_btnSfxDir').onclick = () => busy($('rk_btnSfxDir'), () => api.rankOpenSfxDir());
    document.querySelectorAll('#ranking button.link').forEach(b => { b.onclick = () => api.openExternal(b.dataset.url); });
    $('rk_btnMake').onclick = () => busy($('rk_btnMake'), make);
    $('rk_btnFolder').onclick = () => api.open(pjoin(rk.dir, 'output'));
    $('rk_btnOpenVideo').onclick = () => rk.output && api.open(rk.output.video);
    api.onRankProgress(p => {
      if (p.stage === 'segment') setProgress(5 + p.current / p.total * 80, `클립 만드는 중 ${p.current}/${p.total}`);
      else if (p.stage === 'concat') setProgress(87, '이어 붙이는 중');
      else if (p.stage === 'mix') setProgress(92, '배경음악·효과음 넣는 중');
    });
  }

  // 스타일에 따라 필요 없는 칸 숨기기
  function syncStyleUi() {
    const list = rk.style === 'list';
    document.querySelectorAll('#ranking .only-card').forEach(e => e.classList.toggle('hidden', list));
    document.querySelectorAll('#ranking .only-list').forEach(e => e.classList.toggle('hidden', !list));
  }

  function load(dir, data) {
    rk = { ...fresh(), ...data, dir };
    rk.slots.forEach(s => { s.loading = false; });
    writeForm(); renderSlots(); showResult(); syncStyleUi(); renderSfxPickers();
  }

  // 자가 테스트: 테스트 모드로 AI 추천 → 검색 → 담기 → 만들기
  async function selftest() {
    try {
      await api.setSettings({ mockMode: true });
      go('ranking');
      $('rk_topic').value = '세계에서 가장 위험한 도로';
      await $('rk_btnSuggest').onclick();
      rk.title = '레전드 게임 초고수\n랭킹모음 TOP5'; rk.subtitle = '(1번 제목 추천좀)';
      writeForm();
      $('rk_query').value = 'dangerous road';
      await $('rk_btnSearch').onclick();
      const btns = () => [...document.querySelectorAll('#rk_results [data-a=add]')];
      for (let k = 0; k < rk.count - 2; k++) await btns()[k].onclick({ target: btns()[k] });
      $('rk_link').value = 'https://www.youtube.com/shorts/abc123?t=2 https://www.tiktok.com/@x/video/1';
      await $('rk_btnLink').onclick();
      if (!rk.slots[3].file || !rk.slots[4].file || rk.slots[3].src.source !== 'link') throw new Error('링크 가져오기 실패');
      if (rk.slots[3].start !== 2) throw new Error('링크 시작 시간(t=2) 반영 안 됨: ' + rk.slots[3].start);
      rk.slots[1].speed = 0.5; rk.slots[1].end = 3;
      rk.slots[0].captions = '(풍선 맞추기 게임 중)\n3 (!!!) [붐]\n4.5 [박수]';
      rk.slots[2].captions = '(뭐야?) [띠용]\n2 (실패...) [슬픈 트롬본]';
      rk.slots[4].captions = '1 [없는소리]';
      await loadSfx();
      const video = await $('rk_btnMake').onclick();
      (document.getElementById(new URLSearchParams(location.search).get('shot')) || $('rk_slots')).scrollIntoView();
      api.selftestDone({ ok: !!video, video, dir: rk.dir, duration: rk.output && rk.output.duration, desc: description() });
    } catch (e) {
      api.selftestDone({ ok: false, error: e.message, stack: e.stack });
    }
  }

  // 시작
  syncCount(); writeForm(); bind(); bindSfx(); renderSlots(); syncStyleUi();
  loadSfx().catch(e => toast('효과음 목록을 못 불러왔어요: ' + e.message, true));
  return { load, selftest };
})();

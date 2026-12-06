// 순위 쇼츠 오버레이(투명 PNG, 1080x1920)를 캔버스로 그립니다.

const RankCompose = (() => {
  const W = 1080, H = 1920;
  const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans CJK KR", "Noto Sans KR", sans-serif';
  const YELLOW = '#ffd400', RED = '#ff3b3b', GRAY = '#9aa0ad';

  function canvas() { const c = new OffscreenCanvas(W, H); return [c, c.getContext('2d')]; }

  // 글자 폭이 maxW를 넘으면 글자 크기를 줄입니다.
  function fit(g, text, size, maxW, weight = 900) {
    g.font = `${weight} ${size}px ${FONT}`;
    const w = g.measureText(text).width;
    if (w > maxW) { size = Math.floor(size * maxW / w); g.font = `${weight} ${size}px ${FONT}`; }
    return size;
  }

  // 검은 외곽선 + 채움 글자
  function outlined(g, text, x, y, fill, size, stroke = 0.16) {
    g.lineJoin = 'round'; g.miterLimit = 2;
    g.lineWidth = Math.max(4, size * stroke); g.strokeStyle = '#000';
    g.strokeText(text, x, y);
    g.fillStyle = fill; g.fillText(text, x, y);
  }

  // 띄어쓰기 기준 줄바꿈 (최대 줄 수 제한)
  function wrap(g, text, maxW, maxLines) {
    const out = [];
    for (const para of String(text || '').split('\n')) {
      let cur = '';
      for (const w of para.split(' ')) {
        const t = cur ? cur + ' ' + w : w;
        if (g.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t;
      }
      if (cur) out.push(cur);
    }
    return out.slice(0, maxLines);
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  // 상단 고정 제목
  function drawTitle(g, title) {
    const grad = g.createLinearGradient(0, 0, 0, 400);
    grad.addColorStop(0, 'rgba(0,0,0,0.9)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, W, 400);
    if (!title) return;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 92px ${FONT}`;
    const lines = wrap(g, title, 980, 2);
    const size = Math.min(...lines.map(l => fit(g, l, 92, 980)));
    g.font = `900 ${size}px ${FONT}`;
    const lh = size * 1.15, y0 = 190 - (lines.length - 1) * lh / 2;
    lines.forEach((l, i) => outlined(g, l, W / 2, y0 + i * lh, i === lines.length - 1 && lines.length > 1 ? YELLOW : '#fff', size));
  }

  // 화면 아래 순위 목록 (공개된 순위만 이름 표시)
  function drawList(g, list, current, top = 1560, bottom = 1880) {
    if (!list || !list.length) return;
    const rowH = Math.min(60, (bottom - top) / list.length);
    const size = Math.floor(rowH * 0.72);
    g.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(g, 50, top - 14, W - 100, rowH * list.length + 28, 22); g.fill();
    g.textAlign = 'left'; g.textBaseline = 'middle';
    list.forEach((r, i) => {
      const y = top + rowH * i + rowH / 2;
      const isCur = r.rank === current;
      const color = isCur ? YELLOW : r.revealed ? '#fff' : GRAY;
      g.font = `900 ${size}px ${FONT}`;
      outlined(g, `${r.rank}위`, 90, y, isCur && r.rank === 1 ? RED : color, size, 0.12);
      const name = r.revealed ? r.name || '' : '???';
      fit(g, name, size, W - 330, 800);
      outlined(g, name, 230, y, color, size, 0.12);
    });
  }

  function stars(score) {
    const n = Math.max(0, Math.min(5, Math.round(Number(score) || 0)));
    return '★'.repeat(n) + '☆'.repeat(5 - n);
  }

  // 순위 클립 위에 올라가는 오버레이
  function item({ title, rank, name, reason, score, scoreLabel, list, isTop }) {
    const [c, g] = canvas();
    drawTitle(g, title);

    // 순위 숫자 + 항목 이름 (영상 위쪽)
    g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    const rankText = `${rank}위`;
    g.font = `900 150px ${FONT}`;
    const rw = g.measureText(rankText).width;
    if (isTop) { g.shadowColor = 'rgba(255,212,0,0.9)'; g.shadowBlur = 40; }
    outlined(g, rankText, 60, 620, isTop ? RED : YELLOW, 150, 0.13);
    g.shadowBlur = 0;
    if (name) {
      const size = fit(g, name, 84, W - rw - 120);
      outlined(g, name, 60 + rw + 30, 612, '#fff', size);
    }

    // 선정 이유 (영상 아래쪽)
    if (reason) {
      g.font = `800 54px ${FONT}`;
      const lines = wrap(g, reason, 940, 2);
      const lh = 70, boxH = lines.length * lh + 36;
      const bw = Math.max(...lines.map(l => g.measureText(l).width)) + 80;
      g.fillStyle = 'rgba(0,0,0,0.6)';
      roundRect(g, (W - bw) / 2, 1300, bw, boxH, 24); g.fill();
      g.textAlign = 'center'; g.textBaseline = 'middle';
      lines.forEach((l, i) => outlined(g, l, W / 2, 1300 + 18 + lh * i + lh / 2, '#fff', 54, 0.1));
    }

    // 점수
    if (Number(score) > 0) {
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `900 56px ${FONT}`;
      const label = scoreLabel ? `${scoreLabel} ` : '';
      const lw = g.measureText(label).width, sw = g.measureText(stars(score)).width;
      const x0 = W / 2 - (lw + sw) / 2;
      g.textAlign = 'left';
      outlined(g, label, x0, 1490, '#fff', 56, 0.12);
      outlined(g, stars(score), x0 + lw, 1490, YELLOW, 56, 0.12);
    }

    drawList(g, list, rank);
    return toB64(c);
  }

  // 첫 2초 후킹 문구 (영상 가운데)
  function hook(text) {
    const [c, g] = canvas();
    if (!text) return toB64(c);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 104px ${FONT}`;
    const lines = wrap(g, text, 960, 3);
    const size = Math.min(...lines.map(l => fit(g, l, 104, 960)));
    const lh = size * 1.2, h = lines.length * lh + 80, y = 960 - h / 2;
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, y, W, h);
    g.font = `900 ${size}px ${FONT}`;
    lines.forEach((l, i) => outlined(g, l, W / 2, y + 40 + lh * i + lh / 2, i === lines.length - 1 ? YELLOW : '#fff', size));
    return toB64(c);
  }

  // 글자 카드 (1위 직전 연출, 엔딩)
  function card({ title, big, small, list, current }) {
    const [c, g] = canvas();
    drawTitle(g, title);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (big) {
      g.font = `900 130px ${FONT}`;
      const lines = wrap(g, big, 960, 3);
      const size = Math.min(...lines.map(l => fit(g, l, 130, 960)));
      g.font = `900 ${size}px ${FONT}`;
      const lh = size * 1.2, y0 = 900 - (lines.length - 1) * lh / 2;
      lines.forEach((l, i) => outlined(g, l, W / 2, y0 + i * lh, i === 0 ? '#fff' : YELLOW, size));
    }
    if (small) {
      g.font = `800 56px ${FONT}`;
      wrap(g, small, 940, 2).forEach((l, i) => outlined(g, l, W / 2, 1180 + i * 72, '#d6d9e0', 56, 0.1));
    }
    drawList(g, list, current);
    return toB64(c);
  }


  // ================= 랭킹모음 스타일 (레퍼런스형) =================
  const BAND = 360;                       // 상단 검은 띠 높이
  const NUM_COLORS = { 1: '#ff3b3b', 2: '#ffb020', 3: '#4dabf7' };

  // 한 줄 안에서 "TOP5", "TOP.6" 같은 부분만 빨간색으로 그립니다.
  function drawAccentLine(g, line, cx, y, base, size) {
    const parts = line.split(/(TOP\s*\.?\s*\d+)/i).filter(Boolean);
    const widths = parts.map(p => g.measureText(p).width);
    let x = cx - widths.reduce((a, b) => a + b, 0) / 2;
    g.textAlign = 'left';
    parts.forEach((p, i) => { outlined(g, p, x, y, /^TOP/i.test(p) ? RED : base, size, 0.14); x += widths[i]; });
    g.textAlign = 'center';
  }

  function drawBandTitle(g, title, subtitle, band) {
    if (band) { g.fillStyle = '#000'; g.fillRect(0, 0, W, BAND); }
    else {
      const grad = g.createLinearGradient(0, 0, 0, BAND + 80);
      grad.addColorStop(0, 'rgba(0,0,0,0.75)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad; g.fillRect(0, 0, W, BAND + 80);
    }
    if (!title) return;
    g.textBaseline = 'middle'; g.textAlign = 'center';
    g.font = `900 100px ${FONT}`;
    const lines = wrap(g, title, 1000, 2);
    const size = Math.min(...lines.map(l => fit(g, l, 100, 1000)));
    g.font = `900 ${size}px ${FONT}`;
    const lh = size * 1.15;
    const mid = subtitle ? 160 : 185;
    const y0 = mid - (lines.length - 1) * lh / 2;
    lines.forEach((l, i) => drawAccentLine(g, l, W / 2, y0 + i * lh, lines.length > 1 && i === 0 ? YELLOW : '#fff', size));
    if (subtitle) {
      g.font = `800 40px ${FONT}`;
      outlined(g, subtitle, W / 2, y0 + (lines.length - 1) * lh + size * 0.5 + 40, '#fff', 40, 0.1);
    }
  }

  // 왼쪽 세로 순위 목록: 1위가 맨 위, 공개된 순위만 이름 표시
  function drawSideList(g, list, current, band) {
    if (!list || !list.length) return;
    const top = band ? BAND + 110 : BAND + 140;
    const rowH = Math.min(112, 980 / list.length);
    const size = Math.floor(rowH * 0.58);
    g.textBaseline = 'middle'; g.textAlign = 'left';
    [...list].sort((a, b) => a.rank - b.rank).forEach((r, i) => {
      const y = top + rowH * i + rowH / 2;
      g.font = `900 ${size}px ${FONT}`;
      const num = `${r.rank}.`;
      outlined(g, num, 40, y, NUM_COLORS[r.rank] || '#fff', size, 0.16);
      if (r.revealed && r.name) {
        const x = 40 + g.measureText(num).width + 14;
        fit(g, r.name, size, W - x - 60, 900);
        outlined(g, r.name, x, y, r.rank === current ? YELLOW : '#fff', size, 0.16);
      }
    });
  }

  function listItem({ title, subtitle, list, current, band }) {
    const [c, g] = canvas();
    drawBandTitle(g, title, subtitle, band);
    drawSideList(g, list, current, band);
    return toB64(c);
  }

  // 반응 자막 한 줄 (예: "(뭐야?)", "겁먹음 ㅋㅋ")
  function caption(text, y = 1480) {
    const [c, g] = canvas();
    g.font = `900 64px ${FONT}`;
    const lines = wrap(g, text, 900, 2);
    const lh = 82, h = lines.length * lh + 26;
    const w = Math.max(...lines.map(l => g.measureText(l).width)) + 50;
    g.fillStyle = 'rgba(0,0,0,0.85)';
    roundRect(g, (W - w) / 2, y - h / 2, w, h, 10); g.fill();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((l, i) => outlined(g, l, W / 2, y - h / 2 + 13 + lh * i + lh / 2, '#fff', 64, 0.08));
    return toB64(c);
  }

  async function toB64(cv) {
    const blob = await cv.convertToBlob({ type: 'image/png' });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  return { item, hook, card, listItem, caption };
})();

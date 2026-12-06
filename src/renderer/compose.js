// 캔버스로 자막 PNG와 썸네일을 그립니다. (Windows의 맑은 고딕 등 시스템 한글 폰트 사용)
const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans CJK KR", "Noto Sans KR", sans-serif';

const Compose = {
  // 낭독 문장을 자막 조각으로 나눕니다.
  splitSubs(text, maxChars = 26) {
    const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.?!…。])\s+/);
    const chunks = [];
    for (const s of sentences) {
      if (s.length <= maxChars) { chunks.push(s); continue; }
      // 쉼표 우선, 그다음 공백 기준으로 자릅니다.
      const parts = s.split(/(?<=,)\s+/);
      for (const p of parts) {
        if (p.length <= maxChars) { chunks.push(p); continue; }
        let cur = '';
        for (const w of p.split(' ')) {
          if ((cur + ' ' + w).trim().length > maxChars && cur) { chunks.push(cur.trim()); cur = w; }
          else cur = (cur + ' ' + w).trim();
        }
        if (cur) chunks.push(cur);
      }
    }
    return chunks.filter(Boolean);
  },

  // 음성 길이를 글자 수 비율로 나눠 자막 시간을 정합니다.
  timeSubs(chunks, duration, tailPad = 0.35) {
    const speech = Math.max(0.5, duration - tailPad);
    const total = chunks.reduce((a, c) => a + c.replace(/\s/g, '').length + 2, 0);
    let t = 0;
    return chunks.map(c => {
      const d = speech * (c.replace(/\s/g, '').length + 2) / total;
      const item = { text: c, start: t, end: t + d };
      t += d;
      return item;
    });
  },

  // cap: 스타일의 자막 모양 { box: '#ffffff', text: '#111111' } (없으면 기본 반투명 검정 상자)
  subtitlePng(text, size = 58, W = 1920, H = 1080, cap = null) {
    const c = new OffscreenCanvas(W, H);
    const g = c.getContext('2d');
    g.font = `800 ${size}px ${FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(text).width;
    const y = H - size * 1.6;
    const padX = size * 0.6, padY = size * 0.35;
    g.fillStyle = cap ? cap.box : 'rgba(0,0,0,0.55)';
    roundRect(g, W / 2 - tw / 2 - padX, y - size / 2 - padY, tw + padX * 2, size + padY * 2, cap ? size * 0.12 : size * 0.3);
    g.fill();
    if (cap) {
      g.fillStyle = cap.text;
      g.fillText(text, W / 2, y);
    } else {
      g.lineJoin = 'round'; g.lineWidth = size * 0.12; g.strokeStyle = '#000';
      g.strokeText(text, W / 2, y);
      g.fillStyle = '#fff';
      g.fillText(text, W / 2, y);
    }
    return toBase64(c);
  },

  // 장 제목 카드 (스타일 색으로): "3장" + 제목
  chapterCard(no, title, palette = {}, W = 1920, H = 1080) {
    const bg = palette.bg || '#f2ece0', ink = palette.ink || '#1c1c1c', accent = palette.accent || '#c0392b';
    const c = new OffscreenCanvas(W, H);
    const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // 종이 질감: 아주 옅은 점
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `rgba(0,0,0,${Math.random() * 0.035})`;
      g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    }
    g.strokeStyle = ink; g.globalAlpha = 0.25; g.lineWidth = 3;
    g.strokeRect(70, 70, W - 140, H - 140);
    g.globalAlpha = 1;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = accent; g.font = `900 120px ${FONT}`;
    g.fillText(`${no}장`, W / 2, H / 2 - 110);
    g.fillStyle = accent; g.fillRect(W / 2 - 60, H / 2 - 30, 120, 6);
    let size = 110;
    g.font = `900 ${size}px ${FONT}`;
    const w = g.measureText(title).width;
    if (w > W * 0.8) { size = Math.floor(size * W * 0.8 / w); g.font = `900 ${size}px ${FONT}`; }
    g.fillStyle = ink;
    g.fillText(title, W / 2, H / 2 + 90);
    return toBase64(c);
  },

  async thumbnail(bgDataUrl, text, W = 1280, H = 720) {
    const c = new OffscreenCanvas(W, H);
    const g = c.getContext('2d');
    const img = await loadImage(bgDataUrl);
    // 화면을 꽉 채우도록 자르기
    const s = Math.max(W / img.width, H / img.height);
    g.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
    const grad = g.createLinearGradient(0, 0, W * 0.75, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0.85)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, W, H);

    const lines = text.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 3);
    let size = 120;
    g.font = `900 ${size}px ${FONT}`;
    const widest = Math.max(...lines.map(l => g.measureText(l).width));
    if (widest > W * 0.88) size = Math.floor(size * (W * 0.88) / widest);
    g.font = `900 ${size}px ${FONT}`;
    g.textBaseline = 'middle'; g.lineJoin = 'round';
    const lh = size * 1.18;
    const y0 = H / 2 - (lines.length - 1) * lh / 2;
    lines.forEach((l, i) => {
      const y = y0 + i * lh;
      g.lineWidth = size * 0.16; g.strokeStyle = '#000'; g.strokeText(l, 60, y);
      g.fillStyle = i === 0 ? '#ffd400' : '#ffffff';
      g.fillText(l, 60, y);
    });
    return toBase64(c);
  }
};

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}

async function toBase64(canvas) {
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

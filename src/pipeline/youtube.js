// yt-dlp로 영상 정보와 자막을 가져옵니다. (영상 자체는 내려받지 않습니다)
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { run, ensureDir, fetchRetry } = require('./util');

const isWin = process.platform === 'win32';
// 맥은 파이썬 없이 바로 실행되는 yt-dlp_macos를 받습니다.
const REMOTE = isWin ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp';
const BIN_NAME = isWin ? 'yt-dlp.exe' : 'yt-dlp';
const BIN_URL = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${REMOTE}`;

function binPath() {
  return path.join(app.getPath('userData'), 'bin', BIN_NAME);
}

// 첫 사용 시 yt-dlp를 자동으로 내려받습니다. 7일 지나면 새로 받습니다(유튜브 변경 대응).
async function ensureYtDlp(log) {
  const p = binPath();
  const fresh = fs.existsSync(p) && (Date.now() - fs.statSync(p).mtimeMs) < 7 * 864e5;
  if (fresh) return p;
  log && log('yt-dlp 내려받는 중...');
  ensureDir(path.dirname(p));
  const res = await fetch(BIN_URL);
  if (!res.ok) {
    if (fs.existsSync(p)) return p; // 업데이트 실패 시 기존 것 사용
    throw new Error('yt-dlp 다운로드 실패: ' + res.status);
  }
  fs.writeFileSync(p, Buffer.from(await res.arrayBuffer()));
  if (!isWin) fs.chmodSync(p, 0o755);
  return p;
}

// WebVTT → 평문. 자동 자막의 중복 줄을 제거합니다.
function vttToText(vtt) {
  const lines = vtt.split(/\r?\n/);
  const out = [];
  for (let l of lines) {
    if (!l.trim() || l.startsWith('WEBVTT') || l.includes('-->') || /^(Kind|Language|NOTE)/.test(l) || /^\d+$/.test(l.trim())) continue;
    l = l.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
    if (l && out[out.length - 1] !== l) out.push(l);
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

// 자막 트랙 하나만 고릅니다: 한국어 수동 > 한국어 자동(원본) > 영어 수동 > 영어 자동
function pickTrack(info) {
  const subs = info.subtitles || {}, auto = info.automatic_captions || {};
  const order = [
    [subs, /^ko(-|$)/], [auto, /^ko-orig$/], [auto, /^ko$/],
    [subs, /^en(-|$)/], [auto, /^en-orig$/], [auto, /^en$/]
  ];
  for (const [src, re] of order) {
    const key = Object.keys(src).find(k => re.test(k));
    if (!key) continue;
    const vtt = (src[key] || []).find(t => t.ext === 'vtt');
    if (vtt && vtt.url) return { lang: key, url: vtt.url };
  }
  return null;
}

async function fetchVideo(url, workDir, log) {
  const bin = await ensureYtDlp(log);
  ensureDir(workDir);
  log && log('영상 정보를 가져오는 중...');
  // 1) 영상 정보만 받기 (자막은 여기서 받지 않음 → 요청 수 최소화)
  await run(bin, ['--skip-download', '--write-info-json', '--no-playlist', '--no-warnings',
    '-o', path.join(workDir, 'src.%(ext)s'), url]);
  const info = JSON.parse(fs.readFileSync(path.join(workDir, 'src.info.json'), 'utf8'));

  // 2) 자막 트랙 하나만 직접 받기. 실패해도 멈추지 않음
  let transcript = '', subtitleLang = null, warning = null;
  const track = pickTrack(info);
  if (!track) warning = '이 영상에는 자막이 없어요. 제목과 설명만으로 분석합니다.';
  else {
    log && log(`자막(${track.lang}) 받는 중...`);
    try {
      const res = await fetchRetry(track.url, {}, { label: '유튜브 자막', tries: 3 });
      const vtt = await res.text();
      fs.writeFileSync(path.join(workDir, `src.${track.lang}.vtt`), vtt);
      transcript = vttToText(vtt);
      subtitleLang = track.lang;
    } catch (e) {
      warning = '유튜브가 자막 요청을 잠시 막았어요(요청이 많음). 제목과 설명만으로 분석합니다. 몇 분 뒤 다시 하면 자막까지 쓸 수 있어요.';
    }
  }
  return {
    meta: {
      title: info.title, channel: info.channel || info.uploader, views: info.view_count,
      likes: info.like_count, duration: info.duration, uploadDate: info.upload_date,
      description: (info.description || '').slice(0, 1500), tags: (info.tags || []).slice(0, 20),
      thumbnail: info.thumbnail
    },
    transcript, subtitleLang, warning
  };
}

module.exports = { fetchVideo, vttToText, ensureYtDlp };

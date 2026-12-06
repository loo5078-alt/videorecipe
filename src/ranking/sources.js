// 순위 쇼츠용 영상 검색·다운로드
// - Pexels / Pixabay: 무료·상업적 사용 가능한 스톡 영상 (API 키 필요, 무료 발급)
// - 유튜브 CC: YouTube Data API로 '크리에이티브 커먼즈' 라이선스 영상만 검색 (출처 표기 필수)
const fs = require('fs');
const path = require('path');
const { fetchRetry, ffmpeg, ffmpegPath, run, ensureDir } = require('../pipeline/util');
const youtube = require('../pipeline/youtube');

// ---------------- 검색 ----------------
async function search(settings, source, query, page = 1) {
  if (!query || !query.trim()) throw new Error('검색어를 입력하세요.');
  if (settings.mockMode) return mockSearch(source, query);
  if (source === 'pexels') return searchPexels(settings, query, page);
  if (source === 'pixabay') return searchPixabay(settings, query, page);
  if (source === 'youtube') return searchYoutubeCC(settings, query, page);
  throw new Error('알 수 없는 검색 소스: ' + source);
}

async function searchPexels(settings, q, page) {
  if (!settings.pexelsKey) throw new Error('설정에서 Pexels API 키를 입력하세요. (pexels.com/api 에서 무료 발급)');
  const res = await fetchRetry(`https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&per_page=24&page=${page}`, {
    headers: { Authorization: settings.pexelsKey }
  }, { label: 'Pexels', tries: 2 });
  const j = await res.json();
  return (j.videos || []).map(v => {
    // 1920 이하 해상도 중 가장 큰 mp4
    const files = (v.video_files || []).filter(f => f.file_type === 'video/mp4' && f.link)
      .sort((a, b) => (b.width || 0) - (a.width || 0));
    const pick = files.find(f => Math.max(f.width || 0, f.height || 0) <= 1920) || files[files.length - 1];
    return {
      source: 'pexels', id: String(v.id), title: q, author: v.user && v.user.name,
      pageUrl: v.url, thumb: v.image, duration: v.duration,
      downloadUrl: pick && pick.link, license: 'Pexels 라이선스 (무료, 상업적 사용 가능)'
    };
  }).filter(r => r.downloadUrl);
}

async function searchPixabay(settings, q, page) {
  if (!settings.pixabayKey) throw new Error('설정에서 Pixabay API 키를 입력하세요. (pixabay.com/api/docs 에서 무료 발급)');
  const res = await fetchRetry(`https://pixabay.com/api/videos/?key=${encodeURIComponent(settings.pixabayKey)}&q=${encodeURIComponent(q)}&per_page=24&page=${page}&safesearch=true`, {},
    { label: 'Pixabay', tries: 2 });
  const j = await res.json();
  return (j.hits || []).map(h => {
    const v = h.videos || {};
    const pick = (v.large && v.large.url) ? v.large : v.medium || v.small || v.tiny || {};
    return {
      source: 'pixabay', id: String(h.id), title: h.tags || q, author: h.user,
      pageUrl: h.pageURL, thumb: (v.medium && v.medium.thumbnail) || (v.small && v.small.thumbnail) || '',
      duration: h.duration, downloadUrl: pick.url, license: 'Pixabay 콘텐츠 라이선스 (무료, 상업적 사용 가능)'
    };
  }).filter(r => r.downloadUrl);
}

// 검색 1번 = 할당량 100유닛 (기본 하루 10,000유닛 → 약 100번)
async function searchYoutubeCC(settings, q, page) {
  if (!settings.youtubeKey) throw new Error('설정에서 YouTube Data API 키를 입력하세요. (Google Cloud Console에서 무료 발급)');
  const res = await fetchRetry('https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoLicense=creativeCommon' +
    `&maxResults=24&q=${encodeURIComponent(q)}&key=${encodeURIComponent(settings.youtubeKey)}`, {},
  { label: 'YouTube', tries: 2 });
  const j = await res.json();
  return (j.items || []).filter(i => i.id && i.id.videoId).map(i => ({
    source: 'youtube', id: i.id.videoId, title: decodeHtml(i.snippet.title), author: decodeHtml(i.snippet.channelTitle),
    pageUrl: `https://www.youtube.com/watch?v=${i.id.videoId}`,
    thumb: (i.snippet.thumbnails.medium || i.snippet.thumbnails.default || {}).url,
    duration: null, downloadUrl: null, license: '크리에이티브 커먼즈 저작자표시(CC BY)'
  }));
}

function decodeHtml(s) {
  return String(s || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

// ---------------- 다운로드 ----------------
async function download(settings, item, dir, log) {
  ensureDir(dir);
  const base = `${item.source}_${String(item.id).replace(/[^\w-]/g, '')}`;
  const existing = fs.readdirSync(dir).find(f => f.startsWith(base + '.') && /\.(mp4|mkv|webm|mov)$/i.test(f));
  if (existing) return path.join(dir, existing);

  if (settings.mockMode || item.source === 'mock') return mockClip(item, path.join(dir, base + '.mp4'));

  if (item.source === 'youtube') {
    const bin = await youtube.ensureYtDlp(log);
    log && log(`유튜브 CC 영상 내려받는 중: ${item.title}`);
    await run(bin, ['--no-playlist', '--no-warnings', '--max-filesize', '600M',
      '-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/bv*[height<=1080]+ba/b',
      '--merge-output-format', 'mp4', '--ffmpeg-location', ffmpegPath(),
      '-o', path.join(dir, base + '.%(ext)s'), item.pageUrl]);
    const f = fs.readdirSync(dir).find(x => x.startsWith(base + '.') && /\.(mp4|mkv|webm)$/i.test(x));
    if (!f) throw new Error('유튜브 영상 다운로드에 실패했어요.');
    return path.join(dir, f);
  }

  log && log(`영상 내려받는 중: ${item.source} #${item.id}`);
  const res = await fetchRetry(item.downloadUrl, {}, { label: '영상 다운로드', tries: 3 });
  const out = path.join(dir, base + '.mp4');
  fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  return out;
}

// ---------------- 테스트 모드 ----------------
const MOCK_COLORS = ['0x3b5bdb', '0xe8590c', '0x2b8a3e', '0xae3ec9', '0xc92a2a', '0x1098ad', '0xf08c00', '0x5f3dc4'];

function mockSearch(source, q) {
  return Array.from({ length: 8 }, (_, i) => ({
    source: 'mock', id: `${i + 1}`, title: `[테스트] ${q} ${i + 1}`, author: '테스트 채널',
    pageUrl: 'https://example.com/test-' + (i + 1), thumb: '', duration: 8,
    color: MOCK_COLORS[i % MOCK_COLORS.length], downloadUrl: null, license: '테스트용 영상'
  }));
}

// 움직이는 테스트 패턴 + 톤 소리 (가로 1280x720, 8초)
async function mockClip(item, out) {
  const n = (parseInt(item.id, 10) || 1) - 1;
  const color = item.color || MOCK_COLORS[n % MOCK_COLORS.length];
  await ffmpeg(['-f', 'lavfi', '-i', `testsrc2=s=1280x720:r=30:d=8`,
    '-f', 'lavfi', '-i', `color=c=${color}:s=1280x720:r=30:d=8`,
    '-f', 'lavfi', '-i', `sine=frequency=${300 + n * 60}:duration=8`,
    '-filter_complex', '[0:v][1:v]blend=all_mode=overlay:all_opacity=0.6,format=yuv420p[v];[2:a]volume=0.15[a]',
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-shortest', out]);
  return out;
}


// ---------------- 링크로 가져오기 (유튜브·쇼츠·틱톡·인스타 등) ----------------
// 주의: 남의 영상은 원작자 허락 없이 쓰면 저작권 신고·수익 정지 위험이 있어요. 사용 권한은 '확인 안 됨'으로 기록됩니다.
function linkStart(url) {
  try {
    const u = new URL(url);
    const t = u.searchParams.get('t') || u.searchParams.get('start') || (u.hash.match(/t=([\dhms]+)/) || [])[1];
    if (!t) return 0;
    if (/^\d+$/.test(t)) return Number(t);
    const m = /(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/.exec(t);
    return (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0));
  } catch { return 0; }
}

function friendlyLinkError(e) {
  const m = String(e.message || e);
  if (/Unsupported URL|is not a valid URL/i.test(m)) return '지원하지 않는 링크예요. 영상 페이지 주소를 그대로 붙여넣어 주세요.';
  if (/Sign in|login|cookies|private|age/i.test(m)) return '로그인이 필요한 영상이라 가져올 수 없어요. (비공개·연령 제한 영상, 인스타그램 일부 등)';
  if (/max-filesize|larger than max/i.test(m)) return '영상이 너무 커요 (800MB 초과). 더 짧은 영상을 쓰거나 내 파일로 넣어 주세요.';
  if (/HTTP Error 429|Too Many Requests/i.test(m)) return '요청이 너무 많아 잠깐 막혔어요. 몇 분 뒤에 다시 해보세요.';
  return '영상을 가져오지 못했어요: ' + m.split('\n').filter(l => /ERROR/.test(l)).join(' ').slice(0, 300);
}

async function downloadLink(settings, url, dir, log) {
  url = String(url || '').trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('http로 시작하는 영상 링크를 붙여넣어 주세요.');
  ensureDir(dir);
  const start = linkStart(url);
  if (settings.mockMode) {
    const id = 'mock' + Math.abs([...url].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)).toString(36);
    const file = await mockClip({ id: String(url.length % 8 + 1) }, path.join(dir, `link_${id}.mp4`));
    return { file, start, src: { source: 'link', id, title: '[테스트] 링크 영상', author: '테스트 채널', pageUrl: url, platform: 'Test' } };
  }
  const bin = await youtube.ensureYtDlp(log);
  log && log('링크 영상 정보 확인 중...');
  let info;
  try {
    const r = await run(bin, ['-J', '--no-playlist', '--no-warnings', url]);
    info = JSON.parse(r.out);
  } catch (e) { throw new Error(friendlyLinkError(e)); }
  const id = String(info.id || Date.now()).replace(/[^\w-]/g, '').slice(0, 40);
  const base = `link_${(info.extractor_key || 'web').toLowerCase()}_${id}`;
  let file = fs.readdirSync(dir).find(f => f.startsWith(base + '.') && /\.(mp4|mkv|webm|mov)$/i.test(f));
  if (!file) {
    log && log(`내려받는 중: ${info.title || url}`);
    try {
      await run(bin, ['--no-playlist', '--no-warnings', '--max-filesize', '800M',
        '-f', 'bv*[height<=1920][ext=mp4]+ba[ext=m4a]/b[height<=1920][ext=mp4]/bv*[height<=1920]+ba/b',
        '--merge-output-format', 'mp4', '--ffmpeg-location', ffmpegPath(),
        '-o', path.join(dir, base + '.%(ext)s'), url]);
    } catch (e) { throw new Error(friendlyLinkError(e)); }
    file = fs.readdirSync(dir).find(f => f.startsWith(base + '.') && /\.(mp4|mkv|webm|mov)$/i.test(f));
    if (!file) throw new Error('영상을 내려받지 못했어요.');
  }
  return {
    file: path.join(dir, file), start,
    src: { source: 'link', id, title: info.title || '', author: info.channel || info.uploader || '', pageUrl: info.webpage_url || url, platform: info.extractor_key || '' }
  };
}

module.exports = { search, download, downloadLink };

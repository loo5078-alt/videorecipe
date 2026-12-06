// 효과음 라이브러리
// - 기본 팩: src/assets/sfx (앱이 직접 합성한 소리라 저작권 걱정 없음, manifest.json에 목록)
// - 내 효과음: <사용자 데이터>/sfx/my  (파일 추가, Freesound에서 담은 소리)
//   같은 이름(id)의 파일이 '내 효과음'에 있으면 기본 팩 대신 그 소리를 씁니다.
const fs = require('fs');
const path = require('path');
const { ensureDir, fetchRetry } = require('../pipeline/util');

const BUILTIN_DIR = path.join(__dirname, '..', 'assets', 'sfx');
const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|aac|flac)$/i;
const CATEGORIES = ['전환', '등장', '놀람', '웃김', '실패', '성공', '긴장', '내 효과음'];

function myDir(userData) { return ensureDir(path.join(userData, 'sfx', 'my')); }
function metaFile(userData) { return path.join(myDir(userData), 'library.json'); }
function readMeta(userData) {
  try { return JSON.parse(fs.readFileSync(metaFile(userData), 'utf8')); } catch { return {}; }
}
function writeMeta(userData, meta) { fs.writeFileSync(metaFile(userData), JSON.stringify(meta, null, 1)); }

// 파일 이름 → 태그로 쓰기 좋은 id (영문·숫자·한글·_ 만)
function toId(name) {
  return String(name).replace(AUDIO_EXT, '').normalize('NFC').replace(/[^\w가-힣]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase().slice(0, 40) || 'sound';
}

// 전체 목록: [{ id, label, category, file, duration, builtin, credit }]
function list(userData) {
  const out = new Map();
  let manifest = [];
  try { manifest = JSON.parse(fs.readFileSync(path.join(BUILTIN_DIR, 'manifest.json'), 'utf8')); } catch { /* 없음 */ }
  for (const m of manifest) out.set(m.id, { ...m, file: path.join(BUILTIN_DIR, m.file), builtin: true });
  const meta = readMeta(userData);
  for (const f of fs.readdirSync(myDir(userData))) {
    if (!AUDIO_EXT.test(f)) continue;
    const id = toId(f), m = meta[f] || {};
    const base = out.get(id);
    out.set(id, {
      id, label: m.label || (base ? base.label + ' (내 파일)' : f.replace(AUDIO_EXT, '')),
      category: m.category || (base ? base.category : '내 효과음'),
      file: path.join(myDir(userData), f), duration: m.duration || null, builtin: false, credit: m.credit || ''
    });
  }
  return [...out.values()];
}

// 태그 이름(id 또는 한글 이름 일부)으로 효과음 찾기
function resolve(userData, name, all = list(userData)) {
  if (!name) return null;
  const key = String(name).trim().toLowerCase();
  return all.find(s => s.id === key) ||
    all.find(s => toId(s.label) === toId(key)) ||
    all.find(s => s.label.replace(/\s*\(.*?\)\s*/g, '').trim() === name.trim()) ||
    all.find(s => s.label.includes(name.trim())) || null;
}

// 컴퓨터의 소리 파일을 '내 효과음'에 복사
function addFiles(userData, files, category) {
  const meta = readMeta(userData), added = [];
  for (const src of files) {
    if (!AUDIO_EXT.test(src)) continue;
    let name = path.basename(src);
    const dst = path.join(myDir(userData), name);
    fs.copyFileSync(src, dst);
    meta[name] = { ...(meta[name] || {}), category: category || (meta[name] && meta[name].category) || '내 효과음' };
    added.push(toId(name));
  }
  writeMeta(userData, meta);
  return added;
}

function remove(userData, id) {
  const s = list(userData).find(x => x.id === id && !x.builtin);
  if (!s) throw new Error('기본 효과음은 지울 수 없어요.');
  fs.unlinkSync(s.file);
  const meta = readMeta(userData); delete meta[path.basename(s.file)]; writeMeta(userData, meta);
}

// ---------- Freesound 검색 (CC0 = 출처 표기 없이 상업적 사용 가능) ----------
async function searchFreesound(settings, query, { cc0Only = true, page = 1 } = {}) {
  if (!settings.freesoundKey) throw new Error('설정에서 Freesound API 키를 입력하세요. (freesound.org/apiv2/apply 에서 무료 발급)');
  if (!query || !query.trim()) throw new Error('검색어를 입력하세요. (영어가 결과가 많아요: laugh, wow, bruh, oops...)');
  const filter = cc0Only ? '&filter=' + encodeURIComponent('license:"Creative Commons 0" duration:[0 TO 12]') : '&filter=' + encodeURIComponent('duration:[0 TO 12]');
  const url = `https://freesound.org/apiv2/search/text/?query=${encodeURIComponent(query)}${filter}` +
    `&fields=id,name,duration,username,license,url,previews&page_size=24&page=${page}&sort=rating_desc&token=${encodeURIComponent(settings.freesoundKey)}`;
  const res = await fetchRetry(url, {}, { label: 'Freesound', tries: 2 });
  const j = await res.json();
  return (j.results || []).map(r => ({
    id: r.id, name: r.name, duration: r.duration, author: r.username, license: r.license, pageUrl: r.url,
    preview: r.previews && (r.previews['preview-hq-mp3'] || r.previews['preview-lq-mp3'])
  })).filter(r => r.preview);
}

async function addFreesound(userData, item, category) {
  const res = await fetchRetry(item.preview, {}, { label: 'Freesound 다운로드', tries: 2 });
  const name = `fs_${item.id}_${toId(item.name).slice(0, 24)}.mp3`;
  fs.writeFileSync(path.join(myDir(userData), name), Buffer.from(await res.arrayBuffer()));
  const meta = readMeta(userData);
  const cc0 = /creativecommons\.org\/publicdomain\/zero|Creative Commons 0/i.test(item.license || '');
  meta[name] = {
    label: item.name.replace(AUDIO_EXT, '').slice(0, 40), category: category || '내 효과음', duration: item.duration,
    credit: cc0 ? '' : `"${item.name}" by ${item.author} (${item.pageUrl}) / ${item.license}`
  };
  writeMeta(userData, meta);
  return toId(name);
}

module.exports = { list, resolve, addFiles, remove, searchFreesound, addFreesound, myDir, CATEGORIES, BUILTIN_DIR };

// 자동 업데이트: 인터넷에 올려 둔 latest.json을 확인하고, 새 버전이면 src 폴더를 바꾼 뒤 다시 시작합니다.
// latest.json 형식: { "version": "2.1", "notes": "바뀐 점", "url": "https://.../videorecipe-src-v2.1.zip", "sha256": "..." }
// 업데이트 zip 안에는 src/ 폴더가 들어 있습니다. (node_modules·설정·만든 영상은 건드리지 않음)
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { VERSION } = require('./version');

const SRC_DIR = __dirname;                       // .../videorecipe/src
const APP_DIR = path.dirname(SRC_DIR);           // .../videorecipe

// 버전 비교: "2.10" > "2.9"
function newer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

async function getJson(url) {
  const res = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) throw new Error(`업데이트 정보를 못 가져왔어요 (HTTP ${res.status})`);
  return res.json();
}

async function check(updateUrl) {
  if (!updateUrl) return { configured: false, current: VERSION };
  if (!/^https:\/\//.test(updateUrl)) throw new Error('업데이트 주소는 https로 시작해야 해요.');
  const m = await getJson(updateUrl);
  if (!m.version || !m.url) throw new Error('업데이트 정보 형식이 올바르지 않아요.');
  return { configured: true, current: VERSION, latest: m.version, notes: m.notes || '', available: newer(m.version, VERSION), manifest: m };
}

// ---------- 아주 작은 zip 해제기 (추가 프로그램 없이 Windows·맥 공통) ----------
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip 파일이 손상됐어요.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = [];
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip 목록을 읽지 못했어요.');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + elen + clen;
    if (name.endsWith('/')) continue;
    const lnlen = buf.readUInt16LE(local + 26), lelen = buf.readUInt16LE(local + 28);
    const data = buf.slice(local + 30 + lnlen + lelen, local + 30 + lnlen + lelen + csize);
    let content;
    if (method === 0) content = data;
    else if (method === 8) content = zlib.inflateRawSync(data);
    else throw new Error('지원하지 않는 zip 압축 방식이에요: ' + method);
    files.push({ name: name.replace(/\\/g, '/'), content });
  }
  return files;
}

// 안전한 경로만 허용: src/ 아래, ".." 없음
function safeTarget(name) {
  if (!name.startsWith('src/') || name.includes('..') || path.isAbsolute(name)) return null;
  return path.join(APP_DIR, ...name.split('/'));
}

async function apply(manifest, { backupDir, log } = {}) {
  if (!/^https:\/\//.test(manifest.url)) throw new Error('업데이트 파일 주소가 올바르지 않아요.');
  log && log(`v${manifest.version} 내려받는 중...`);
  const res = await fetch(manifest.url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`업데이트 파일을 못 받았어요 (HTTP ${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (manifest.sha256) {
    const h = crypto.createHash('sha256').update(buf).digest('hex');
    if (h !== String(manifest.sha256).toLowerCase()) throw new Error('업데이트 파일이 손상됐거나 바뀌었어요 (확인값 불일치). 설치하지 않았어요.');
  }
  const files = unzip(buf).filter(f => safeTarget(f.name));
  if (!files.some(f => f.name === 'src/main.js') || !files.some(f => f.name === 'src/version.js')) {
    throw new Error('업데이트 파일에 앱 파일이 없어요. 설치하지 않았어요.');
  }
  // 지금 버전 백업 (문제가 생기면 되돌릴 수 있게)
  if (backupDir) {
    const dst = path.join(backupDir, `src-v${VERSION}`);
    if (!fs.existsSync(dst)) fs.cpSync(SRC_DIR, dst, { recursive: true });
    log && log('지금 버전을 백업했어요: ' + dst);
  }
  for (const f of files) {
    const target = safeTarget(f.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, f.content);
  }
  log && log(`✅ v${manifest.version} 설치 완료 (${files.length}개 파일)`);
  return { installed: manifest.version, files: files.length };
}

module.exports = { check, apply, newer, unzip };

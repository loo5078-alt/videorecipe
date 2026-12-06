const { spawn } = require('child_process');
const fs = require('fs');

function ffmpegPath() {
  if (process.env.VR_FFMPEG) return process.env.VR_FFMPEG;
  // 패키징 후에는 asar 밖으로 풀린 경로를 써야 실행됩니다.
  return require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');
}

// 프로세스 실행. stderr 전체를 모아 에러 메시지에 넣어줍니다.
function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, ...opts });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; opts.onStdout && opts.onStdout(String(d)); });
    p.stderr.on('data', d => { err += d; opts.onStderr && opts.onStderr(String(d)); });
    p.on('error', reject);
    p.on('close', code => {
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${cmd.split(/[\\/]/).pop()} 실패 (code ${code})\n${err.slice(-1500)}`));
    });
  });
}

const ffmpeg = (args, opts) => run(ffmpegPath(), ['-hide_banner', '-y', ...args], opts);

// ffprobe 없이 ffmpeg 출력에서 길이(초)를 읽습니다.
async function mediaDuration(file) {
  try { await run(ffmpegPath(), ['-hide_banner', '-i', file]); } catch (e) {
    const m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(e.message);
    if (m) return (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]);
  }
  throw new Error('길이를 읽을 수 없습니다: ' + file);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// 재시도(429/5xx) 포함 fetch
async function fetchRetry(url, init, { tries = 4, label = 'API' } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, init);
      if (res.ok) return res;
      const body = await res.text();
      last = new Error(`${label} 오류 ${res.status}: ${body.slice(0, 500)}`);
      if (res.status !== 429 && res.status < 500) throw last;
    } catch (e) {
      last = e;
      if (/오류 4\d\d/.test(e.message) && !/오류 429/.test(e.message)) throw e;
    }
    await sleep(1500 * 2 ** i);
  }
  throw last;
}

// 동시 실행 개수 제한
async function pool(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); return d; }

module.exports = { ffmpegPath, run, ffmpeg, mediaDuration, fetchRetry, pool, sleep, ensureDir };

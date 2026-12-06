// 순위 쇼츠 렌더링: 클립마다 9:16 변환 + 오버레이 → 이어 붙이기 → 배경음악·효과음 믹스
const fs = require('fs');
const path = require('path');
const { ffmpeg, run, ffmpegPath, mediaDuration, ensureDir } = require('../pipeline/util');
const sfxLib = require('./sfx');

const W = 1080, H = 1920, FPS = 30;
const ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-r', String(FPS), '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2'];

// 길이·소리 유무·해상도를 ffmpeg 출력에서 읽습니다.
async function probe(file) {
  let text = '';
  try { await run(ffmpegPath(), ['-hide_banner', '-i', file]); } catch (e) { text = e.message; }
  const d = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  const v = /Video: .*?(\d{2,5})x(\d{2,5})/.exec(text);
  if (!d) throw new Error('영상 정보를 읽을 수 없어요: ' + path.basename(file));
  return {
    duration: (+d[1]) * 3600 + (+d[2]) * 60 + parseFloat(d[3]),
    hasAudio: /Stream #.*Audio:/.test(text),
    width: v ? +v[1] : 0, height: v ? +v[2] : 0
  };
}

// 순위 클립 1개
async function renderItem(it, out, { fit, origVolume, hook }) {
  const info = await probe(it.file);
  const sp = Math.min(2, Math.max(0.5, Number(it.speed) || 1));
  const start = Math.max(0, Math.min(Number(it.start) || 0, Math.max(0, info.duration - 0.5)));
  let end = Number(it.end) || 0;
  if (!(end > start)) end = info.duration;
  end = Math.min(end, info.duration);
  const len = Math.max(0.5, end - start);
  const outLen = len / sp;

  const args = ['-ss', start.toFixed(3), '-t', len.toFixed(3), '-i', it.file, '-loop', '1', '-i', it.overlay];
  let idx = 2, hookIdx = -1, silentIdx = -1;
  if (hook) { args.push('-loop', '1', '-i', hook.png); hookIdx = idx++; }
  const caps = (it.captions || []).filter(c => c.png && c.end > c.start && c.start < outLen);
  const capIdx = caps.map(c => { args.push('-loop', '1', '-i', c.png); return idx++; });
  if (!info.hasAudio) { args.push('-f', 'lavfi', '-t', outLen.toFixed(3), '-i', 'anullsrc=r=44100:cl=stereo'); silentIdx = idx++; }

  const vin = `[0:v]setpts=(PTS-STARTPTS)/${sp},fps=${FPS}`;
  const BAND = 360;
  let f = fit === 'crop'
    ? `${vin},scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1[base]`
    : fit === 'band'
    ? `${vin},scale=${W}:${H - BAND}:force_original_aspect_ratio=increase,crop=${W}:${H - BAND},setsar=1,pad=${W}:${H}:0:${BAND}:black[base]`
    : `${vin},split[a][b];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=24:4,eq=brightness=-0.12[bg];` +
      `[b]scale=${W}:${H}:force_original_aspect_ratio=decrease,setsar=1[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2[base]`;
  f += ';[base][1:v]overlay=0:0[v1]';
  let last = '[v1]';
  caps.forEach((c, k) => {
    f += `;${last}[${capIdx[k]}:v]overlay=0:0:enable='between(t,${c.start.toFixed(2)},${Math.min(c.end, outLen).toFixed(2)})'[c${k}]`;
    last = `[c${k}]`;
  });
  if (hook) { f += `;${last}[${hookIdx}:v]overlay=0:0:enable='lt(t,${hook.dur})'[v2]`; last = '[v2]'; }
  f += `;${last}format=yuv420p,setsar=1[vout]`;
  if (info.hasAudio) {
    f += `;[0:a]asetpts=PTS-STARTPTS,atempo=${sp},volume=${origVolume},aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[aout]`;
  } else {
    f += `;[${silentIdx}:a]anull[aout]`;
  }
  args.push('-filter_complex', f, '-map', '[vout]', '-map', '[aout]', ...ENC, '-t', outLen.toFixed(3), out);
  await ffmpeg(args);
  return mediaDuration(out);
}

// 글자만 나오는 카드 (1위 직전 연출, 엔딩)
async function renderCard(card, out) {
  const d = card.dur.toFixed(3);
  await ffmpeg(['-f', 'lavfi', '-i', `color=c=0x0b0b12:s=${W}x${H}:r=${FPS}:d=${d}`, '-loop', '1', '-i', card.png,
    '-f', 'lavfi', '-t', d, '-i', 'anullsrc=r=44100:cl=stereo',
    '-filter_complex', `[0:v][1:v]overlay=0:0,format=yuv420p,setsar=1[v]`,
    '-map', '[v]', '-map', '2:a', ...ENC, '-t', d, out]);
  return mediaDuration(out);
}

/*
 spec = {
   segments: [ {type:'item', file, start, end, speed, overlay, isTop, hook?:{png,dur}} | {type:'card', png, dur, sfx:'drumroll'|'pop'|null} ],
   fit: 'blur'|'crop', origVolume: 0~1, bgm, bgmVolume: 0~1, sfx: true|false
 }
*/
async function renderRanking(projectDir, spec, { userData, onProgress } = {}) {
  const segDir = ensureDir(path.join(projectDir, 'segments'));
  const outDir = ensureDir(path.join(projectDir, 'output'));
  const names = [], events = [];
  let t = 0;
  const total = spec.segments.length;
  for (let i = 0; i < total; i++) {
    const s = spec.segments[i];
    onProgress && onProgress({ stage: 'segment', current: i + 1, total });
    const name = `seg_${String(i).padStart(2, '0')}.mp4`;
    const out = path.join(segDir, name);
    let dur;
    const auto = spec.autoSfx || {};
    if (s.type === 'card') {
      dur = await renderCard(s, out);
      if (s.sfx) events.push({ name: s.sfx, at: t, vol: 0.9 });
    } else {
      dur = await renderItem(s, out, { fit: spec.fit, origVolume: spec.origVolume ?? 0.8, hook: s.hook });
      if (i > 0 && auto.transition) events.push({ name: auto.transition, at: Math.max(0, t - 0.15), vol: 0.8 });
      if (s.isTop && auto.top) events.push({ name: auto.top, at: t, vol: 1.0 });
      else if (auto.rank) events.push({ name: auto.rank, at: t + 0.1, vol: 0.75 });
      // 반응 자막에 붙인 효과음, 태그 없는 자막의 자동 효과음
      for (const e of s.sfx || []) if (e.at < dur) events.push({ name: e.name, at: t + e.at, vol: e.vol ?? 0.9 });
    }
    names.push(name);
    t += dur;
  }

  onProgress && onProgress({ stage: 'concat' });
  fs.writeFileSync(path.join(segDir, 'list.txt'), names.map(n => `file '${n}'`).join('\n'));
  const joined = path.join(segDir, 'joined.mp4');
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', 'joined.mp4'], { cwd: segDir });
  const totalDur = await mediaDuration(joined);

  onProgress && onProgress({ stage: 'mix' });
  const final = path.join(outDir, 'ranking_shorts.mp4');
  const useBgm = spec.bgm && fs.existsSync(spec.bgm);
  const useSfx = spec.sfx !== false && events.length;
  const missing = new Set();
  if (!useBgm && !useSfx) {
    await ffmpeg(['-i', joined, '-c', 'copy', '-movflags', '+faststart', final]);
  } else {
    const args = ['-i', joined];
    const parts = ['[0:a]anull[a0]'], mixIn = ['[a0]'];
    let idx = 1;
    if (useBgm) {
      args.push('-stream_loop', '-1', '-i', spec.bgm);
      const fadeSt = Math.max(0, totalDur - 1.5).toFixed(2);
      parts.push(`[${idx}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${spec.bgmVolume ?? 0.25},atrim=0:${totalDur.toFixed(2)},afade=t=in:d=0.8,afade=t=out:st=${fadeSt}:d=1.5[bg]`);
      mixIn.push('[bg]'); idx++;
    }
    if (useSfx) {
      const all = sfxLib.list(userData);
      const gain = spec.sfxVolume ?? 1;
      events.forEach((e, k) => {
        const f = sfxLib.resolve(userData, e.name, all);
        if (!f) { missing.add(e.name); return; }
        args.push('-i', f.file);
        const ms = Math.round(e.at * 1000);
        parts.push(`[${idx}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${(e.vol * gain).toFixed(3)},adelay=${ms}|${ms}[s${k}]`);
        mixIn.push(`[s${k}]`); idx++;
      });
    }
    parts.push(`${mixIn.join('')}amix=inputs=${mixIn.length}:duration=first:normalize=0,alimiter=limit=0.95[aout]`);
    args.push('-filter_complex', parts.join(';'), '-map', '0:v', '-map', '[aout]',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', totalDur.toFixed(3), '-movflags', '+faststart', final);
    await ffmpeg(args);
  }
  return { video: final, duration: totalDur, missingSfx: [...missing] };
}

module.exports = { renderRanking, probe };

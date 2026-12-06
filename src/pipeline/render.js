// ffmpeg로 장면 클립을 만들고 하나의 영상으로 합칩니다.
const fs = require('fs');
const path = require('path');
const { ffmpeg, ensureDir } = require('./util');

const W = 1920, H = 1080, FPS = 30;

// 장면 1개: 이미지(천천히 줌) + 자막 PNG 오버레이 + 내레이션
async function renderScene(scene, i, outFile) {
  const dur = scene.duration;
  const frames = Math.ceil(dur * FPS);
  const zoomIn = i % 2 === 0;
  const z = zoomIn ? `1+0.10*on/${frames}` : `1.10-0.10*on/${frames}`;
  const args = ['-i', scene.image];
  for (const s of scene.subs) args.push('-i', s.png);
  args.push('-i', scene.audio);

  let f = `[0:v]scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},` +
    `zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=${FPS}[v0]`;
  scene.subs.forEach((s, k) => {
    f += `;[v${k}][${k + 1}:v]overlay=0:0:enable='between(t,${s.start.toFixed(3)},${s.end.toFixed(3)})'[v${k + 1}]`;
  });
  const last = `[v${scene.subs.length}]`;
  f += `;${last}format=yuv420p[vout]`;
  const audioIdx = scene.subs.length + 1;

  args.push('-filter_complex', f, '-map', '[vout]', '-map', `${audioIdx}:a`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2',
    '-t', dur.toFixed(3), outFile);
  await ffmpeg(args);
  return outFile;
}

function srtTime(t) {
  const ms = Math.round(t * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  const pad = (n, l = 2) => String(n).padStart(l, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
}

function buildSrt(scenes) {
  let t0 = 0, n = 1, out = '';
  for (const sc of scenes) {
    for (const s of sc.subs) {
      out += `${n++}\n${srtTime(t0 + s.start)} --> ${srtTime(t0 + s.end)}\n${s.text}\n\n`;
    }
    t0 += sc.duration;
  }
  return out;
}

async function renderVideo(projectDir, scenes, { bgm, bgmVolume = 0.12, onProgress, outName = 'final.mp4', clipsName = 'clips' } = {}) {
  const clipsDir = ensureDir(path.join(projectDir, clipsName));
  const outDir = ensureDir(path.join(projectDir, 'output'));
  const names = [];
  for (let i = 0; i < scenes.length; i++) {
    onProgress && onProgress({ stage: 'render', current: i + 1, total: scenes.length });
    const name = `scene_${String(i).padStart(3, '0')}.mp4`;
    await renderScene(scenes[i], i, path.join(clipsDir, name));
    names.push(name);
  }
  onProgress && onProgress({ stage: 'concat' });
  fs.writeFileSync(path.join(clipsDir, 'list.txt'), names.map(n => `file '${n}'`).join('\n'));
  const joined = path.join(clipsDir, 'joined.mp4');
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', '-movflags', '+faststart', 'joined.mp4'], { cwd: clipsDir });

  const final = path.join(outDir, outName);
  if (bgm && fs.existsSync(bgm)) {
    onProgress && onProgress({ stage: 'bgm' });
    await ffmpeg(['-i', joined, '-stream_loop', '-1', '-i', bgm,
      '-filter_complex', `[1:a]volume=${bgmVolume},afade=t=in:d=2[b];[0:a][b]amix=inputs=2:duration=first:normalize=0[a]`,
      '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', final]);
  } else {
    fs.copyFileSync(joined, final);
  }
  if (outName === 'final.mp4') fs.writeFileSync(path.join(outDir, 'subtitles.srt'), buildSrt(scenes));
  return final;
}

module.exports = { renderVideo, buildSrt };

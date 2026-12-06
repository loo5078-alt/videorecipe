const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const settings = require('./settings');
const youtube = require('./pipeline/youtube');
const llm = require('./pipeline/llm');
const media = require('./pipeline/media');
const render = require('./pipeline/render');
const { ensureDir } = require('./pipeline/util');
const { VERSION, CHANGELOG, DEFAULT_UPDATE_URL } = require('./version');
const updater = require('./updater');
const longform = require('./longform/script');
const numbers = require('./longform/numbers');
const rankSources = require('./ranking/sources');
const rankRender = require('./ranking/render');
const rankAi = require('./ranking/ai');
const rankSfx = require('./ranking/sfx');

const SELFTEST = process.argv.includes('--selftest');
if (SELFTEST && process.env.VR_USERDATA) app.setPath('userData', process.env.VR_USERDATA);
if (SELFTEST && process.env.VR_DOCS) app.setPath('documents', process.env.VR_DOCS);

let win;
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 1000, minHeight: 700,
    title: `VideoRecipe v${VERSION}`, backgroundColor: '#0f1115', show: !SELFTEST || !!process.env.VR_SHOT,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: SELFTEST ? { selftest: '1', suite: process.env.VR_SUITE || '', shot: process.env.VR_SHOT_EL || '' } : {} });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());

const log = msg => win && win.webContents.send('log', msg);
const S = () => settings.load();

// IPC 핸들러: 에러는 메시지 문자열로 돌려줘서 화면에서 보여줍니다.
function handle(name, fn) {
  ipcMain.handle(name, async (_e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; }
    catch (e) { console.error(name, e); return { ok: false, error: e.message || String(e) }; }
  });
}

handle('settings:get', () => settings.publicView());
handle('settings:set', partial => {
  // "__SET__" 은 기존 키 유지 의미
  for (const k of settings.SECRET_KEYS) if (partial[k] === '__SET__') delete partial[k];
  settings.save(partial);
  return settings.publicView();
});

handle('project:create', title => {
  const safe = (title || '새 영상').replace(/[\\/:*?"<>|\n\r]/g, '').slice(0, 40).trim() || '새 영상';
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const dir = ensureDir(path.join(S().outputDir, `${stamp}_${safe}`));
  ['audio', 'images', 'subs', 'source'].forEach(d => ensureDir(path.join(dir, d)));
  return dir;
});
handle('project:save', (dir, data) => {
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(data, null, 2));
  return true;
});
handle('project:open', async () => {
  const r = await dialog.showOpenDialog(win, { defaultPath: S().outputDir, properties: ['openDirectory'] });
  if (r.canceled) return null;
  const f = path.join(r.filePaths[0], 'project.json');
  if (!fs.existsSync(f)) throw new Error('project.json이 없는 폴더입니다.');
  return { dir: r.filePaths[0], data: JSON.parse(fs.readFileSync(f, 'utf8')) };
});

handle('yt:fetch', async (url, dir) => {
  if (S().mockMode) {
    return { meta: { title: '[테스트] 원본 영상 제목', channel: '테스트 채널', views: 1234567, duration: 600, description: '' }, transcript: '테스트 자막입니다.' };
  }
  return youtube.fetchVideo(url, path.join(dir, 'source'), log);
});

handle('llm:analyze', params => llm.analyze(S(), params));
handle('llm:script', params => llm.writeScript(S(), params));
handle('llm:genres', () => Object.keys(llm.GENRES));

// ---------- 스타일 템플릿 롱폼 (v2.0) ----------
handle('lf:styles', () => longform.listStyles());
handle('lf:research', p => longform.research(S(), { ...p, style: longform.getStyle(p.styleId) }));
handle('lf:write', p => longform.writeChapters(S(), { ...p, style: longform.getStyle(p.styleId) }));
handle('lf:review', p => longform.review(S(), p));
handle('lf:revise', p => longform.revise(S(), { ...p, style: longform.getStyle(p.styleId) }));
handle('lf:plan', async p => {
  const scenes = await longform.planScenes(S(), { ...p, style: longform.getStyle(p.styleId) });
  return { scenes, warnings: longform.checkScenes(scenes) };
});
handle('lf:check', scenes => longform.checkScenes(scenes));

// 숫자는 한글 읽기로 바꿔서 낭독 (자막은 원래 숫자 그대로)
const ttsText = text => (S().readNumbers === false ? text : numbers.toReading(text));
handle('tts:synth', (text, outFile) => media.synthesize(S(), ttsText(text), outFile));
handle('tts:reading', text => ttsText(text));
handle('tts:voices', provider => provider === 'typecast' ? media.listTypecastVoices(S()) : media.listElevenVoices(S()));
handle('tts:preview', async text => {
  const f = path.join(app.getPath('temp'), `vr_preview_${Date.now()}.mp3`);
  await media.synthesize(S(), ttsText(text), f);
  return f;
});

handle('img:gen', (prompt, outFile, opts) => media.generateImage(S(), prompt, outFile, opts));

handle('file:writeBase64', (file, b64) => {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  return file;
});
handle('file:writeText', (file, text) => { fs.writeFileSync(file, text, 'utf8'); return file; });
handle('file:dataUrl', file => {
  const ext = path.extname(file).slice(1).toLowerCase();
  const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
});
handle('file:exists', file => fs.existsSync(file));

handle('render:video', (dir, scenes, opts) =>
  render.renderVideo(dir, scenes, { ...opts, onProgress: p => win.webContents.send('progress', p) }));

handle('dialog:pickAudio', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: '오디오', extensions: ['mp3', 'wav', 'm4a', 'ogg'] }] });
  return r.canceled ? null : r.filePaths[0];
});
handle('dialog:pickDir', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
handle('shell:open', p => shell.openPath(p));
handle('shell:show', p => { shell.showItemInFolder(p); return true; });

handle('app:version', () => ({ version: VERSION, changelog: CHANGELOG }));

// ---------- 자동 업데이트 ----------
const updateUrl = () => S().updateUrl || DEFAULT_UPDATE_URL;
handle('update:check', () => updater.check(updateUrl()));
handle('update:apply', async () => {
  const c = await updater.check(updateUrl());
  if (!c.available) return { installed: null, current: c.current };
  const r = await updater.apply(c.manifest, { backupDir: ensureDir(path.join(app.getPath('userData'), 'backup')), log });
  return r;
});
handle('app:relaunch', () => { app.relaunch(); app.exit(0); });

// ---------- 순위 쇼츠 ----------
handle('ranking:create', title => {
  const safe = (title || '순위 쇼츠').replace(/[\\/:*?"<>|\n\r]/g, '').slice(0, 30).trim() || '순위 쇼츠';
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const dir = ensureDir(path.join(S().outputDir, `${stamp}_순위_${safe}`));
  ['source', 'overlays'].forEach(d => ensureDir(path.join(dir, d)));
  return dir;
});
handle('ranking:search', (source, q, page) => rankSources.search(S(), source, q, page));
handle('ranking:download', async (item, dir) => {
  const file = await rankSources.download(S(), item, path.join(dir, 'source'), log);
  return { file, ...(await rankRender.probe(file)) };
});
handle('ranking:probe', file => rankRender.probe(file));
handle('ranking:importLink', async (url, dir) => {
  const r = await rankSources.downloadLink(S(), url, path.join(dir, 'source'), log);
  return { ...r, ...(await rankRender.probe(r.file)) };
});
handle('ranking:suggest', params => rankAi.suggest(S(), params));
handle('ranking:render', (dir, spec) => rankRender.renderRanking(dir, spec, {
  userData: app.getPath('userData'),
  onProgress: p => win.webContents.send('rprogress', p)
}));
handle('ranking:pickVideo', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: '영상', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'] }] });
  if (r.canceled) return null;
  return { file: r.filePaths[0], ...(await rankRender.probe(r.filePaths[0])) };
});
handle('ranking:openSfxDir', () => shell.openPath(rankSfx.myDir(app.getPath('userData'))));
handle('sfx:list', () => rankSfx.list(app.getPath('userData')));
handle('sfx:pickAndAdd', async category => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: '소리 파일', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'] }] });
  if (r.canceled) return [];
  return rankSfx.addFiles(app.getPath('userData'), r.filePaths, category);
});
handle('sfx:addFiles', (files, category) => rankSfx.addFiles(app.getPath('userData'), files, category));
handle('sfx:remove', id => rankSfx.remove(app.getPath('userData'), id));
handle('sfx:searchFreesound', (q, opts) => rankSfx.searchFreesound(S(), q, opts));
handle('sfx:addFreesound', (item, category) => rankSfx.addFreesound(app.getPath('userData'), item, category));
handle('shell:openExternal', url => {
  if (!/^https:\/\//.test(url)) throw new Error('https 주소만 열 수 있어요.');
  return shell.openExternal(url);
});

// 자가 테스트 결과 보고 후 종료
ipcMain.on('selftest:done', async (_e, result) => {
  console.log('SELFTEST_RESULT ' + JSON.stringify(result));
  if (process.env.VR_SHOT) {
    await new Promise(r => setTimeout(r, 1500));
    fs.writeFileSync(process.env.VR_SHOT, (await win.webContents.capturePage()).toPNG());
  }
  app.exit(result.ok ? 0 : 1);
});

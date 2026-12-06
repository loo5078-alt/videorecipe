const { contextBridge, ipcRenderer, webUtils } = require('electron');

// 메인 프로세스 결과({ok, data, error})를 풀어서 실패 시 예외로 던집니다.
const call = async (ch, ...args) => {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

contextBridge.exposeInMainWorld('api', {
  getSettings: () => call('settings:get'),
  setSettings: s => call('settings:set', s),
  createProject: title => call('project:create', title),
  saveProject: (dir, data) => call('project:save', dir, data),
  openProject: () => call('project:open'),
  fetchVideo: (url, dir) => call('yt:fetch', url, dir),
  genres: () => call('llm:genres'),
  analyze: p => call('llm:analyze', p),
  writeScript: p => call('llm:script', p),
  tts: (text, out) => call('tts:synth', text, out),
  ttsPreview: text => call('tts:preview', text),
  voices: provider => call('tts:voices', provider),
  image: (prompt, out, opts) => call('img:gen', prompt, out, opts),
  writeBase64: (f, b64) => call('file:writeBase64', f, b64),
  writeText: (f, t) => call('file:writeText', f, t),
  dataUrl: f => call('file:dataUrl', f),
  exists: f => call('file:exists', f),
  renderVideo: (dir, scenes, opts) => call('render:video', dir, scenes, opts),
  pickAudio: () => call('dialog:pickAudio'),
  pickDir: () => call('dialog:pickDir'),
  open: p => call('shell:open', p),
  showInFolder: p => call('shell:show', p),
  appVersion: () => call('app:version'),
  updateCheck: () => call('update:check'),
  updateApply: () => call('update:apply'),
  relaunch: () => call('app:relaunch'),
  // 스타일 템플릿 롱폼
  lfStyles: () => call('lf:styles'),
  lfResearch: p => call('lf:research', p),
  lfWrite: p => call('lf:write', p),
  lfReview: p => call('lf:review', p),
  lfRevise: p => call('lf:revise', p),
  lfPlan: p => call('lf:plan', p),
  lfCheck: scenes => call('lf:check', scenes),
  ttsReading: text => call('tts:reading', text),
  // 순위 쇼츠
  rankCreate: title => call('ranking:create', title),
  rankSearch: (source, q, page) => call('ranking:search', source, q, page),
  rankDownload: (item, dir) => call('ranking:download', item, dir),
  rankProbe: file => call('ranking:probe', file),
  rankImportLink: (url, dir) => call('ranking:importLink', url, dir),
  rankSuggest: p => call('ranking:suggest', p),
  rankRender: (dir, spec) => call('ranking:render', dir, spec),
  rankPickVideo: () => call('ranking:pickVideo'),
  rankOpenSfxDir: () => call('ranking:openSfxDir'),
  sfxList: () => call('sfx:list'),
  sfxPickAndAdd: category => call('sfx:pickAndAdd', category),
  sfxAddFiles: (files, category) => call('sfx:addFiles', files, category),
  sfxRemove: id => call('sfx:remove', id),
  sfxSearchFreesound: (q, opts) => call('sfx:searchFreesound', q, opts),
  sfxAddFreesound: (item, category) => call('sfx:addFreesound', item, category),
  filePath: file => (webUtils && webUtils.getPathForFile ? webUtils.getPathForFile(file) : file.path),
  openExternal: url => call('shell:openExternal', url),
  onRankProgress: fn => ipcRenderer.on('rprogress', (_e, p) => fn(p)),
  onLog: fn => ipcRenderer.on('log', (_e, m) => fn(m)),
  onProgress: fn => ipcRenderer.on('progress', (_e, p) => fn(p)),
  selftestDone: r => ipcRenderer.send('selftest:done', r)
});

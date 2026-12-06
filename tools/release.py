"""새 버전 배포 파일 만들기: updates/videorecipe-src-v{버전}.zip + updates/latest.json
실행: python3 tools/release.py   (저장소 맨 위 폴더에서)
버전과 변경 내역은 src/version.js에서 읽습니다.
"""
import hashlib, json, os, re, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = 'loo5078-alt/videorecipe'

ver_js = open(os.path.join(ROOT, 'src', 'version.js'), encoding='utf-8').read()
version = re.search(r"const VERSION = '([^']+)'", ver_js).group(1)
notes = re.search(r"\{ version: '" + re.escape(version) + r"', notes: '([^']*)' \}", ver_js)
notes = notes.group(1) if notes else ''

upd = os.path.join(ROOT, 'updates')
os.makedirs(upd, exist_ok=True)
for f in os.listdir(upd):  # 예전 zip은 지워서 저장소가 커지지 않게
    if f.startswith('videorecipe-src-v') and f.endswith('.zip'):
        os.remove(os.path.join(upd, f))
name = f'videorecipe-src-v{version}.zip'
zpath = os.path.join(upd, name)
with zipfile.ZipFile(zpath, 'w', zipfile.ZIP_DEFLATED) as z:
    for r, _, files in os.walk(os.path.join(ROOT, 'src')):
        for x in sorted(files):
            p = os.path.join(r, x)
            z.write(p, os.path.relpath(p, ROOT).replace(os.sep, '/'))
sha = hashlib.sha256(open(zpath, 'rb').read()).hexdigest()
manifest = {
    'version': version, 'notes': notes,
    'url': f'https://raw.githubusercontent.com/{REPO}/main/updates/{name}',
    'sha256': sha
}
json.dump(manifest, open(os.path.join(upd, 'latest.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
print(json.dumps(manifest, ensure_ascii=False, indent=2))

#!/bin/bash
# 더블클릭하면 VideoRecipe를 설치(처음 한 번)하고 실행합니다.
cd "$(dirname "$0")"
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"

if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js가 설치되어 있지 않아요. https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 더블클릭하세요."
  read -n 1 -s -r -p "아무 키나 누르면 닫힙니다."
  exit 1
fi

if [ ! -d node_modules/electron ] || [ ! -d node_modules/ffmpeg-static ]; then
  echo "처음 실행이라 필요한 파일을 설치하고 있어요. 2~5분 걸립니다..."
  npm install --no-audit --no-fund || { echo "설치 중 오류가 났어요. 이 창을 캡처해서 보내주세요."; read -n 1 -s -r; exit 1; }
fi

# Electron 압축 풀기가 실패한 경우, macOS 기본 도구(ditto)로 직접 내려받아 풉니다.
if [ ! -f node_modules/electron/path.txt ]; then
  echo "Electron을 다시 설치하는 중이에요 (1~2분)..."
  VER=$(node -p "require('./node_modules/electron/package.json').version")
  ARCH=$(uname -m); [ "$ARCH" = "x86_64" ] && ARCH=x64
  ZIP="/tmp/electron-v$VER-darwin-$ARCH.zip"
  curl -L --fail -o "$ZIP" "https://github.com/electron/electron/releases/download/v$VER/electron-v$VER-darwin-$ARCH.zip" \
    || { echo "Electron 다운로드 실패. 인터넷 연결을 확인하고 다시 더블클릭하세요."; read -n 1 -s -r; exit 1; }
  rm -rf node_modules/electron/dist && mkdir -p node_modules/electron/dist
  ditto -x -k "$ZIP" node_modules/electron/dist && printf "Electron.app/Contents/MacOS/Electron" > node_modules/electron/path.txt
  rm -f "$ZIP"
fi

# 인터넷에서 받은 파일 표시(격리)를 풀어서 실행이 막히지 않게 합니다.
xattr -dr com.apple.quarantine node_modules/electron/dist 2>/dev/null
chmod +x node_modules/ffmpeg-static/ffmpeg 2>/dev/null

echo "VideoRecipe를 실행합니다... (이 창은 앱을 쓰는 동안 열어 두세요)"
npm start

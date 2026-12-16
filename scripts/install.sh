#!/usr/bin/env sh
# OceanDive one-line installer for macOS & Linux
# Installs OceanDive locally, enables Antigravity Desktop / DSH Desktop 1-click
# subscription reuse (no API key needed), and compiles the native macOS Swift HUD helper.
set -eu

REPO_URL="https://github.com/Kirakila7/dsh-oceandive.git"
INSTALL_DIR="${OCEANDIVE_HOME:-$HOME/.oceandive/app}"

echo "🌊 Installing OceanDive Live (macOS / Linux)..."

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 22+ is required. Install from https://nodejs.org or via 'brew install node'."
  exit 1
fi

if ! command -v git >/dev/null 2>&1; then
  echo "Error: git is required."
  exit 1
fi

mkdir -p "$(dirname "$INSTALL_DIR")"
if [ -d "$INSTALL_DIR/.git" ]; then
  echo "Updating existing OceanDive installation in $INSTALL_DIR..."
  git -C "$INSTALL_DIR" pull --ff-only
else
  git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
fi

mkdir -p "$HOME/.local/bin"
ln -sf "$INSTALL_DIR/bin/oceandive.js" "$HOME/.local/bin/oceandive"
chmod +x "$INSTALL_DIR/bin/oceandive.js"

echo "⚡ Enabling 1-click subscription reuse for Antigravity Desktop & DSH Desktop..."
node "$INSTALL_DIR/bin/oceandive.js" enable all || true

if [ "$(uname -s)" = "Darwin" ] && command -v swiftc >/dev/null 2>&1; then
  echo "🛠️  Compiling zero-dependency native macOS Swift HUD & AX helper..."
  node "$INSTALL_DIR/bin/oceandive.js" build-helper || true
fi

echo ""
echo "✅ OceanDive Live is ready!"
echo "   • Antigravity Desktop: open Customizations → Plugins → OceanDive Live (reuses your subscription, 0 API key)"
echo "   • DSH Desktop: enable Computer Use in Plugins → Built-in plugin settings → Computer use"
echo "   • Launch Studio now: node \"$INSTALL_DIR/bin/oceandive.js\" demo"

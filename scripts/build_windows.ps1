$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

Write-Host "==> 1. Building Next.js static export (web/out)..."
Push-Location web
npm ci
node --test lib/textDiff.test.mjs
npm run lint
npm run build
Pop-Location

Write-Host "==> 2. Installing Python dependencies + PyInstaller..."
if (-not (Test-Path "agent\.venv")) {
    python -m venv agent\.venv
}
agent\.venv\Scripts\pip install --upgrade pip
agent\.venv\Scripts\pip install -r agent\requirements.txt pyinstaller pytest httpx

Write-Host "==> 3. Running Python agent test suite..."
agent\.venv\Scripts\pytest -v agent\tests\test_agent.py

Write-Host "==> 4. Packaging single-file DigitalKeyboard.exe..."
agent\.venv\Scripts\pyinstaller --noconfirm --clean agent\digital-keyboard.spec

Write-Host ""
Write-Host "Build complete! Executable: $RootDir\dist\DigitalKeyboard.exe" -ForegroundColor Green

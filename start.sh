#!/data/data/com.termux/files/usr/bin/bash

set -e

cd "$(dirname "$0")"

echo "================================"
echo "       FREEZER BOT v3.0.0"
echo "================================"

echo "[1/4] Instalando requisitos..."
pkg install -y nodejs-lts python ffmpeg

echo "[2/4] Instalando dependencias..."
npm install

echo "[3/4] Comprobando archivos Python..."
python -m py_compile python/main.py python/commands/*.py

echo "[4/4] Iniciando Freezer..."
exec npm start

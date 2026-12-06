
#!/data/data/com.termux/files/usr/bin/bash

set -e

cd "$(dirname "$0")"

echo "================================"
echo "    TAVIK  BOT v$(node -p "require('./package.json').version")"
echo "================================"

echo "[1/4] Comprobando requisitos..."

for cmd in node npm python ffmpeg git; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "Instalando requisitos..."
        pkg install -y nodejs-lts python ffmpeg git
        break
    fi
done

echo "[2/5] Comprobando actualizaciones..."
bash update.sh

echo "[3/5] Comprobando dependencias..."

if [ ! -d node_modules ] || [ ! -f node_modules/.package-lock.json ]; then
    npm install
elif [ package.json -nt node_modules/.package-lock.json ]; then
    npm install
fi

echo "[4/5] Comprobando archivos Python..."

python -m py_compile python/main.py python/commands/*.py

echo "[5/5] Iniciando Bot..."

exec npm start

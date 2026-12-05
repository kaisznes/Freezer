
#!/data/data/com.termux/files/usr/bin/bash

set -e

cd "$(dirname "$0")"

echo "================================"
echo "       FREEZER BOT v3.0.0"
echo "================================"

# 1. Comprobar herramientas
echo "[1/4] Comprobando requisitos..."

for cmd in node npm python ffmpeg; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "Instalando requisitos..."
        pkg install -y nodejs-lts python ffmpeg
        break
    fi
done

# 2. Comprobar dependencias
echo "[2/4] Comprobando dependencias..."

if [ ! -d node_modules ] || [ ! -f node_modules/.package-lock.json ]; then
    npm install
elif [ package.json -nt node_modules/.package-lock.json ]; then
    npm install
fi

# 3. Comprobar Python
echo "[3/4] Comprobando archivos Python..."

python -m py_compile python/main.py python/commands/*.py

# 4. Iniciar
echo "[4/4] Iniciando Freezer..."

exec npm start

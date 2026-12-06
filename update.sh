#!/data/data/com.termux/files/usr/bin/bash

cd "$(dirname "$0")"

echo ""
echo "===== ACTUALIZADOR TAVIK BOT ====="

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo "No se encontró el repositorio Git."
    exit 0
fi

if ! git fetch --quiet origin main; then
    echo "No se pudo consultar GitHub. Se continuará con la versión instalada."
    exit 0
fi

if ! git merge-base --is-ancestor HEAD origin/main; then
    echo "No se puede actualizar automáticamente: las ramas tienen cambios incompatibles."
    exit 0
fi

COUNT=$(git rev-list --count HEAD..origin/main)

if [ "$COUNT" -eq 0 ]; then
    echo "El bot está actualizado."
    exit 0
fi

echo ""
echo " 📣 ¡ACTUALIZACIÓN DISPONIBLE!"
echo "Tavik Bot Tiene una nueva actualización"
echo "Nuevos cambios encontrados: $COUNT"
echo ""
echo "NOVEDADES:"
git log --reverse --pretty=format:'  • %s' HEAD..origin/main
echo ""
echo ""

read -r -p "¿Deseas actualizar A Tavik Bot? [s/n]: " answer

case "$answer" in
    s|S|si|SI|sí|Sí|y|Y)
        ;;
    *)
        echo "Actualización cancelada. Se iniciará la versión actual."
        exit 0
        ;;
esac

if ! git diff --quiet || ! git diff --cached --quiet || [ -n "$(git ls-files --others --exclude-standard)" ]; then
    echo "Hay archivos locales sin guardar."
    echo "No se actualizará para proteger tus modificaciones."
    exit 0
fi

echo ""
echo "Descargando actualización..."

if ! git merge --ff-only origin/main; then
    echo "No se pudo completar la actualización."
    exit 1
fi

echo "Instalando dependencias..."

npm install

echo "Comprobando archivos Python..."
python -m py_compile python/main.py python/commands/*.py

echo ""
echo "¡Tavik Bot actualizado correctamente!"

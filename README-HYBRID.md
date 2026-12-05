# Frezzer Bot — arquitectura híbrida JS + Python

## Requisitos en Termux

```bash
pkg update && pkg upgrade -y
pkg install nodejs-lts python ffmpeg -y
```

## Instalación

Desde la carpeta donde está `package.json`:

```bash
npm install
python -m py_compile python/main.py python/commands/*.py
```

No se necesitan paquetes adicionales de Python en esta fase; `requirements.txt` está vacío de dependencias externas.

## Iniciar

```bash
npm start
```

Node.js sigue siendo el proceso principal porque Baileys administra la conexión de WhatsApp. Los comandos Python se ejecutan como procesos secundarios y se comunican con Node mediante JSON por stdin/stdout.

## Distribución actual

- `index.js`: conexión WhatsApp, eventos, permisos, envío de mensajes, multimedia y lógica que depende de Baileys.
- `python/main.py`: entrada JSON para los comandos Python.
- `python/commands/calc.py`: cálculo aritmético seguro usado por `/calc`.
- `python/commands/menus.py`: generación de `/menu`, `/menuglobal` y categorías (`/stickers`, `/utilidad`, `/relaciones`, `/juegos`, `/grupo`, `/moderacion`).
- `python/commands/minigames.py`: lógica de `/8ball`, `/dado`, `/moneda` y `/elegir`; Node conserva el envío de respuestas por Baileys.
- `vip.js`: conserva autorización y envío de mensajes; delega `/calc` a Python.
- La ayuda detallada `/ayuda` continúa en `help.js` por ahora.

## Comandos que siguen en JavaScript

Los comandos que envían/descargan archivos, procesan imágenes, audio o vídeo, consultan metadatos de grupos o llaman directamente a Baileys deben permanecer en JS. `/stmp4` permanece en JS y ahora intenta convertir el WebP animado directamente con FFmpeg; si el formato no se puede decodificar, usa el primer frame como MP4 estático. Por ejemplo, `/s`, `/s-a`, `/vd`, `/qr` y administración de grupos.

## Añadir comandos Python

Añade una función en `python/commands/` y registra su operación en `python/main.py`. Valida la entrada y devuelve siempre JSON. No imprimas mensajes de depuración en stdout; usa stderr para diagnósticos.

## Akinator

Se eliminó el comando, su flujo de respuestas, el cliente `utils/akinator.js` y sus referencias de ayuda/menús. `/cancel` continúa funcionando para cancelar trabajos reales del bot.

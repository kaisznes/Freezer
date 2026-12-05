#!/usr/bin/env python3
"""Entrada JSON para comandos Python de Frezzer. Una petición por ejecución."""
import json
import sys
from commands.calc import calculate
from commands.menus import get_menu
from commands.minigames import generate


def main():
    try:
        request = json.load(sys.stdin)
        command = request.get("command", "")
        if command == "calc":
            response = {"ok": True, "result": calculate(request.get("expression", ""))}
        elif command == "menu":
            response = {"ok": True, "result": get_menu(request.get("kind", "main"), request.get("category", ""))}
        elif command == "minigame":
            response = {"ok": True, "result": generate(request.get("kind", ""), request)}
        else:
            response = {"ok": False, "error": "Comando Python no registrado"}
    except Exception as exc:
        response = {"ok": False, "error": str(exc)}
    print(json.dumps(response, ensure_ascii=False))


if __name__ == "__main__":
    main()

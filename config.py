"""Los datos propios van en empresa.json (no se sube). Si no está, se usa el ejemplo."""
import json, pathlib

RAIZ = pathlib.Path(__file__).parent
ARCHIVO = RAIZ / "empresa.json"
EMPRESA = json.loads((ARCHIVO if ARCHIVO.exists() else RAIZ / "empresa.ejemplo.json").read_text(encoding="utf-8"))
NOMBRES = EMPRESA["personas"]

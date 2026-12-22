# Gráfico de reuniones

Cada persona deja su celular sobre la mesa y la charla se va convirtiendo en un gráfico: temas, ramas, palabras clave, decisiones y tareas, con quién dijo cada cosa y a qué hora. Al terminar arma un resumen y un acta.

## Cómo funciona
- Los celulares entran escaneando un código y mandan el audio a la computadora.
- El audio se pasa a texto en la computadora, con Whisper.
- Claude ordena lo dicho y escribe los informes.
- Todo queda guardado en la computadora (SQLite). El audio se borra a los 30 días.

## Qué hace falta
- Windows, Python 3.11 con `aiohttp`, `numpy`, `faster-whisper` y `qrcode`
- El modelo `small` de Whisper descargado, y `ffmpeg`
- [Claude Code](https://claude.com/claude-code) instalado y con sesión iniciada
- `cloudflared` en `C:\Tools\cloudflared\` para que entren los celulares

## Usarlo
1. Copie `empresa.ejemplo.json` como `empresa.json` y cargue nombres, temas y datos.
2. Abra `INICIAR.bat`.
3. En la computadora, «Sumar celulares» muestra el código.

El gráfico solo se ve en la computadora. Por internet solo entra la pantalla del celular, con la clave del código.

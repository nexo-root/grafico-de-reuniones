# Mapa del Gráfico de reuniones

Cada vuelta de "avance dormido": leer esto, elegir 2-4 secciones, mejorar los huecos, probar, actualizar acá y anotar en `AVANCE_DORMIDO.md`.
Archivos: `guardian.py` (cuida) · `server.py` (coordina) · `base.py` (SQLite) · `oido.py` (audio y Whisper) · `cerebro.py` (Claude) · `static/liquido.js` (motor) · `static/mapa.js` (compu) · `static/cel.js` (celular) · `empresa.json` (temas y precios).

| Sección | Tiene | Huecos |
|---|---|---|
| 1. Celulares | 4 de 4, pausa, gota que se llena, fondo negro al grabar, reenvío tras corte, micrófono que se recupera solo | Prueba con iPhone y Android reales; batería en 3 h |
| 2. Quién habla | Compara volumen contra el ruido de cada micrófono | Voces reales en una mesa; dos hablando a la vez |
| 3. Pasar a texto | Whisper small en la placa, pasa al procesador si falla, cola en disco | Probar un modelo más grande si la placa alcanza |
| 4. Claude en vivo | Temas nuevos, ramas, palabras clave, importancia, ideas, uniones, alertas, espera creciente si falla | Cuánto consume del plan una reunión larga real |
| 5. Gráfico | Fluido real, gotas que crecen comparándose, calor, arrastrar, zoom, repetir la reunión | Unir dos ramas a mano |
| 6. Informes | Por tema, por rama, por palabra, imprimir, acta PDF, preguntarle a Claude, escuchar cada frase | Informe comparando meses |
| 7. Resistencia | Guardián, retoma tras caída, enlace probado desde internet, PC despierta, audio comprimido, 5 h probadas | Reinicio completo de la PC en plena reunión; enlace fijo |
| 8. Seguridad | Clave en el QR, gráfico solo en esta PC, sin herramientas para Claude, audio se borra a los 30 días | Clave nueva por reunión |
| 9. Datos de la empresa | `empresa.json` y notas de Obsidian | Precios al día; estado de Paraguay, Brasil y China |

Probar sin tocar datos reales: `MESA_DATOS`, `MESA_PUERTO`, `MESA_SIN_TUNEL`.

## Acomodo del gráfico (liquido.js)
- Regla: ninguna bola toca otra, ninguna unión toca una bola ajena ni otra unión. La controla `libre_()`; todo movimiento de `juntar()` se acepta solo si sigue cumpliendo.
- `repartir()` da un reparto inicial válido, `juntar()` lo compacta, `hueco()` ubica una rama nueva sin mover el resto, `anchar()` engorda cada unión hasta donde entra.
- Si se cambian tamaños o márgenes, volver a medir cruces con las bolas en movimiento.

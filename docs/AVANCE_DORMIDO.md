# Avance dormido · Gráfico de reuniones

Protocolo: cuando se pide "avance dormido", se busca y se mejora solo, por secciones de `MAPA.md`, se prueba y se anota acá. No se publica nada, no se escribe a nadie y no se gastan créditos.

---

## Vuelta 1 · 22/12/2026

**Qué cambió**
- El gráfico es tinta: todo sale del punto naranja, los temas crecen según cuánto se habla y se ponen naranjas mientras se habla de ellos.
- Claude crea temas y ramas nuevas, y saca palabras clave.
- Al entrar a un tema: gráfico propio e informe escrito por Claude.
- Línea de tiempo para volver a ver la reunión, pausa, escuchar cada frase, preguntarle a Claude.
- Base de datos, guardián y reenvío desde los celulares.

**Qué se probó**
- Servidor muerto en plena charla y un celular 12 s sin señal: 18 de 18 frases, sin repetir.
- 5 horas de audio de 4 celulares: memoria estable en 2 MB, 209 MB de disco.
- 5.000 frases en pantalla: 120 cuadros por segundo.
- Llamada que corta el micrófono: se prende solo.

**Fallas que aparecieron probando y se arreglaron**
- Al reiniciar se perdían las frases del momento de la caída.
- Tras una llamada, el celular mandaba silencio sin avisar.
- Con muchas horas, todos los temas quedaban del mismo tamaño.
- Cloudflare a veces entrega un enlace muerto y el código QR no servía. Ahora se prueba desde internet antes de mostrarlo (tarda cerca de un minuto y medio) y, si muere, se pide otro solo.

**Sin probar:** voces reales, celulares reales, una mesa de verdad.

### Para la próxima vuelta
- Enlace fijo: hoy cambia cada vez que se abre el programa, y si se corta en plena reunión hay que volver a escanear.
- Lo que falle en la primera prueba real. Mirar `data/mesa.log`.
- Clave nueva por reunión.
- Medir cuánto usa del plan de Claude una hora de charla.

"""Junta el audio de los celulares, decide quién habla (el micrófono donde se oye más fuerte respecto
de su propio ruido) y lo pasa a texto con Whisper en esta PC. Todo queda en disco antes de procesarse."""
import collections, logging, os, pathlib, queue, subprocess, threading, time
import numpy as np

log = logging.getLogger("mesa")
SR, PASO = 16000, 1600            # 100 ms
UMBRAL_DB = 9.0                   # cuánto sobre el ruido para contar como voz
ESPERA = 25                       # segundos que se espera a un celular que perdió señal
TRAMO_ARCHIVO = 600               # un archivo de audio cada 10 minutos
BASURA = ("amara.org", "subtítulos", "suscríbete", "gracias por ver", "¡suscri")
OCULTO = 0x08000000 if os.name == "nt" else 0


class Oido:
    def __init__(self, carpeta, t0, al_texto, vocabulario):
        self.carpeta, self.t0, self.al_texto, self.vocabulario = pathlib.Path(carpeta), t0, al_texto, vocabulario
        self.espera = self.carpeta / "cola"
        self.marca = self.carpeta / "procesado.txt"     # hasta qué segundo ya se escuchó: evita repetir o perder frases en un corte
        retoma = self.marca.exists()
        if retoma:
            self.t0 = float(self.marca.read_text())
        self.espera.mkdir(parents=True, exist_ok=True)
        self.marcos = collections.defaultdict(dict)   # casilla -> {quien: int16}
        self.niveles = collections.defaultdict(lambda: collections.deque(maxlen=900))
        self.arch, self.ultimo, self.visto, self.nivel = {}, {}, {}, {}
        self.sig, self.gracia, self.tramo, self.silencio, self.anotado = 0, time.time() + 6 if retoma else 0, [], 0, 0
        self.cola = queue.Queue()
        for f in sorted(self.espera.glob("*.npy")):   # lo que quedó sin pasar a texto en un corte
            self.cola.put(f)
        self.hilo = threading.Thread(target=self._transcribir, daemon=True)
        self.hilo.start()

    def entra(self, quien, t, pcm, ahora):
        k = int(round((t - self.t0) * 10))
        if k < self.sig:
            return
        if ahora - self.visto.get(quien, ahora) > 5:  # volvió la señal: dar tiempo a los otros
            self.gracia = ahora + 3
        self.marcos[k][quien] = pcm
        self.visto[quien], self.ultimo[quien] = ahora, max(k, self.ultimo.get(quien, 0))
        self.nivel[quien] = float(np.sqrt(np.mean(pcm.astype(np.float32) ** 2)))
        a = self.arch.get(quien)
        if not a or t - a["t"] > TRAMO_ARCHIVO or k - a["k"] > 20:
            if a:
                a["f"].close()
                comprimir(a["ruta"])
            ruta = self.carpeta / f"{quien}-{int(t * 1000)}.pcm"
            a = self.arch[quien] = {"f": open(ruta, "ab", buffering=0), "ruta": ruta, "t": t, "k": k - 1}
        if k > a["k"]:                                # lo repetido tras un corte no se escribe dos veces
            a["k"] = k
            a["f"].write(pcm.tobytes())

    def avanzar(self, ahora):
        if ahora < self.gracia:
            return
        vivos = [self.ultimo[q] for q, v in self.visto.items() if ahora - v < ESPERA]
        if not vivos:                                 # sin señal de nadie: se espera, no se pierde
            if self.tramo:
                self._cerrar(self.tramo)
                self.tramo, self.silencio = [], 0
            return
        hasta = min(int((ahora - self.t0) * 10) - 15, min(vivos) + 1)
        if hasta - self.sig > 600 and not self.marcos:
            self.sig = hasta
        for _ in range(min(600, max(0, hasta - self.sig))):
            self._casilla(self.sig, self.marcos.pop(self.sig, {}))
            self.sig += 1
        libre = self.sig - len(self.tramo)
        if libre - self.anotado >= 10:
            self.anotado = libre
            self.marca.write_text(f"{self.t0 + libre / 10:.1f}")

    def _casilla(self, k, m):
        snr = {}
        for q, a in m.items():
            db = 20 * np.log10(np.sqrt(np.mean(a.astype(np.float32) ** 2)) + 1.0)
            h = self.niveles[q]
            h.append(db)
            piso = np.percentile(h, 10) if len(h) > 15 else min(h)
            snr[q] = db - max(piso, 18.0)
        dueno = max(snr, key=snr.get) if snr and max(snr.values()) > UMBRAL_DB else None
        if dueno:
            self.silencio = 0
        elif self.tramo:
            self.silencio += 1
        else:
            return
        self.tramo.append((k, dueno, m))
        voces = [d for _, d, _ in self.tramo if d]
        cambio = len(voces) > 16 and len(set(voces[-8:])) == 1 and collections.Counter(voces[:-8]).most_common(1)[0][0] != voces[-1]
        if cambio:
            corte = max((i for i, x in enumerate(self.tramo) if x[1] and x[1] != voces[-1]), default=-1) + 1
            self._cerrar(self.tramo[:corte])
            self.tramo = self.tramo[corte:]
        elif self.silencio >= 8 or len(self.tramo) >= 150:
            self._cerrar(self.tramo)
            self.tramo, self.silencio = [], 0

    def _cerrar(self, tramo):
        voces = [d for _, d, _ in tramo if d]
        if len(voces) < 4:                            # menos de 0,4 s de voz: ruido
            return
        quien = collections.Counter(voces).most_common(1)[0][0]
        f = self.espera / f"{int((self.t0 + tramo[0][0] / 10) * 1000)}_{quien}.npy"
        np.save(f, np.concatenate([m.get(quien, np.zeros(PASO, np.int16)) for _, _, m in tramo]))
        self.cola.put(f)

    def terminar(self):
        for k in sorted(self.marcos):
            self._casilla(k, self.marcos[k])
        self.marcos.clear()
        if self.tramo:
            self._cerrar(self.tramo)
            self.tramo = []
        self.cola.put(None)
        self.hilo.join(timeout=1800)
        for a in self.arch.values():
            a["f"].close()
            comprimir(a["ruta"])

    def _transcribir(self):
        while (f := self.cola.get()) is not None:
            try:
                t, quien = f.stem.split("_")
                texto = a_texto(np.load(f), self.vocabulario)
                if len(texto) > 2 and not any(b in texto.lower() for b in BASURA):
                    self.al_texto(int(t) / 1000, quien, texto)
                f.unlink(missing_ok=True)
            except Exception:
                log.exception("no se pudo pasar a texto %s", f)
                f.rename(f.with_suffix(".error")) if f.exists() else None


def comprimir(ruta):
    """El audio crudo pesa 10 veces más; se comprime aparte y con prioridad baja."""
    def f():
        ogg = ruta.with_suffix(".ogg")
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", str(ruta),
                            "-c:a", "libopus", "-b:a", "24k", str(ogg)], creationflags=OCULTO | 0x4000 if os.name == "nt" else 0)
        if r.returncode == 0 and ogg.exists():
            ruta.unlink(missing_ok=True)
    threading.Thread(target=f, daemon=True).start()


def escuchar(carpeta, quien, t, dura):
    """El pedacito de audio donde se dijo una frase, en WAV."""
    hallado = None
    for f in pathlib.Path(carpeta).glob(f"{quien}-*.*"):
        ini = int(f.stem.rsplit("-", 1)[1]) / 1000
        if f.suffix in (".pcm", ".ogg") and ini <= t + .5 and (not hallado or ini > hallado[0] or f.suffix == ".pcm" and ini == hallado[0]):
            hallado = (ini, f)
    if not hallado or t - hallado[0] > TRAMO_ARCHIVO + 60:
        return None
    ini, f = hallado
    entrada = ["-f", "s16le", "-ar", str(SR), "-ac", "1"] if f.suffix == ".pcm" else []
    r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0, t - ini - .2):.2f}", *entrada, "-i", str(f), "-t", f"{dura:.1f}",
                        "-af", "loudnorm=I=-18", "-ar", "24000", "-f", "wav", "-"], capture_output=True, creationflags=OCULTO, timeout=20)
    return r.stdout if r.returncode == 0 and len(r.stdout) > 1000 else None


_modelo, _donde, _candado = None, None, threading.Lock()


def _cargar(donde):
    from faster_whisper import WhisperModel
    m = WhisperModel("small", device=donde, compute_type="int8_float16" if donde == "cuda" else "int8", local_files_only=True)
    list(m.transcribe(np.zeros(SR, np.float32), language="es")[0])
    return m


def modelo(forzar_cpu=False):
    global _modelo, _donde
    with _candado:
        if _modelo is None or forzar_cpu and _donde == "cuda":
            _modelo = None
            d = os.path.expandvars(r"%LOCALAPPDATA%\Programs\Ollama\lib\ollama\cuda_v12")
            if os.path.isdir(d) and d not in os.environ["PATH"]:
                os.add_dll_directory(d)
                os.environ["PATH"] = d + os.pathsep + os.environ["PATH"]
            for donde in (["cpu"] if forzar_cpu else ["cuda", "cpu"]):
                try:
                    _modelo, _donde = _cargar(donde), donde
                    log.info("Whisper en %s", donde)
                    break
                except Exception as e:
                    log.warning("Whisper no anda en %s: %s", donde, e)
            if _modelo is None:
                raise RuntimeError("Whisper no arranca")
    return _modelo


def a_texto(audio, vocabulario):
    for cpu in (False, True):                         # si la placa se queda sin memoria, sigue el procesador
        try:
            partes, _ = modelo(cpu).transcribe(audio.astype(np.float32) / 32768, language="es", beam_size=2, initial_prompt=vocabulario,
                                               vad_filter=True, condition_on_previous_text=False)
            return " ".join(p.text.strip() for p in partes if p.no_speech_prob < 0.6).strip()
        except Exception:
            if cpu:
                raise
            log.exception("falló la placa, paso al procesador")

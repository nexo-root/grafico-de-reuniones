"""Gráfico de reuniones · Mas y Cía. Lo levanta y lo cuida guardian.py (INICIAR.bat).
El gráfico (/) solo responde en esta PC; los celulares entran por /cel con la clave del QR."""
import asyncio, ctypes, html, io, json, logging, logging.handlers, os, pathlib, re, secrets, shutil, struct, subprocess, time
import numpy as np
from aiohttp import web, WSMsgType
import cerebro
import oido as mod_oido
from base import Base
from oido import Oido, PASO, modelo

RAIZ = pathlib.Path(__file__).parent
DATA = pathlib.Path(os.environ.get("MESA_DATOS") or RAIZ / "data")
REUNIONES = DATA / "reuniones"
PUERTO = int(os.environ.get("MESA_PUERTO", 8765))
from config import NOMBRES
CADA = 30          # segundos entre tandas para Claude
TANDA = 45         # líneas por tanda
DIAS_AUDIO = 30
REUNIONES.mkdir(parents=True, exist_ok=True)
log = logging.getLogger("mesa")
log.setLevel(logging.INFO)
for h in (logging.handlers.RotatingFileHandler(DATA / "mesa.log", maxBytes=2_000_000, backupCount=3, encoding="utf-8"), logging.StreamHandler()):
    h.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    log.addHandler(h)
f_clave = DATA / "clave.txt"
if not f_clave.exists():
    f_clave.write_text(secrets.token_urlsafe(9))
CLAVE = f_clave.read_text().strip()
_tareas = set()


def lanzar(coro):
    """Una tarea de fondo que, si falla, lo deja escrito y no voltea nada."""
    async def f():
        try:
            await coro
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("falló una tarea")
    t = asyncio.ensure_future(f())
    _tareas.add(t)
    t.add_done_callback(_tareas.discard)
    return t


def despierta(si):
    """Que Windows no duerma la PC durante la reunión."""
    if os.name == "nt":
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | (0x1 | 0x2 if si else 0))


class Mesa:
    def __init__(self):
        self.b = Base(DATA / "mesa.db")
        self.b.fijas = cerebro.EMPRESA.get("areas") or []
        self.b.sembrar(cerebro.EMPRESA["temas"])
        self.cels, self.pcs = {}, set()
        self.listos, self.fin = set(), set()
        self.estado = "espera"      # espera | grabando | pausa | cerrando | revision
        self.aviso, self.r, self.oido = "", None, None
        self.candado = asyncio.Lock()
        self.fallas, self.proximo, self.trabada = 0, 0, 0
        self.haciendo = set()
        self.calientes = {}         # tema -> cuándo se nombró
        self.bucle = asyncio.get_running_loop()
        r = self.b.reunion("1")
        if r and r["estado"] in ("grabando", "pausa", "cerrando"):
            ult = self.b.q("select max(t) t from lineas where reunion=?", r["id"])[0]["t"] or r["inicio"]
            self.r = r
            self.abrir_oido(time.time())
            if r["estado"] != "cerrando" and time.time() - ult < 3 * 3600:
                self.estado = r["estado"]
                log.info("retomo la reunión %s", r["id"])
            else:
                self.estado = "grabando"
                lanzar(self.cerrar(ult))
        elif r and time.time() - (r["fin"] or 0) < 6 * 3600:
            self.r, self.estado = r, "revision"

    @property
    def url(self):
        try:
            return (DATA / "url.txt").read_text().strip() or f"http://localhost:{PUERTO}"
        except OSError:
            return f"http://localhost:{PUERTO}"

    # ---------- lo que ven las pantallas ----------
    def vista(self):
        r, ahora = self.r or {}, time.time()
        cola = self.oido.cola.qsize() if self.oido else 0
        falta = self.b.q("select count(*) c from lineas where pensada=0")[0]["c"]
        return {"estado": self.estado, "conectados": sorted(self.cels), "listos": sorted(self.listos), "fin": sorted(self.fin),
                "presentes": r.get("presentes") or [], "inicio": r.get("inicio"), "id": r.get("id"), "resumen": r.get("resumen"),
                "confirmas": r.get("confirmas") or {}, "aviso": self.aviso, "ahora": ahora, "demo": bool(os.environ.get("MESA_DEMO")),
                "alertas": self.b.q("select t,texto from alertas where reunion=? order by id desc limit 4", r.get("id"))[::-1],
                "pendientes": self.b.q("select id,titulo,dueno,fecha from nodos where tipo='tarea' and hecha=0 order by id desc limit 12"),
                "salud": {"cola": cola, "falta": falta, "fallas": self.fallas, "proximo": self.proximo,
                          "disco": shutil.disk_usage(DATA).free // 2**30,
                          "sin_senal": [q for q in r.get("presentes") or [] if self.oido and self.estado == "grabando"
                                        and ahora - max(self.oido.visto.get(q, 0), r["inicio"] + 6, getattr(self, "desde", 0)) > 6]}}

    async def mandar(self, ws, msg):
        try:
            await asyncio.wait_for(ws.send_json(msg), 5)
        except Exception:                             # un celular lento no frena a los demás
            await asyncio.gather(ws.close(), return_exceptions=True)

    async def a_todos(self, msg, solo_pc=False):
        await asyncio.gather(*(self.mandar(w, msg) for w in list(self.pcs) + ([] if solo_pc else list(self.cels.values()))))

    async def cambio(self):
        await self.a_todos({"tipo": "estado", **self.vista()})

    async def todo_pc(self):
        await self.a_todos({"tipo": "mapa", "mapa": self.b.mapa()}, solo_pc=True)

    def guardar_r(self):
        self.r["estado"] = self.estado
        self.b.guardar_reunion(self.r)

    # ---------- reunión ----------
    def abrir_oido(self, t0):
        self.desde = t0
        self.oido = Oido(REUNIONES / self.r["id"], t0, lambda *x: self.bucle.call_soon_threadsafe(self.texto, *x),
                         cerebro.EMPRESA["vocabulario"] + " " + ", ".join(t["nombre"] for t in self.b.temas() if t["origen"] == "charla")[-200:])
        despierta(True)

    async def empezar(self):
        if self.estado not in ("espera", "revision") or not self.listos:
            return
        t0 = time.time() + 3
        ident = time.strftime("%Y-%m-%d_%H%M%S")
        (REUNIONES / ident).mkdir(parents=True, exist_ok=True)
        self.r = {"id": ident, "inicio": t0, "fin": None, "presentes": sorted(self.listos), "resumen": None, "confirmas": {}}
        self.estado, self.fin, self.aviso, self.calientes = "grabando", set(), "", {}
        self.guardar_r()
        self.abrir_oido(t0)
        log.info("empieza %s con %s", ident, self.r["presentes"])
        await self.a_todos({"tipo": "empieza", "id": ident})
        await self.cambio()

    async def pausar(self):
        if self.estado not in ("grabando", "pausa"):
            return
        self.estado = "pausa" if self.estado == "grabando" else "grabando"
        self.desde = time.time()
        self.guardar_r()
        await self.cambio()

    def texto(self, t, quien, texto):
        ident = self.b.x("insert into lineas(reunion,t,quien,texto) values(?,?,?,?)", self.r["id"], t, quien, texto)
        temas = cerebro.temas_en(texto, self.b.temas())
        for x in temas:
            self.calientes[x] = time.time()
        lanzar(self.a_todos({"tipo": "lineas", "lineas": self.b.lineas("id=?", ident), "toca": temas}))

    def para_claude(self, ls, con_dia=False):
        return [{"id": l["id"], "hora": time.strftime("%d/%m/%Y %H:%M:%S" if con_dia else "%H:%M:%S", time.localtime(l["t"])),
                 "quien": NOMBRES.get(l["quien"], l["quien"]), "texto": l["texto"]} for l in ls]

    async def pensar(self):
        """Manda una tanda a Claude. Si falla, espera cada vez más y reintenta: nada se pierde."""
        async with self.candado:
            pend = self.b.lineas("pensada=0")
            if not pend:
                return False
            ls = [l for l in pend if l["reunion"] == pend[0]["reunion"]][:TANDA if self.trabada < 2 else 8]
            self.aviso = "Claude está ordenando..."
            await self.cambio()
            try:
                self.b.aplicar(ls[0]["reunion"], await cerebro.vivo(self.b, ls, None, self.para_claude), ls)
                self.fallas = self.trabada = self.proximo = 0
                bien = True
            except Exception as e:
                bien = False
                self.fallas += 1
                self.proximo = time.time() + min(300, 15 * 2 ** min(self.fallas, 5))
                if not isinstance(e, RuntimeError):   # contestó algo inservible: achicar la tanda y, si sigue, dejarla pasar
                    self.trabada += 1
                    if self.trabada >= 4:
                        self.b.c.executemany("update lineas set pensada=1 where id=?", [(l["id"],) for l in ls])
                        self.trabada = 0
                log.warning("Claude falló (%s): %s", self.fallas, repr(e)[:300])
            self.aviso = ""
            await self.a_todos({"tipo": "lineas", "lineas": self.b.lineas("id between ? and ?", ls[0]["id"], ls[-1]["id"])})
            await self.todo_pc()
            await self.cambio()
            return bien

    async def cerrar(self, fin=None):
        if self.estado not in ("grabando", "pausa"):
            return
        self.estado, self.aviso = "cerrando", "Pasando a texto lo último..."
        self.r["fin"] = fin or time.time()
        self.guardar_r()
        await self.cambio()
        oido, self.oido = self.oido, None
        await asyncio.to_thread(oido.terminar)
        await asyncio.sleep(0.3)
        await self.resumir()

    async def resumir(self):
        self.estado, self.listos, self.fin = "cerrando", set(), set()
        for _ in range(400):
            if not self.b.q("select 1 from lineas where pensada=0 limit 1"):
                break
            if not await self.pensar() and self.fallas >= 3:
                break
        self.aviso = "Claude está armando el resumen..."
        await self.cambio()
        ls = self.b.lineas("reunion=?", self.r["id"])
        try:
            if not ls:
                raise RuntimeError("no se escuchó nada")
            self.r["resumen"] = await cerebro.cierre(self.b, ls, self.para_claude)
        except Exception as e:
            log.exception("sin resumen")
            self.r["resumen"] = {"titulo": "Reunión sin resumen", "falta": True,
                                 "resumen": f"No se pudo armar el resumen ({str(e)[:120]}). La charla quedó guardada y se puede pedir de nuevo desde la compu."}
        self.estado, self.aviso = "revision", ""
        self.guardar_r()
        self.acta_pdf()
        despierta(False)
        await self.cambio()

    async def informe(self, ws, ident, nuevo=False):
        tema = next((t for t in self.b.temas() if t["id"] == ident), None)
        if not tema:
            return
        hasta = self.b.q("select max(id) m from lineas where tema=? and relevante=1", ident)[0]["m"]
        g = self.b.q("select * from informes where tema=?", ident)
        if g:
            await self.mandar(ws, {"tipo": "informe", "tema": ident, "informe": json.loads(g[0]["texto"]), "t": g[0]["t"], "viejo": g[0]["hasta"] != hasta})
        if not hasta or g and g[0]["hasta"] == hasta and not nuevo or ident in self.haciendo:
            return
        self.haciendo.add(ident)
        try:
            d = await cerebro.informe(self.b, tema, self.para_claude)
            self.b.x("insert or replace into informes values(?,?,?,?)", ident, hasta, time.time(), json.dumps(d, ensure_ascii=False))
            await self.a_todos({"tipo": "informe", "tema": ident, "informe": d, "t": time.time(), "viejo": False}, solo_pc=True)
        except Exception as e:
            log.warning("informe %s: %r", ident, e)
            await self.mandar(ws, {"tipo": "informe", "tema": ident, "error": "Claude no pudo armarlo ahora. Pruebe en un rato."})
        finally:
            self.haciendo.discard(ident)

    async def preguntar(self, ws, q):
        try:
            d = await cerebro.preguntar(self.b, q, self.para_claude)
        except Exception as e:
            log.warning("pregunta: %r", e)
            d = {"respuesta": "Claude no pudo contestar ahora. Pruebe en un rato.", "lineas": []}
        await self.mandar(ws, {"tipo": "respuesta", "pregunta": q, **d})

    def acta_pdf(self):
        d = REUNIONES / self.r["id"]
        d.mkdir(parents=True, exist_ok=True)
        (d / "acta.html").write_text(acta_html(self.r, self.b.lineas("reunion=? and relevante=1", self.r["id"])), encoding="utf-8")
        chrome = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
        if os.path.exists(chrome):
            subprocess.Popen([chrome, "--headless=new", "--no-pdf-header-footer", f"--print-to-pdf={d / 'acta.pdf'}",
                              f"--user-data-dir={DATA / 'chrome-pdf'}", (d / "acta.html").as_uri()], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


e = lambda s: html.escape(str(s or ""))
hms = lambda t: time.strftime("%H:%M:%S", time.localtime(t))
PAPEL = """<!doctype html><meta charset="utf-8"><title>%s</title><style>body{font:15pt/1.6 Arial,sans-serif;color:#111;max-width:860px;margin:24px auto;padding:0 20px}
h1{font-size:28pt;line-height:1.2;border-bottom:4px solid #ff6a13;padding-bottom:8px}h2{font-size:19pt;margin-top:30px}li{margin:8px 0}p span{color:#777;font-size:11.5pt}p{margin:8px 0}@media print{body{font-size:13pt}}</style>"""


def lista(t, xs):
    xs = list(xs)
    return f"<h2>{t}</h2><ul>{''.join(f'<li>{x}</li>' for x in xs)}</ul>" if xs else ""


def dichos(ls, dia=False):
    f = "%d/%m/%Y %H:%M:%S" if dia else "%H:%M:%S"
    return "".join(f"<p><span>{time.strftime(f, time.localtime(l['t']))}</span> <b>{e(NOMBRES.get(l['quien']))}:</b> {e(l['texto'])}</p>" for l in ls)


def acta_html(r, ls):
    s, fecha = r.get("resumen") or {}, time.strftime("%d/%m/%Y", time.localtime(r["inicio"]))
    ideas = [f"<b>[{e(i.get('semaforo'))}] {e(i.get('titulo'))}</b>. {e(i.get('por_que'))}" for i in s.get("ideas") or []]
    tareas = [f"{e(t.get('titulo'))} · {e(t.get('dueno') or 'sin dueño')} · {e(t.get('fecha') or 'sin fecha')}" for t in s.get("tareas") or []]
    conf = [f"{NOMBRES[q]}: {e(c['texto']) if c.get('texto') else 'confirma'} ({hms(c['t'])})" for q, c in (r.get("confirmas") or {}).items()]
    return (PAPEL % f"Acta {fecha}" + f"<h1>Mas y Cía. · {e(s.get('titulo') or 'Acta de reunión')}</h1>"
            f"<p>{fecha}, de {hms(r['inicio'])} a {hms(r['fin'] or time.time())}. Presentes: {', '.join(NOMBRES[q] for q in r['presentes'])}.</p>"
            f"<p>{e(s.get('resumen'))}</p>" + lista("Ideas, de la que más conviene a la que menos", ideas)
            + lista("Decisiones", map(e, s.get("decisiones") or [])) + lista("Tareas", tareas) + lista("Sin resolver", map(e, s.get("sin_resolver") or []))
            + lista("Para la próxima", map(e, s.get("proxima") or [])) + lista("Confirmaciones", conf) + "<h2>La charla</h2>" + dichos(ls))


# ---------- acceso ----------
def es_local(req):
    """Solo esta PC: sin pasar por el túnel y con nombre local (frena páginas ajenas y DNS rebinding)."""
    ok = req.headers.get("Host", "") in (f"localhost:{PUERTO}", f"127.0.0.1:{PUERTO}")
    origen = req.headers.get("Origin")
    return ok and "Cf-Connecting-Ip" not in req.headers and (not origen or origen == f"http://{req.headers['Host']}")


@web.middleware
async def seguro(req, handler):
    abierto = req.path in ("/cel", "/ws") or req.path.startswith("/s/")
    if not abierto and not es_local(req):
        raise web.HTTPForbidden()
    try:
        res = await handler(req)
    except web.HTTPException:
        raise
    except Exception:
        log.exception("error en %s", req.path)
        raise web.HTTPInternalServerError(text="Algo falló. Quedó anotado.")
    if not res.prepared:
        res.headers.update({"X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store",
                            "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; script-src 'self' blob:; worker-src 'self' blob:"})
    return res


def pagina(nombre):
    async def f(req):
        return web.FileResponse(RAIZ / "static" / nombre)
    return f


def leer_msg(msg):
    try:
        d = json.loads(msg.data)
        return d if isinstance(d, dict) else {}
    except ValueError:
        return {}


async def ws_cel(req):
    if not secrets.compare_digest(req.query.get("k", "").encode(), CLAVE.encode()):
        raise web.HTTPForbidden()
    quien = req.query.get("quien")
    if quien not in NOMBRES:
        raise web.HTTPBadRequest()
    m: Mesa = req.app["mesa"]
    ws = web.WebSocketResponse(heartbeat=20, max_msg_size=2**16)
    await ws.prepare(req)
    viejo, m.cels[quien] = m.cels.get(quien), ws
    if viejo and req.query.get("d") != getattr(viejo, "aparato", None):
        await m.mandar(viejo, {"tipo": "reemplazado"})
    if viejo:
        lanzar(viejo.close())
    ws.aparato = req.query.get("d")
    await m.mandar(ws, {"tipo": "empieza", "id": (m.r or {}).get("id")})
    if m.r:
        await m.mandar(ws, {"tipo": "lineas", "lineas": m.b.lineas("id in (select id from lineas where reunion=? order by id desc limit 60)", m.r["id"])})
    await m.cambio()
    try:
        async for msg in ws:
            if msg.type == WSMsgType.BINARY and len(msg.data) == 8 + PASO * 2:
                if m.estado == "grabando" and m.oido and m.cels.get(quien) is ws:
                    t, ahora = struct.unpack("<d", msg.data[:8])[0], time.time()
                    if -400 < t - ahora < 5:
                        m.oido.entra(quien, t, np.frombuffer(msg.data[8:], np.int16), ahora)
            elif msg.type == WSMsgType.TEXT:
                d = leer_msg(msg)
                a = d.get("accion")
                if a == "hora":
                    await m.mandar(ws, {"tipo": "hora", "c": d.get("c"), "s": time.time()})
                elif a == "listo" and m.estado in ("espera", "revision"):
                    m.listos.symmetric_difference_update({quien})
                    await m.cambio()
                    if len(m.listos) == len(NOMBRES):
                        await m.empezar()
                elif a == "pausa":
                    await m.pausar()
                elif a == "terminar" and m.estado in ("grabando", "pausa"):
                    m.fin.symmetric_difference_update({quien})
                    await m.cambio()
                    if set(m.r["presentes"]) <= m.fin:
                        lanzar(m.cerrar())
                elif a == "confirmar" and m.estado == "revision" and m.r:
                    m.r["confirmas"][quien] = {"t": time.time(), "texto": str(d.get("texto", ""))[:600]}
                    m.guardar_r()
                    m.acta_pdf()
                    await m.cambio()
    finally:
        if m.cels.get(quien) is ws:
            del m.cels[quien]
            if m.estado in ("espera", "revision"):
                m.listos.discard(quien)
            lanzar(m.cambio())
    return ws


async def accion_pc(m, ws, d):
    a, b = d.get("accion"), m.b
    if a == "empezar":
        await m.empezar()
    elif a == "pausa":
        await m.pausar()
    elif a == "terminar":
        lanzar(m.cerrar())
    elif a == "resumir" and m.estado == "revision":
        lanzar(m.resumir())
    elif a == "informe":
        lanzar(m.informe(ws, str(d["tema"]), bool(d.get("nuevo"))))
    elif a == "preguntar" and str(d.get("q", "")).strip():
        lanzar(m.preguntar(ws, str(d["q"])[:400]))
    elif a == "mover":
        b.x("insert or replace into pos values(?,?,?)", str(d["id"])[:80], float(d["x"]), float(d["y"]))
    elif a == "soltar":
        b.x("delete from pos where id=?", str(d["id"]))
    else:
        if a == "unir":
            b.unir(d["de"], d["a"], "a mano")
        elif a == "desunir":
            b.x("delete from enlaces where a=? and b=?", *sorted((int(d["de"]), int(d["a"]))))
        elif a == "hecha":
            b.x("update nodos set hecha=? where id=?", int(bool(d.get("v"))), int(d["id"]))
        elif a == "borrar":
            i = int(d["id"])
            b.x("delete from nodos where id=?", i)
            b.x("delete from citas where nodo=?", i)
            b.x("delete from enlaces where a=? or b=?", i, i)
        elif a == "nombre" and str(d.get("nombre", "")).strip():
            b.x("update temas set nombre=? where id=? and origen='charla'", str(d["nombre"]).strip()[:32], str(d["id"]))
        elif a == "pasar" and d.get("a") != d.get("id") and any(t["id"] == d.get("a") for t in b.temas()):
            for tabla in ("lineas", "nodos"):
                b.x(f"update {tabla} set tema=? where tema=?", str(d["a"]), str(d["id"]))
            b.x("delete from temas where id=? and origen='charla'", str(d["id"]))
            await m.a_todos({"tipo": "lineas", "lineas": b.lineas("tema=?", str(d["a"]))}, solo_pc=True)
        await m.todo_pc()
        await m.cambio()


async def ws_pc(req):
    m: Mesa = req.app["mesa"]
    ws = web.WebSocketResponse(heartbeat=20, max_msg_size=2**16)
    await ws.prepare(req)
    await m.mandar(ws, {"tipo": "inicio", "nombres": NOMBRES, "mapa": m.b.mapa(), "lineas": m.b.lineas(), **{"estado": m.vista()},
                        "reuniones": m.b.q("select id,inicio,fin,json_extract(resumen,'$.titulo') titulo from reuniones order by inicio desc")})
    m.pcs.add(ws)
    try:
        async for msg in ws:
            if msg.type == WSMsgType.TEXT:
                try:
                    await accion_pc(m, ws, leer_msg(msg))
                except (KeyError, ValueError, TypeError) as x:
                    log.warning("pedido raro: %r", x)
    finally:
        m.pcs.discard(ws)
    return ws


async def acta(req):
    b = req.app["mesa"].b
    r = b.reunion("id=?", req.match_info["id"])
    if not r:
        raise web.HTTPNotFound()
    return web.Response(text=acta_html(r, b.lineas("reunion=? and relevante=1", r["id"])), content_type="text/html")


async def informe_papel(req):
    b = req.app["mesa"].b
    t = next((t for t in b.temas() if t["id"] == req.match_info["id"]), None)
    if not t:
        raise web.HTTPNotFound()
    g = b.q("select * from informes where tema=?", t["id"])
    i = json.loads(g[0]["texto"]) if g else {}
    ns = [n for n in b.nodos() if n["tema"] == t["id"]]
    por = lambda tipo, nombre: lista(nombre, [f"<b>{e(n['titulo'])}</b>. {e(n['detalle'])}" + (f" ({e(n['dueno'])})" if n["dueno"] else "") for n in ns if n["tipo"] == tipo])
    return web.Response(content_type="text/html", text=PAPEL % e(t["nombre"]) + f"<h1>Mas y Cía. · {e(t['nombre'])}</h1><p>Informe al {time.strftime('%d/%m/%Y %H:%M')}</p><p>{e(i.get('estado'))}</p>"
                        + lista("Lo más importante", map(e, i.get("puntos") or [])) + por("decision", "Decisiones") + por("tarea", "Tareas") + por("propuesta", "Propuestas")
                        + por("desacuerdo", "Desacuerdos") + por("duda", "Dudas") + por("idea", "Ideas") + lista("Falta definir", map(e, i.get("falta") or []))
                        + lista("Datos cargados", map(e, t["datos"])) + "<h2>Lo que se dijo</h2>" + dichos(b.lineas("tema=? and relevante=1", t["id"]), True))


async def audio(req):
    b = req.app["mesa"].b
    ls = b.lineas("id=?", int(req.match_info["id"]))
    if not ls:
        raise web.HTTPNotFound()
    l = ls[0]
    a = req.app["mesa"].oido and req.app["mesa"].oido.arch.get(l["quien"])
    if a and not a["f"].closed:
        a["f"].flush()
    wav = await asyncio.to_thread(mod_oido.escuchar, REUNIONES / l["reunion"], l["quien"], l["t"], min(16, 2.5 + len(l["texto"]) / 11))
    if not wav:
        raise web.HTTPNotFound(text="El audio ya no está: se borra a los 30 días.")
    return web.Response(body=wav, content_type="audio/wav")


async def qr(req):
    import qrcode
    b = io.BytesIO()
    qrcode.make(f"{req.app['mesa'].url}/cel?k={CLAVE}", border=2).save(b, "PNG")
    return web.Response(body=b.getvalue(), content_type="image/png")


async def nombres_js(req):
    return web.Response(text="const NOMBRES=" + json.dumps(NOMBRES, ensure_ascii=False) + ";", content_type="application/javascript", charset="utf-8")


async def enlace(req):
    return web.json_response({"url": f"{req.app['mesa'].url}/cel?k={CLAVE}"})


async def salud(req):
    m = req.app["mesa"]
    return web.json_response({"ok": True, "estado": m.estado, "cola": m.oido.cola.qsize() if m.oido else 0, "fallas": m.fallas})


# ---------- fondo ----------
async def reloj(m):
    ultima, vuelta, url, voz = time.time(), 0, m.url, False
    while True:
        await asyncio.sleep(0.2)
        vuelta += 1
        try:
            ahora = time.time()
            if m.oido and m.estado in ("grabando", "pausa"):
                m.oido.avanzar(ahora)
                niveles = {q: round(n) for q, n in m.oido.nivel.items() if ahora - m.oido.visto.get(q, 0) < 1} if m.estado == "grabando" else {}
                if niveles or voz:
                    await m.a_todos({"tipo": "voz", "niveles": niveles}, solo_pc=True)
                voz = bool(niveles)
            if vuelta % 5 == 0 and m.estado != "cerrando" and not m.candado.locked() and ahora > m.proximo:
                falta = m.b.q("select count(*) c from lineas where pensada=0")[0]["c"]
                if falta and (ahora - ultima > CADA or falta >= 14):
                    ultima = ahora
                    lanzar(m.pensar())
            if vuelta % 25 == 0:
                if m.estado in ("grabando", "pausa"):
                    await m.cambio()
                if m.url != url:
                    url = m.url
                    await m.a_todos({"tipo": "enlace"}, solo_pc=True)
            if vuelta % 18000 == 1:                   # una vez por hora: audio viejo afuera
                for w in REUNIONES.glob("*/*.*"):
                    if w.suffix in (".ogg", ".pcm", ".error") and w.stat().st_mtime < ahora - DIAS_AUDIO * 86400:
                        w.unlink()
        except Exception:
            log.exception("falló una vuelta del reloj")
            await asyncio.sleep(1)


async def arrancar(app):
    m = app["mesa"] = Mesa()
    abiertos = {a["ruta"] for a in m.oido.arch.values()} if m.oido else set()
    for f in REUNIONES.glob("*/*.pcm"):               # audio que quedó sin comprimir en un corte
        if f not in abiertos:
            mod_oido.comprimir(f)
    app["fondo"] = [asyncio.create_task(reloj(m)), asyncio.create_task(asyncio.to_thread(modelo))]


async def parar(app):
    for t in app["fondo"]:
        t.cancel()
    app["mesa"].b.c.close()


def crear():
    app = web.Application(middlewares=[seguro], client_max_size=2**16)
    app.add_routes([web.get("/", pagina("mapa.html")), web.get("/cel", pagina("cel.html")), web.get("/ws", ws_cel), web.get("/pc", ws_pc),
                    web.get("/acta/{id}", acta), web.get("/informe/{id}", informe_papel), web.get(r"/audio/{id:\d+}", audio),
                    web.get("/qr.png", qr), web.get("/enlace", enlace), web.get("/salud", salud), web.get("/s/nombres.js", nombres_js), web.static("/s", RAIZ / "static")])
    app.on_startup.append(arrancar)
    app.on_cleanup.append(parar)
    return app


if __name__ == "__main__":
    web.run_app(crear(), host="127.0.0.1", port=PUERTO, print=None, access_log=None)

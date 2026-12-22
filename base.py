"""Todo lo que la mesa recuerda, en un solo archivo SQLite que aguanta cortes de luz (WAL)."""
import json, sqlite3, time

ESQUEMA = """
create table if not exists reuniones(id text primary key, inicio real, fin real, estado text, presentes text, resumen text, confirmas text default '{}');
create table if not exists lineas(id integer primary key autoincrement, reunion text, t real, quien text, texto text, tema text, rama text,
  relevante int default 1, importancia int default 1, responde_a int, claves text default '[]', pensada int default 0);
create index if not exists i_lin on lineas(reunion, id);
create index if not exists i_tema on lineas(tema, id);
create table if not exists temas(id text primary key, nombre text, datos text default '[]', notas text default '[]', origen text, creado real);
create table if not exists nodos(id integer primary key autoincrement, tema text, rama text, tipo text, titulo text, detalle text, dueno text,
  fecha text, hecha int default 0, importancia int default 1, creado real, tocado real, reunion text);
create table if not exists citas(nodo int, linea int, primary key(nodo, linea));
create table if not exists enlaces(a int, b int, motivo text, primary key(a, b));
create table if not exists alertas(id integer primary key autoincrement, reunion text, t real, texto text);
create table if not exists pos(id text primary key, x real, y real);
create table if not exists areas(id text primary key, nombre text);
create table if not exists movidos(tema text primary key, area text);   -- donde Claude acomodó algo: manda sobre empresa.json
create table if not exists informes(tema text primary key, hasta int, t real, texto text);
"""


class Base:
    def __init__(self, ruta):
        self.c = sqlite3.connect(ruta, isolation_level=None, check_same_thread=False)
        self.c.row_factory = sqlite3.Row
        for p in ("journal_mode=wal", "synchronous=normal", "busy_timeout=4000"):
            self.c.execute("pragma " + p)
        self.c.executescript(ESQUEMA)
        if "area" not in [r[1] for r in self.c.execute("pragma table_info(temas)")]:
            self.c.execute("alter table temas add column area text")

    def q(self, sql, *a):
        return [dict(r) for r in self.c.execute(sql, a)]

    def x(self, sql, *a):
        return self.c.execute(sql, a).lastrowid

    def sembrar(self, temas):
        for t in temas:
            self.x("insert into temas(id,nombre,datos,notas,area,origen,creado) values(?,?,?,?,?,'empresa',0) "
                   "on conflict(id) do update set datos=excluded.datos, notas=excluded.notas, area=excluded.area",
                   t["id"], t["nombre"], json.dumps(t["datos"], ensure_ascii=False), json.dumps(t["nota"], ensure_ascii=False), t.get("area") or "otros")

    # ---- lecturas ----
    fijas = []                                    # los rubros de empresa.json

    def areas(self):
        return self.fijas + self.q("select id,nombre from areas order by rowid")

    def pasar(self, a, b):
        """Junta un tema repetido (creado en la charla) con otro."""
        if a == b or not self.q("select 1 from temas where id=? and origen='charla'", a) or not self.q("select 1 from temas where id=?", b):
            return False
        for tabla in ("lineas", "nodos"):
            self.x(f"update {tabla} set tema=? where tema=?", b, a)
        self.x("delete from temas where id=? and origen='charla'", a)
        self.x("delete from informes where tema in (?,?)", a, b)
        return True

    def temas(self):
        ts = self.q("select id,nombre,datos,notas,origen,creado,area from temas order by creado, rowid")
        movidos = {r["tema"]: r["area"] for r in self.q("select * from movidos")}
        for t in ts:
            t["area"] = movidos.get(t["id"], t["area"])
            t["datos"], t["notas"] = json.loads(t["datos"]), json.loads(t["notas"])
        return ts

    def lineas(self, donde="1", *a):
        ls = self.q(f"select id,reunion,t,quien,texto,tema,rama,relevante,importancia,responde_a,claves from lineas where {donde} order by id", *a)
        for l in ls:
            l["claves"], l["relevante"] = json.loads(l["claves"]), bool(l["relevante"])
        return ls

    def nodos(self):
        citas = {}
        for r in self.c.execute("select nodo,linea from citas order by linea"):
            citas.setdefault(r[0], []).append(r[1])
        ns = self.q("select * from nodos order by id")
        for n in ns:
            n["lineas"], n["hecha"] = citas.get(n["id"], []), bool(n["hecha"])
        return ns

    def mapa(self):
        return {"areas": self.areas(), "temas": self.temas(), "nodos": self.nodos(), "enlaces": self.q("select a,b,motivo from enlaces"),
                "pos": {p["id"]: [p["x"], p["y"]] for p in self.q("select * from pos")}}

    def reunion(self, donde, *a):
        rs = self.q(f"select * from reuniones where {donde} order by inicio desc limit 1", *a)
        if not rs:
            return None
        r = rs[0]
        for k in ("presentes", "resumen", "confirmas"):
            r[k] = json.loads(r[k]) if r[k] else None
        return r

    def guardar_reunion(self, r):
        self.x("insert into reuniones(id,inicio,fin,estado,presentes,resumen,confirmas) values(?,?,?,?,?,?,?) on conflict(id) do update set "
               "fin=excluded.fin, estado=excluded.estado, presentes=excluded.presentes, resumen=excluded.resumen, confirmas=excluded.confirmas",
               r["id"], r["inicio"], r["fin"], r["estado"], json.dumps(r["presentes"]),
               json.dumps(r["resumen"], ensure_ascii=False) if r["resumen"] else None, json.dumps(r["confirmas"] or {}, ensure_ascii=False))

    def unir(self, a, b, motivo=""):
        a, b = sorted((int(a), int(b)))
        if a != b:
            self.x("insert or ignore into enlaces values(?,?,?)", a, b, motivo)

    def aplicar(self, reunion, d, tanda):
        """Escribe lo que entendió Claude. Todo o nada."""
        temas = {t["id"] for t in self.temas()}
        nombres = {t["nombre"].lower(): t["id"] for t in self.temas()}
        validas = {l["id"] for l in tanda}
        existentes = {r["id"] for r in self.q("select id from nodos")}
        ref, ahora = {}, time.time()
        self.c.execute("begin")
        try:
            rubros = {a["id"] for a in self.areas()}
            por_nombre = {a["nombre"].lower(): a["id"] for a in self.areas()}
            refa = {}
            for i, a in enumerate(d.get("areas_nuevas") or []):
                nombre = str(a.get("nombre") or "").strip()[:26]
                if not nombre:
                    continue
                ident = por_nombre.get(nombre.lower())
                if not ident and len(rubros) < 9:          # más de nueve rubros ya no se lee
                    ident = f"r{int(ahora * 1000)}{i}"
                    self.x("insert into areas values(?,?)", ident, nombre)
                    rubros.add(ident)
                if ident:
                    refa[str(a.get("ref") or f"#a{i}")] = ident

            def rubro(v):
                v = refa.get(str(v), str(v))
                return v if v in rubros else "otros"
            for i, t in enumerate(d.get("temas_nuevos") or []):
                nombre = str(t.get("nombre") or "").strip()[:32]
                if not nombre:
                    continue
                ident = nombres.get(nombre.lower())
                if not ident:
                    ident = f"x{int(ahora * 1000)}{i}"
                    self.x("insert into temas(id,nombre,origen,creado,area) values(?,?,'charla',?,?)", ident, nombre, ahora, rubro(t.get("area")))
                    temas.add(ident)
                ref[str(t.get("ref") or f"@{i}")] = ident

            def tema(v):
                v = ref.get(str(v), v)
                return v if v in temas else "otros"

            def nivel(v):
                return min(3, max(1, int(v))) if str(v).isdigit() else 1

            def corto(v, n):
                return str(v).strip()[:n] or None if v else None
            for l in d.get("lineas") or []:
                if l.get("id") not in validas:
                    continue
                rel = bool(l.get("relevante", True))
                claves = [str(c).strip().lower()[:28] for c in (l.get("claves") or [])[:3] if str(c).strip()]
                resp = l.get("responde_a")
                self.x("update lineas set tema=?,rama=?,relevante=?,importancia=?,responde_a=?,claves=? where id=?",
                       tema(l.get("tema")) if rel else None, corto(l.get("rama"), 28) if rel else None, int(rel), nivel(l.get("importancia")),
                       resp if isinstance(resp, int) and resp < l["id"] else None, json.dumps(claves if rel else [], ensure_ascii=False), l["id"])
            nuevos = []
            for n in d.get("nodos") or []:
                v = (tema(n.get("tema")), corto(n.get("rama"), 28), n.get("tipo") if n.get("tipo") in TIPOS else "idea",
                     str(n.get("titulo") or "")[:90], str(n.get("detalle") or "")[:600], corto(n.get("dueno"), 40), corto(n.get("fecha"), 10),
                     nivel(n.get("importancia")), ahora)
                try:
                    ident = int(n.get("id") or 0)
                except (TypeError, ValueError):
                    ident = 0
                if ident in existentes:
                    self.x("update nodos set tema=?,rama=?,tipo=?,titulo=?,detalle=?,dueno=?,fecha=?,importancia=?,tocado=? where id=?", *v, ident)
                else:
                    ident = self.x("insert into nodos(tema,rama,tipo,titulo,detalle,dueno,fecha,importancia,tocado,creado,reunion) values(?,?,?,?,?,?,?,?,?,?,?)",
                                   *v, ahora, reunion)
                nuevos.append(ident)
                for i in n.get("lineas") or []:
                    if i in validas:
                        self.x("insert or ignore into citas values(?,?)", ident, i)
            existentes |= set(nuevos)
            for o in d.get("ordenar") or []:
                ident = ref.get(str(o.get("tema")), str(o.get("tema")))
                if ident not in temas:
                    continue
                if o.get("unir_con") and self.pasar(ident, ref.get(str(o["unir_con"]), str(o["unir_con"]))):
                    temas.discard(ident)
                    continue
                if o.get("area") and rubro(o["area"]) != "otros":
                    self.x("insert or replace into movidos values(?,?)", ident, rubro(o["area"]))
                if o.get("nombre"):
                    self.x("update temas set nombre=? where id=? and origen='charla'", str(o["nombre"]).strip()[:32], ident)
            for e in d.get("enlaces") or []:
                par = []
                for k in (e.get("de"), e.get("a")):
                    k = str(k)
                    k = nuevos[int(k[1:])] if k[:1] == "#" and k[1:].isdigit() and int(k[1:]) < len(nuevos) else int(k) if k.isdigit() else 0
                    par.append(k)
                if set(par) <= existentes:
                    self.unir(*par, str(e.get("motivo") or "")[:80])
            for a in d.get("alertas") or []:
                if a.get("texto"):
                    self.x("insert into alertas(reunion,t,texto) values(?,?,?)", reunion, ahora, str(a["texto"])[:500])
            self.c.executemany("update lineas set pensada=1 where id=?", [(i,) for i in validas])
            self.c.execute("commit")
        except Exception:
            self.c.execute("rollback")
            raise


TIPOS = ("idea", "propuesta", "decision", "tarea", "duda", "desacuerdo")

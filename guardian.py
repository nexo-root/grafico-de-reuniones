"""Levanta el Gráfico de reuniones y lo cuida: si el servidor se cae o se cuelga, lo vuelve a levantar
en segundos y con el MISMO enlace, así los celulares se reconectan solos."""
import ctypes, os, pathlib, re, subprocess, sys, threading, time, urllib.request

RAIZ = pathlib.Path(__file__).parent
DATA = pathlib.Path(os.environ.get("MESA_DATOS") or RAIZ / "data")
PUERTO = int(os.environ.get("MESA_PUERTO", 8765))
LOCAL = f"http://localhost:{PUERTO}"
TUNEL = r"C:\Tools\cloudflared\cloudflared.exe"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
DATA.mkdir(parents=True, exist_ok=True)


def atar_hijos():
    """Al cerrar esta ventana, Windows cierra también el servidor y el túnel."""
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.CreateJobObjectW.restype = k.GetCurrentProcess.restype = ctypes.c_void_p
    k.SetInformationJobObject.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32]
    k.AssignProcessToJobObject.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    t = k.CreateJobObjectW(None, None)
    info = (ctypes.c_byte * 144)()                    # JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    ctypes.memmove(ctypes.addressof(info) + 16, ctypes.byref(ctypes.c_uint32(0x2000)), 4)   # KILL_ON_JOB_CLOSE
    k.SetInformationJobObject(t, 9, ctypes.byref(info), 144)
    k.AssignProcessToJobObject(t, k.GetCurrentProcess())
    return t


def sana(limite=4):
    try:
        return urllib.request.urlopen(LOCAL + "/salud", timeout=limite).status == 200
    except Exception:
        return False


def abrir():
    subprocess.Popen([CHROME, LOCAL] if os.path.exists(CHROME) else ["cmd", "/c", "start", LOCAL])


def desde_afuera(url):
    """Pide un archivo por internet, como lo haría un celular. 200 = anda; None = no hay internet, no se puede saber."""
    def pide(u, *mas):
        r = subprocess.run(["curl.exe", "-s", "-o", "NUL", "-w", "%{http_code}", "--max-time", "10", *mas, u],
                           capture_output=True, text=True, creationflags=0x08000000)
        return int(r.stdout[-3:] or 0) if r.stdout[-3:].isdigit() else 0
    c = pide(url + "/s/favicon.svg", "--doh-url", "https://1.1.1.1/dns-query")
    return c if c == 200 or pide("https://1.1.1.1/cdn-cgi/trace") == 200 else None


def vigilar(p, url):
    """Muestra el enlace recién cuando responde desde internet. Si nunca responde o se muere, corta el túnel para rehacerlo."""
    f, anduvo, mal = DATA / "url.txt", False, 0
    time.sleep(8)
    while p.poll() is None:
        c = desde_afuera(url)
        if c == 200:
            mal = 0
            if not anduvo:
                anduvo = True
                f.write_text(url)
                print("Enlace para celulares listo y probado desde internet.", flush=True)
        elif c is not None and sana():                # hay internet y el servidor anda: el problema es el túnel
            mal += 1
            if mal >= (6 if anduvo else 24):     # uno nuevo puede tardar varios minutos en publicarse
                print("El enlace no responde desde internet, pido otro.", flush=True)
                f.unlink(missing_ok=True)
                return p.kill()
        time.sleep(30 if anduvo and not mal else 12)


def tunel():
    espera = 2
    while True:
        p = subprocess.Popen([TUNEL, "tunnel", "--url", LOCAL, "--no-autoupdate"], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        ini, visto = time.time(), None
        for linea in p.stderr:
            x = re.search(rb"https://(?!api\.)[-a-z0-9]+\.trycloudflare\.com", linea)
            if x and not visto:
                visto = x[0].decode()
                threading.Thread(target=vigilar, args=(p, visto), daemon=True).start()
        (DATA / "url.txt").unlink(missing_ok=True)
        espera = 2 if time.time() - ini > 900 else min(120, espera * 2)
        print(f"Se cortó el enlace de celulares, lo rehago en {espera} s.", flush=True)
        time.sleep(espera)


def main():
    if sana():
        print("Ya estaba abierto.")
        return abrir()
    trabajo = atar_hijos() if os.name == "nt" else None
    (DATA / "url.txt").unlink(missing_ok=True)
    if not os.environ.get("MESA_SIN_TUNEL") and os.path.exists(TUNEL):
        threading.Thread(target=tunel, daemon=True).start()
    primera, espera = True, 1
    while True:
        p, ini, mal = subprocess.Popen([sys.executable, str(RAIZ / "server.py")]), time.time(), 0
        while p.poll() is None:
            time.sleep(2 if primera else 5)
            if sana():
                mal = 0
                if primera and "--abrir" in sys.argv:
                    abrir()
                primera = False
            elif time.time() - ini > 40:
                mal += 1
                if mal >= 5:
                    print("El servidor no contesta, lo reinicio.", flush=True)
                    p.kill()
        espera = 1 if time.time() - ini > 60 else min(20, espera * 2)
        print(f"El servidor se cerró, lo levanto en {espera} s. La reunión sigue donde estaba.", flush=True)
        time.sleep(espera)


if __name__ == "__main__":
    main()

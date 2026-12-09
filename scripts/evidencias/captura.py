"""Genera capturas PNG de evidencia.

Modos:
  python captura.py term  <salida.png> <titulo> <archivo_texto>   -> renderiza la salida real de un comando
                                                                     con estilo de terminal y la captura
  python captura.py url   <salida.png> <url> [ancho] [alto] [ms]   -> captura una página web (Kiali, Bookinfo)
  python captura.py html  <salida.png> <archivo.html> [ancho] [alto]

Usa Google Chrome en modo headless (no requiere dependencias externas).
"""
import html
import os
import subprocess
import sys
import tempfile

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
RAIZ = os.path.realpath(os.path.join(os.path.dirname(__file__), "..", ".."))
ESQUEMAS = ("http://", "https://", "file:///")


def url_segura(target):
    """Solo URLs http(s) o file:// (evita inyectar opciones de línea de comandos en Chrome)."""
    if not isinstance(target, str) or not target.startswith(ESQUEMAS) or any(c.isspace() for c in target):
        raise ValueError("URL no permitida: " + repr(target))
    return target


def ruta_segura(path):
    """Solo archivos dentro del repositorio (evita path traversal)."""
    real = os.path.realpath(path)
    if os.path.commonpath([real, RAIZ]) != RAIZ:
        raise ValueError("Ruta fuera del repositorio: " + path)
    return real


def shot(target, out, w=1400, h=900, budget=8000):
    target = url_segura(target)
    out = os.path.abspath(out)
    with tempfile.TemporaryDirectory() as prof:
        subprocess.run([
            CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
            f"--user-data-dir={prof}", f"--window-size={w},{h}",
            f"--virtual-time-budget={budget}", f"--force-device-scale-factor={os.environ.get('CAP_SCALE', '1')}",
            f"--screenshot={out}", "--", target,
        ], check=True, capture_output=True, timeout=180)
    print("captura:", out)


def term(out, title, path):
    with open(ruta_segura(path), encoding="utf-8", errors="replace") as f:
        text = f.read().rstrip("\n")
    lines = text.split("\n")
    width = min(1900, max(900, 9 * max((len(l) for l in lines), default=80) + 80))
    height = 22 * len(lines) + 110
    page = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{{margin:0;background:#1e1e1e;font-family:Consolas,'Cascadia Mono',monospace}}
.bar{{background:#323233;color:#ccc;padding:8px 14px;font:13px 'Segoe UI',sans-serif;display:flex;gap:8px;align-items:center}}
.d{{width:12px;height:12px;border-radius:50%;display:inline-block}}
pre{{margin:0;padding:14px 18px;color:#d4d4d4;font-size:14.5px;line-height:22px;white-space:pre}}
.p{{color:#4ec9b0}}
</style></head><body><div class="bar"><span class="d" style="background:#ff5f56"></span>
<span class="d" style="background:#ffbd2e"></span><span class="d" style="background:#27c93f"></span>
&nbsp;Git Bash — {html.escape(title)}</div><pre>"""
    for l in lines:
        e = html.escape(l)
        if l.startswith("$ "):
            e = f'<span class="p">{e}</span>'
        page += e + "\n"
    page += "</pre></body></html>"
    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False, encoding="utf-8") as t:
        t.write(page)
    try:
        shot("file:///" + t.name.replace("\\", "/"), out, width, height, 1000)
    finally:
        os.unlink(t.name)


if __name__ == "__main__":
    mode, out = sys.argv[1], sys.argv[2]
    if mode == "term":
        term(out, sys.argv[3], sys.argv[4])
    elif mode == "url":
        a = sys.argv[3:]
        shot(a[0], out, int(a[1]) if len(a) > 1 else 1600, int(a[2]) if len(a) > 2 else 1000,
             int(a[3]) if len(a) > 3 else 15000)
    elif mode == "html":
        a = sys.argv[3:]
        p = os.path.abspath(a[0]).replace("\\", "/")
        shot("file:///" + p, out, int(a[1]) if len(a) > 1 else 1400, int(a[2]) if len(a) > 2 else 900, 3000)

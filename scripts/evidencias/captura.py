"""Genera capturas PNG (estilo terminal) de las salidas reales guardadas en docs/evidencias/.

Uso:  python captura.py <nombre-evidencia> [titulo]
      ej. python captura.py 06-kubernetes-produccion "Producción en EKS"
Lee docs/evidencias/<nombre>.txt y escribe docs/capturas/<nombre>.png con Google Chrome headless.
Solo acepta evidencias existentes (no recibe rutas ni URLs arbitrarias).
"""
import html
import os
import subprocess
import sys
import tempfile

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
RAIZ = os.path.realpath(os.path.join(os.path.dirname(__file__), "..", ".."))
EVIDENCIAS = os.path.join(RAIZ, "docs", "evidencias")
CAPTURAS = os.path.join(RAIZ, "docs", "capturas")


def shot(html_path, out, w, h):
    with tempfile.TemporaryDirectory() as prof:
        subprocess.run([
            CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
            f"--user-data-dir={prof}", f"--window-size={w},{h}", "--virtual-time-budget=1000",
            f"--screenshot={out}", "file:///" + html_path.replace("\\", "/"),
        ], check=True, capture_output=True, timeout=180)
    print("captura:", out)


def term(out, title, path):
    with open(path, encoding="utf-8", errors="replace") as f:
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
        shot(t.name, out, width, height)
    finally:
        os.unlink(t.name)


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    disponibles = sorted(f[:-4] for f in os.listdir(EVIDENCIAS) if f.endswith(".txt"))
    elegido = next((n for n in disponibles if n == sys.argv[1]), None)
    if elegido is None:
        sys.exit("Evidencia no encontrada. Disponibles: " + ", ".join(disponibles))
    titulo = sys.argv[2] if len(sys.argv) > 2 else elegido
    term(os.path.join(CAPTURAS, elegido + ".png"), titulo, os.path.join(EVIDENCIAS, elegido + ".txt"))


if __name__ == "__main__":
    main()

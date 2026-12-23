"""Pezzi comuni alle prove: un server locale sul repo e il browser Edge guidato da Playwright (`py -m pip install playwright`)."""
import functools, http.server, os, tempfile, threading
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(os.environ.get("HEXMAPS_PROVE", Path(tempfile.gettempdir()) / "hexmaps-prove"))  # immagini e file scaricati
OUT.mkdir(parents=True, exist_ok=True)
SIENA = (43.3188, 11.3308)


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128  # di serie 5: con il PC carico rifiuta qualche script e la pagina parte a meta'


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@contextmanager
def browser():
    """Da' (browser, indirizzo della pagina, playwright) e chiude tutto alla fine."""
    srv = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(channel="msedge")
            yield b, f"http://127.0.0.1:{srv.server_port}/index.html", p
            b.close()
    finally:
        srv.shutdown()


def finish(pg, extra=500):
    """Aspetta la fine del calcolo."""
    pg.wait_for_timeout(300)
    pg.wait_for_function("()=>!__hexmaps.st.gen", timeout=300000)
    pg.wait_for_timeout(extra)

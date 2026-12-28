"""Controlli statici, senza browser: `py tests/controlli.py`. Pochi secondi. Un NO fa uscire con errore, un AVVISO no.

Codice morto, doppioni di id, stili inutilizzati, segreti, librerie senza impronta, versione, guida non rigenerata, link rotti, righe LF, dimensioni.
"""
import re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import build  # noqa: E402

bad = []
read = lambda p: (ROOT / p).read_text(encoding="utf8")


def ok(name, problems):
    print("OK " if not problems else "NO ", name, "" if not problems else "; ".join(map(str, problems))[:600])
    if problems:
        bad.append(name)


JS = {p.name: read(p) for p in sorted((ROOT / "js").glob("*.js")) if p.name != "guide.js"}
PAGE, CSS = read("index.html"), read("css/app.css")
CODE = "\n".join(JS.values())
word = lambda w: r"(?<![\w$-])" + re.escape(w) + r"(?![\w-])"

# codice morto: nomi esposti e mai usati altrove, nomi presi da HM e mai usati
exported = [(n, f) for f, s in JS.items() for m in re.finditer(r"(?:window\.HM = \{|Object\.assign\(HM, \{)(.*?)\}\)?;", s, re.S) for n in re.findall(r"(?:^|,)\s*([\w$]+)", m[1])]
ok("niente funzioni esposte e mai usate", [f"{n} ({f})" for n, f in exported if n != "$" and not any(re.search(word(n), s) for g, s in JS.items() if g != f)])
unused = []
for f, s in JS.items():
    if m := re.search(r"const HM = window\.HM, \{(.*?)\} = HM", s, re.S):
        rest = s.replace(m[0], "")
        unused += [f"{n} ({f})" for n in re.findall(r"[\w$]+", m[1]) if n != "$" and not re.search(word(n), rest)]
ok("niente nomi presi e mai usati", unused)
body = PAGE[PAGE.index("<body"):]
ids = re.findall(r'\bid="([\w-]+)"', body)
ok("id unici nella pagina", sorted({i for i in ids if ids.count(i) > 1}))
known = set(ids) | set(re.findall(r'id="?([\w-]+)', CODE)) | {k for k in re.findall(r"\bk_\w+", CODE)}
ok("ogni $(\"id\") esiste", sorted({i for i in re.findall(r'\$\("([\w-]+)"\)', CODE) if i not in known}))
sel = re.sub(r"\{[^}]*\}|/\*.*?\*/", " ", CSS, flags=re.S)
ok("niente stili per elementi spariti", sorted({c for c in re.findall(r"[.#]([a-zA-Z][\w-]*)", sel) if not c.startswith(("leaflet", "m-")) and not re.search(r"(?<![\w-])" + re.escape(c) + r"(?![\w-])", body + CODE)}))

# sicurezza e dipendenze
SECRET = r"AKIA[0-9A-Z]{16}|gh[pousr]_\w{30,}|sk-[\w-]{20,}|AIza[\w-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY|(?i:password|api_?key|secret)\s*[:=]\s*[\"'][^\"']{8,}"
tracked = subprocess.run(["git", "ls-files", "-co", "--exclude-standard"], cwd=ROOT, capture_output=True, text=True).stdout.split("\n")
tracked = [f for f in tracked if f and not f.endswith(".png") and (ROOT / f).exists()]
ok("nessun segreto nel repo", [f for f in tracked if f != "tests/controlli.py" and re.search(SECRET, read(f))])
ok("librerie esterne con impronta e versione fissa", [t[:90] for t in re.findall(r"<(?:script|link)[^>]*https://cdnjs[^>]*>", PAGE) if "integrity=" not in t or not re.search(r"/\d+\.\d+\.\d+/", t)])
ok("niente eval, new Function, document.write", re.findall(r"\beval\(|new Function|document\.write", CODE))
ok("solo indirizzi https", sorted({u for u in re.findall(r"http://[\w./-]+", CODE + PAGE) if "w3.org" not in u}))

# documenti e versione
version = re.search(r'const VERSION = "([\d.]+)"', JS["app.js"])[1]
ok("versione uguale ovunque", [v for v in set(re.findall(r"\?v=([\d.]+)", PAGE)) if v != version] + ([] if f"**v{version}**" in read("README.md") else ["manca nel README"]))
ok("guida rigenerata", [] if build.guide() == read("js/guide.js") else ["lancia tools/build.py"])
ok("link dei documenti", [f"{d}: {u}" for d in ("README.md", "COME-FUNZIONA.md") for u in re.findall(r"\]\((?!https?:|#)([^)]+)\)", read(d)) if not (ROOT / u).exists()])
ok("file del README esistenti e completi", [f for f in re.findall(r"^\| `((?:js|css)/[\w.-]+)`", read("README.md"), re.M) if not (ROOT / f).exists()] + [f"{n} non descritto" for n in JS if f"`js/{n}`" not in read("README.md")])
ok("testi in UTF-8 e righe LF nel repo", [l.split()[-1] for l in subprocess.run(["git", "ls-files", "--eol"], cwd=ROOT, capture_output=True, text=True).stdout.splitlines() if l.startswith(("i/crlf", "i/mixed"))])

# avvisi: debito, non errore
long = {f: sum(len(l) > 160 for l in s.split("\n")) for f, s in JS.items()}
print("AVVISO righe oltre 160 caratteri:", sum(long.values()), "·", ", ".join(f"{f} {n}" for f, n in sorted(long.items(), key=lambda x: -x[1])[:5]))
print("AVVISO file oltre 30 KB:", ", ".join(f"{f} {len(s.encode()) // 1024}" for f, s in JS.items() if len(s.encode()) > 30720) or "nessuno")
print("TUTTO OK" if not bad else f"{len(bad)} NO"); sys.exit(1 if bad else 0)

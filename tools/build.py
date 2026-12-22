"""Build di HexMaps: `py tools/build.py`. Non serve altro che Python.

1. Scrive js/guide.js dalla guida COME-FUNZIONA.md.
2. Riporta la versione (VERSION in js/app.js) sugli indirizzi dei file in index.html, cosi' il browser non usa copie vecchie.
3. Controlla che la versione sia nel registro del README e che ogni file caricato esista. Se qualcosa non torna, esce con errore.
"""
import html, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def read(p):
    return (ROOT / p).read_text(encoding="utf8")


def write(p, text):
    with open(ROOT / p, "w", encoding="utf8", newline="\n") as f:
        f.write(text)


def inline(t):
    t = html.escape(t, quote=False)
    t = re.sub(r"`([^`]+)`", r"<code>\1</code>", t)
    t = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", t)
    t = re.sub(r"\*([^*\s][^*]*)\*", r"<em>\1</em>", t)
    return re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r'<a href="\2">\1</a>', t)


def markdown(t):
    """Il poco Markdown che la guida usa: titoli, paragrafi, tabelle, elenchi a un livello."""
    out, lines, i = [], t.split("\n"), 0
    item = re.compile(r"(-|\d+\.) ")
    while i < len(lines):
        l = lines[i]
        if not l.strip():
            i += 1
        elif m := re.match(r"(#+) (.*)", l):
            n = len(m[1]); out.append(f"<h{n}>{inline(m[2])}</h{n}>"); i += 1
        elif l.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append([inline(c.strip()) for c in lines[i].strip().strip("|").split("|")]); i += 1
            head = "".join(f"<th>{c}</th>" for c in rows[0])
            body = "".join("<tr>" + "".join(f"<td>{c}</td>" for c in r) + "</tr>" for r in rows[2:])
            out.append(f"<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>")
        elif item.match(l):
            tag, items = ("ul" if l[0] == "-" else "ol"), []
            while i < len(lines) and item.match(lines[i]):
                items.append(f"<li>{inline(item.sub('', lines[i], count=1))}</li>"); i += 1
            out.append(f"<{tag}>" + "".join(items) + f"</{tag}>")
        elif re.match(r"(>|```|\s+-)", l):
            sys.exit(f"Guida: riga non gestita: {l[:80]}")
        else:
            out.append(f"<p>{inline(l)}</p>"); i += 1
    return "\n".join(out)


def guide():
    return "// Scritto da tools/build.py: non modificare a mano, la fonte e' COME-FUNZIONA.md\nwindow.HM_GUIDE = " + json.dumps(markdown(read("COME-FUNZIONA.md")), ensure_ascii=False) + ";\n"


def main():
    version = re.search(r'const VERSION = "([\d.]+)"', read("js/app.js"))[1]
    write("js/guide.js", guide())
    page = re.sub(r'((?:js|css)/[\w-]+\.(?:js|css))\?v=[\d.]+', rf"\1?v={version}", read("index.html"))
    write("index.html", page)
    errors = [f"manca il file {f}" for f in re.findall(r'((?:js|css)/[\w-]+\.(?:js|css))\?v=', page) if not (ROOT / f).exists()]
    if f"**v{version}**" not in read("README.md"):
        errors.append(f"v{version} non e' nel registro delle versioni del README")
    if errors:
        sys.exit("ERRORE: " + "; ".join(errors))
    print(f"Build v{version} pronta")


if __name__ == "__main__":
    main()

"""Transform only the four pinned documents in the extracted preview; no network."""
import hashlib
import json
from pathlib import Path
import re
import sys

SOURCE = Path(__file__).resolve().parent
BEFORE = {
    'index.html': '6117248e9126bfa529797f648a4a15b1a5dfa50f09cd15ff79287591fd37262f',
    'style.css': '67e1242f6e72da8fcbb52ad333f4645d6d1601eb0da5bd91574c905983ce831d',
    'voyage.js': '7cc161d3fe26b1ed90cfde8ba7581181b473b4a0ac60c8dd735df0b9e85d7f67',
    'credits.txt': '02cbb45ca492ae4740659cd5827bc61bd8bd35bf36db4cb5365e420f61053e9e',
}


def digest(blob):
    return hashlib.sha256(blob).hexdigest()


def render(raw):
    html, css, js, credits = [raw[key].decode('utf8') for key in BEFORE]
    left, rest = html.split('id="voyage-donnees">')
    body, right = rest.split('</script>')
    data = json.loads(body)
    scenes = data['scenes']
    scene_data = [{key: {'legende': s[key]['legende']} for key in ('m', 'd')} for s in scenes]
    config = {
        'scenes': scene_data, 'devis': data['devis'], 'avantApres': None, 'ficheGoogle': None,
        'botanique': [
            {'name': 'rameau', 'source': scenes[3]['m']['img'],
             'crop': [0, 0, 652, 310], 'steps': [0, 2, 4]},
            {'name': 'pin', 'source': scenes[5]['d']['img'],
             'crop': [0, 192, 704, 298], 'steps': [1, 3, 5]},
        ]
    }
    left = re.sub(r'  <canvas id="scene".*?  <main>', '  <main>', left, flags=re.S)
    left = left.replace(' class="sans-voyage"', ' data-version="6"')
    left = left.replace('<picture class="photo">', '<div class="photo"><picture>', 1)
    cloud = f'<img class="nuage" src="{data["nuages"]}" width="1024" height="512" alt="" aria-hidden="true">'
    left = left.replace('</picture>', '</picture>'+cloud+'</div>', 1)
    left = left.replace('data-scene="3"', 'data-scene="3" data-paysage')
    left = re.sub(r' data-(?:zone|encadre)="[^"]*"', '', left)
    left = re.sub(r'(<p class="rubrique">.*?</p>)(\s*)(<h2 .*?</h2>)', r'\3\2\1', left)
    arrow = '<svg aria-hidden="true" width="17" height="25" viewBox="0 0 17 25" fill="none"><path d="M8.5 1v21M2 16l6.5 6.5L15 16" stroke="currentColor" stroke-width="1.6"/></svg>'
    left = left.replace('<p class="indice">', '<p class="indice">'+arrow)
    # Keep the existing quote dialog and demo settings. Watch the in-flow button, not the entire footer.
    dialog = js[js.index('function fo()'):].replace('ee.getElementById("devis")', 'ee.querySelector(".devis-actions")')
    dialog = dialog.replace('rootMargin:"0px 0px -25% 0px"', 'rootMargin:"0px 0px 0px 0px"')
    setup = '''(() => {
const {document:ee, window:F} = globalThis, k=ee.documentElement, y={erreurs:[]};
const fe=JSON.parse(ee.getElementById('voyage-donnees').textContent);
k.classList.add('js');
'''
    js = setup + dialog + '\n' + (SOURCE/'scene.js').read_text(encoding='utf8')
    css = '\n'.join([
        css[:css.index('#scene')],
        css[css.index('a:focus-visible'):css.index('.voyage .etape')],
        css[css.index('.rubrique{'):css.index('.titre{')],
        css[css.index('.devis-section{'):css.index('.sans-voyage .etape')],
        (SOURCE/'scene.css').read_text(encoding='utf8'),
        (SOURCE/'comparaison.css').read_text(encoding='utf8')])
    version = digest((css + js).encode())[:12]
    html = left.replace('?v=0fc4165388', '?v='+version) + 'id="voyage-donnees">' + json.dumps(
        config, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c') + '</script>' + right
    credits = credits.split('Brume de la descente')[0] + (
        'Feuillage de transition : détourage des rameaux et du pin dans les photos des rubriques\n'
        'Massifs (idée de jardin) et Entretien ci-dessus. Aucune police ni bibliothèque externe.\n')
    return {name: text.encode('utf8') for name, text in zip(BEFORE, (html, css, js, credits))}


def build(root):
    site = root/'voyage'
    if root.is_symlink() or site.is_symlink() or not site.is_dir():
        raise ValueError('invalid site')
    raw = {}
    for name, expected in BEFORE.items():
        path = site/name
        if path.is_symlink() or not path.is_file() or path.stat().st_nlink != 1:
            raise ValueError('invalid entry')
        raw[name] = path.read_bytes()
        if digest(raw[name]) != expected:
            raise ValueError('unexpected input')
    result = render(raw)
    expected = json.loads((SOURCE/'outputs.json').read_bytes())
    if {k: digest(v) for k, v in result.items()} != expected or result.keys() != BEFORE.keys():
        raise ValueError('unexpected output')
    for name, content in result.items():
        (site/name).write_bytes(content)
    if any(digest((site/name).read_bytes()) != sha for name, sha in expected.items()):
        raise ValueError('readback mismatch')


if __name__ == '__main__':
    build(Path(sys.argv[1]))

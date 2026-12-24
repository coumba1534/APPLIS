# python3 fields.py : ajoute de vrais champs (cases à cocher, lignes d'écriture) aux deux PDF.
# Places notées par pdf.mjs dans out/*-champs.json ; sortie : planner-imprimer.pdf, planner-tablette.pdf.
import json
from pypdf import PdfReader, PdfWriter
from pypdf.generic import (ArrayObject, BooleanObject, DictionaryObject, FloatObject, NameObject,
                           NumberObject, StreamObject, TextStringObject)

INK = '0.122 0.361 0.322'  # vert #1F5C52

def stream(w, content, res=None):
    s = StreamObject()
    s.set_data(content.encode('latin-1'))
    s.update({NameObject('/Type'): NameObject('/XObject'), NameObject('/Subtype'): NameObject('/Form'),
              NameObject('/BBox'): ArrayObject([FloatObject(0), FloatObject(0), FloatObject(w[0]), FloatObject(w[1])])})
    if res: s[NameObject('/Resources')] = res
    return s

def on_look(kind, w, h, col=None):
    import re
    m_ = re.findall(r'[\d.]+', col or '')
    ink = INK
    if len(m_) >= 3 and int(m_[0]) > 180 and int(m_[2]) < 160: ink = ' '.join(f'{int(v)/255:.3f}' for v in m_[:3])  # contour doré : pastille dorée
    if kind == 'box':  # coche
        m = min(w, h)
        return (f'q {ink} RG 1 J 1 j {m*0.14:.2f} w {w*0.22:.2f} {h*0.52:.2f} m {w*0.42:.2f} {h*0.28:.2f} l '
                f'{w*0.80:.2f} {h*0.76:.2f} l S Q')
    # rond ou goutte : pastille pleine
    r = min(w, h) * (0.30 if kind == 'round' else 0.22); cx, cy = w / 2, h * (0.5 if kind == 'round' else 0.38)
    k = 0.5523 * r
    return (f'q {ink} rg {cx+r:.2f} {cy:.2f} m {cx+r:.2f} {cy+k:.2f} {cx+k:.2f} {cy+r:.2f} {cx:.2f} {cy+r:.2f} c '
            f'{cx-k:.2f} {cy+r:.2f} {cx-r:.2f} {cy+k:.2f} {cx-r:.2f} {cy:.2f} c {cx-r:.2f} {cy-k:.2f} {cx-k:.2f} {cy-r:.2f} {cx:.2f} {cy-r:.2f} c '
            f'{cx+k:.2f} {cy-r:.2f} {cx+r:.2f} {cy-k:.2f} {cx+r:.2f} {cy:.2f} c f Q')

for name in ['planner-imprimer', 'planner-tablette']:
    info = json.load(open(f'out/{name}-champs.json'))
    rd = PdfReader(f'out/{name}-brut.pdf')
    wr = PdfWriter(clone_from=rd)
    helv = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'),
                             NameObject('/BaseFont'): NameObject('/Helvetica'), NameObject('/Encoding'): NameObject('/WinAnsiEncoding')})
    helv_ref = wr._add_object(helv)
    dr = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/Helv'): helv_ref})})
    fields = ArrayObject(); n = {'c': 0, 't': 0}
    for pi, (page, items) in enumerate(zip(wr.pages, info['pages'])):
        W = float(page.mediabox.width); H = float(page.mediabox.height); s = W / info['w']
        annots = page.get('/Annots'); annots = annots.get_object() if annots else ArrayObject()
        for f in items:
            x, y, w, h = f['r']
            if f['k'] == 'text':  # la ligne : on garde le bas, hauteur 18 px max
                h2 = min(h, 20); y = y + h - h2 - 1; h = h2
            rect = [x * s, H - (y + h) * s, (x + w) * s, H - y * s]
            pw, ph = w * s, h * s
            d = DictionaryObject({NameObject('/Type'): NameObject('/Annot'), NameObject('/Subtype'): NameObject('/Widget'),
                                  NameObject('/Rect'): ArrayObject([FloatObject(round(v, 2)) for v in rect]),
                                  NameObject('/F'): NumberObject(4), NameObject('/P'): page.indirect_reference})
            if f['k'] == 'text':
                n['t'] += 1; fs = max(8, min(12, ph * 0.72))
                d.update({NameObject('/FT'): NameObject('/Tx'), NameObject('/T'): TextStringObject(f'p{pi+1}_t{n["t"]}'),
                          NameObject('/DA'): TextStringObject(f'/Helv {fs:.1f} Tf {INK} rg'),
                          NameObject('/V'): TextStringObject(''),
                          NameObject('/MK'): DictionaryObject(),
                          NameObject('/AP'): DictionaryObject({NameObject('/N'): wr._add_object(stream((pw, ph), '/Tx BMC EMC'))})})
            else:
                n['c'] += 1
                on = wr._add_object(stream((pw, ph), on_look(f['k'], pw, ph, f.get('col'))))
                off = wr._add_object(stream((pw, ph), ''))
                d.update({NameObject('/FT'): NameObject('/Btn'), NameObject('/T'): TextStringObject(f'p{pi+1}_c{n["c"]}'),
                          NameObject('/V'): NameObject('/Off'), NameObject('/AS'): NameObject('/Off'),
                          NameObject('/MK'): DictionaryObject({NameObject('/CA'): TextStringObject('4' if f['k'] == 'box' else 'l')}),
                          NameObject('/DA'): TextStringObject(f'/ZaDb 0 Tf {INK} rg'),
                          NameObject('/AP'): DictionaryObject({NameObject('/N'): DictionaryObject({NameObject('/Yes'): on, NameObject('/Off'): off}),
                                                               NameObject('/D'): DictionaryObject({NameObject('/Yes'): on, NameObject('/Off'): off})})})
            ref = wr._add_object(d); annots.append(ref); fields.append(ref)
        page[NameObject('/Annots')] = annots
    wr._root_object[NameObject('/AcroForm')] = DictionaryObject({NameObject('/Fields'): fields, NameObject('/DR'): dr,
        NameObject('/DA'): TextStringObject('/Helv 0 Tf 0 g'), NameObject('/NeedAppearances'): BooleanObject(False)})
    wr.write(f'{name}.pdf')
    print(name, 'cases', n['c'], 'lignes', n['t'])

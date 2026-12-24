#!/usr/bin/env python3
"""Fabrique le planner du Ramadan (sœurs) en deux versions HTML :
   out/planner-imprimer.html (A4) et out/planner-tablette.html (onglets cliquables).
   Puis `node pdf.mjs` en fait les PDF.
   Les versets sont tirés de public/data (jamais recopiés de mémoire)."""
import json, re, os, html

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
FR = json.load(open(os.path.join(ROOT, 'public/data/fr.json')))
AR = json.load(open(os.path.join(ROOT, 'public/data/ar-hafs.json')))
LOGO = 'logo.png'
HAFS = os.path.relpath(os.path.join(ROOT, 'src/fonts/UthmanicHafs-v3.ttf'), os.path.join(HERE, 'out'))

def fr(s, a): return FR[s - 1][a - 1]

# ---------- petit moteur pour les gabarits *.dc.html ----------
def lookup(ctx, path):
    v = ctx
    for k in path.split('.'):
        v = v[k] if isinstance(v, dict) else getattr(v, k)
    return v

def holes(s, ctx):
    return re.sub(r'\{\{([\w.]+)\}\}', lambda m: str(lookup(ctx, m.group(1))), s)

def block(s, tag, start):
    """retourne (fin de la balise ouvrante, début de la fermante, fin de la fermante)"""
    open_end = s.index('>', start) + 1
    depth, i = 1, open_end
    while depth:
        o = s.find('<' + tag, i); c = s.find('</' + tag + '>', i)
        if o != -1 and o < c: depth += 1; i = o + 1
        else: depth -= 1; i = c + 1
        if not depth: return open_end, c, c + len(tag) + 3

def render(s, ctx):
    out = ''
    while True:
        m = re.search(r'<(sc-for|sc-if)\b', s)
        if not m: return out + holes(s, ctx)
        tag = m.group(1)
        out += holes(s[:m.start()], ctx)
        oe, cs, ce = block(s, tag, m.start())
        head, body = s[m.start():oe], s[oe:cs]
        if tag == 'sc-for':
            lst = lookup(ctx, re.search(r'list="\{\{([\w.]+)\}\}"', head).group(1))
            name = re.search(r'as="(\w+)"', head).group(1)
            for it in lst: out += render(body, dict(ctx, **{name: it}))
        else:
            if lookup(ctx, re.search(r'value="\{\{([\w.]+)\}\}"', head).group(1)): out += render(body, ctx)
        s = s[ce:]

def tpl(name):
    s = open(os.path.join(HERE, 'tpl', name)).read()
    s = s[s.index('</helmet>') + 9:s.index('</x-dc>')]
    s = s.replace('/_blob/0301ab8954377ed60ffd1a7d343cf3b3', LOGO)
    s = re.sub(r'(white-space: nowrap">)Page \d+(</span>)', r'\1Page {{pageNo}}\2', s)
    return s

# ---------- briques communes ----------
INK, GREEN, GOLD, MUTED, BEIGE, CARD, LINE = '#1E302B', '#1F5C52', '#B8741F', '#5E6F69', '#F7F2E8', '#FDFBF7', '#E6DCC8'
H2 = "margin: 0; font: 700 17px 'Bricolage Grotesque', sans-serif; color: #1F5C52"
CARDS = f'background: {CARD}; border: 1px solid {LINE}; border-radius: 18px; padding: 16px 18px; display: flex; flex-direction: column; gap: 8px'
def lines(n, h=28, col='#D8C8A6'): return ''.join(f'<span style="display: block; height: {h}px; border-bottom: 1px solid {col}"></span>' for _ in range(n))
def box(sz=16, col=GREEN, r=4): return f'<span style="width: {sz}px; height: {sz}px; border: 1.8px solid {col}; border-radius: {r}px; flex: none; display: inline-block"></span>'
def nightline(n, h=28): return lines(n, h, 'rgba(217,164,65,.3)')

def footer_light(text, n):
    return f'''<div style="margin-top: auto; display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 16px 12px 12px; border-radius: 16px; background: {GREEN}; color: #F4EAD6">
    <div style="display: flex; align-items: center; gap: 12px; font-size: 14px"><img src="{LOGO}" alt="" style="width: 34px; height: 34px; border-radius: 9px"><span>{text}</span></div>
    <span style="font-size: 12px; color: #D9A441; white-space: nowrap">Page {n}</span></div>'''

def footer_dark(text, n):
    return f'''<div style="position: relative; margin-top: auto; display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 16px 12px 12px; border-radius: 16px; background: rgba(244,234,214,.1); border: 1px solid rgba(217,164,65,.35)">
    <div style="display: flex; align-items: center; gap: 12px; font-size: 14px"><img src="{LOGO}" alt="" style="width: 34px; height: 34px; border-radius: 9px"><span>{text}</span></div>
    <span style="font-size: 12px; color: #D9A441; white-space: nowrap">Page {n}</span></div>'''

KHATM = "<b style=\"font-family: 'Bricolage Grotesque', sans-serif\">Ma lecture du Coran</b> · "
FRAME = '''<svg aria-hidden="true" width="794" height="1123" viewBox="0 0 794 1123" style="position: absolute; left: 0; top: 0">
<rect x="22" y="22" width="750" height="1079" rx="22" fill="none" stroke="#D9A441" stroke-opacity=".4" stroke-width="1.2"></rect>
<rect x="30" y="30" width="734" height="1063" rx="16" fill="none" stroke="#E8B7B0" stroke-opacity=".28" stroke-width="1"></rect></svg>'''

def light_page(body, pad='40px 52px 32px', gap=14):
    return f'<div style="width: 794px; height: 1123px; box-sizing: border-box; background: {BEIGE}; color: {INK}; font-family: \'Atkinson Hyperlegible\', sans-serif; padding: {pad}; display: flex; flex-direction: column; gap: {gap}px">{body}</div>'

def night_page(body, gap=16):
    return f'<div style="width: 794px; height: 1123px; box-sizing: border-box; position: relative; overflow: hidden; background: radial-gradient(120% 70% at 50% 0%, #1A4A41 0%, #0C2A25 65%); color: #F4EAD6; font-family: \'Atkinson Hyperlegible\', sans-serif; padding: 56px 60px 44px; display: flex; flex-direction: column; gap: {gap}px">{FRAME}{body}</div>'

def head_light(kicker, title, right=''):
    return f'''<div style="display: flex; align-items: flex-end; justify-content: space-between; gap: 20px"><div>
<div style="font: 700 13px 'Atkinson Hyperlegible', sans-serif; color: {GOLD}">{kicker}</div>
<h1 style="margin: 2px 0 0; font: 800 44px/1 'Bricolage Grotesque', sans-serif; color: {GREEN}">{title}</h1></div>{right}</div>'''

def head_night(kicker, title, sub=''):
    s = f'<p style="margin: 6px 0 0; font: italic 500 20px \'Cormorant Garamond\', serif; color: #E8B7B0">{sub}</p>' if sub else ''
    return f'''<div style="position: relative; text-align: center">
<div style="font-size: 13px; font-weight: 700; color: #D9A441">{kicker}</div>
<h1 style="margin: 4px 0 0; font: italic 600 58px/1.05 'Cormorant Garamond', serif; color: #F4EAD6">{title}</h1>{s}
<svg aria-hidden="true" width="180" height="14" viewBox="0 0 180 14" style="margin-top: 8px"><line x1="0" y1="7" x2="76" y2="7" stroke="#D9A441" stroke-opacity=".6"></line><line x1="104" y1="7" x2="180" y2="7" stroke="#D9A441" stroke-opacity=".6"></line><path d="M90 0 l3 4 l4 3 l-4 3 l-3 4 l-3 -4 l-4 -3 l4 -3 z" fill="#E8B7B0"></path></svg></div>'''

NCARD = 'position: relative; border-radius: 18px; padding: 14px 18px 16px; background: rgba(244,234,214,.06); border: 1px solid rgba(217,164,65,.3); display: flex; flex-direction: column; gap: 4px'
NH2 = "margin: 0 0 2px; font: italic 600 22px 'Cormorant Garamond', serif; color: #F1D9A6"

# ---------- versets des pages du jour (références choisies, textes tirés des fichiers) ----------
def excerpt_2_186():
    t = fr(2, 186); cut = t.index('quand il Me prie') + len('quand il Me prie')
    return t[:cut] + '…'
DAILY = [(2, 183), (2, 152), (2, 153), (2, 186), (2, 201), (3, 8), (3, 133), (3, 134), (7, 55), (11, 115),
         (13, 28), (14, 40), (16, 97), (17, 24), (20, 25), (21, 89), (25, 74), (33, 41), (33, 56), (40, 60),
         (42, 19), (50, 16), (55, 13), (93, 5), (94, 5), (103, 3), (3, 92), (76, 8), (15, 98), (89, 27)]
def daily_text(s, a):
    if (s, a) == (2, 186): return excerpt_2_186(), '2:186'
    if (s, a) == (89, 27): return fr(89, 27) + ', ' + fr(89, 28), '89:27-28'
    return fr(s, a), f'{s}:{a}'

# ---------- les pages ----------
DAYS_SECTION = {}  # jour -> id de page

def p_guide(n, tablet, ids):
    def item(label, target, pno):
        link = f'href="#{target}"' if tablet else ''
        return f'<a {link} style="display: flex; align-items: baseline; gap: 10px; text-decoration: none; color: {INK}; font-size: 15px; padding: 7px 0"><span>{label}</span><span style="flex: 1; border-bottom: 1px dotted #C9B994"></span><span style="font: 700 13px \'Bricolage Grotesque\', sans-serif; color: {GOLD}">p. {pno}</span></a>'
    toc = ''.join(item(l, t, ids[t]) for l, t in [
        ('Mes intentions pour ce Ramadan', 'intentions'), ('Mon mois d\'un coup d\'œil', 'mois'),
        ('Le menu du ftour', 'ftour'), ('Menus de la semaine', 'menus1'), ('Les 10 dernières nuits', 'nuits'),
        ('Mes jours à rattraper', 'rattrapage'), ('Mon bilan du Ramadan', 'bilan'), ('Et après le Ramadan', 'apres')])
    chips = ''.join(
        f'<a {"href=\"#j%d\"" % d if tablet else ""} style="display: flex; align-items: center; justify-content: center; height: 40px; border-radius: 12px; text-decoration: none; font: 700 15px \'Bricolage Grotesque\', sans-serif; '
        + ('background: #0C2A25; color: #F1D9A6; border: 1px solid #D9A441' if d > 20 else f'background: {CARD}; color: {GREEN}; border: 1px solid {LINE}')
        + f'">{d}</a>' for d in range(1, 31))
    how = ('Touchez un jour ou une rubrique pour y aller. Les onglets à droite de chaque page vous ramènent ici. Pour écrire : ouvrez ce PDF dans une appli de notes (GoodNotes, Notability…) ou dans Fichiers, puis « Annoter ».'
           if tablet else 'Imprimez le planner en entier ou page par page (A4). Gardez-le près de votre tapis de prière ou dans la cuisine, et cochez au fil des jours, au stylo.')
    body = head_light('Ramadan 1448', 'Mon planner', '') + f'''
<p style="margin: 0; font-size: 16px; line-height: 1.55; color: #3E5650">Un mois pour se rapprocher d'Allah, prendre soin de soi et des siens. Ce planner vous accompagne chaque jour : jeûne, prières, dhikr, dou'a, sadaqa et cuisine.</p>
<div style="display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 14px">
  <div style="{CARDS}"><h2 style="{H2}">Sommaire</h2>{toc}</div>
  <div style="display: flex; flex-direction: column; gap: 14px">
    <div style="{CARDS}; background: #FBEDEA; border-color: #F0D3CC"><h2 style="{H2}; color: #9A4F43">Comment l'utiliser</h2><p style="margin: 0; font-size: 14px; line-height: 1.55; color: #5B4440">{how}</p></div>
    <div style="{CARDS}; background: #EEF4F1; border-color: #D5E4DD"><h2 style="{H2}">Et ma lecture du Coran ?</h2><p style="margin: 0; font-size: 14px; line-height: 1.55; color: #3E5650">Elle ne se suit pas ici : votre khatm du Ramadan, seule ou avec vos sœurs, se suit dans l'appli <b>Khatm al-Qur'an</b>. Chaque page vous le rappelle.</p></div>
  </div>
</div>
<div style="{CARDS}"><h2 style="{H2}">Mes 30 jours</h2><div style="display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 8px">{chips}</div>
<div style="display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: {MUTED}"><span style="width: 14px; height: 14px; border-radius: 4px; background: #0C2A25; border: 1px solid #D9A441"></span>Les 10 dernières nuits</div></div>
''' + footer_light(KHATM + "ma part du jour m'attend dans l'appli Khatm", n)
    return light_page(body, gap=16)

def p_intentions(n, tablet, ids):
    cats = [('Ma prière', 'Prier à l\'heure, les sunna, la prière de nuit…'), ('Mes dou\'a', 'Pour moi, ma famille, la oumma…'),
            ('Ma sadaqa', 'Ce que je veux donner, à qui…'), ('Mon cœur', 'Patience, douceur, pardon…'),
            ('Une habitude à laisser', ''), ('Une habitude à prendre', '')]
    grid = ''.join(f'<div style="{NCARD}"><h2 style="{NH2}">{t}</h2><div style="font-size: 12.5px; color: rgba(244,234,214,.6); min-height: 16px">{h}</div>{nightline(3, 26)}</div>' for t, h in cats)
    body = head_night('Ramadan 1448', 'Mes intentions', 'Ce que je confie à Allah pour ce mois') + f'''
<div style="{NCARD}"><h2 style="{NH2}">Mon intention pour ce Ramadan</h2>{nightline(3)}</div>
<div style="position: relative; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px">{grid}</div>
''' + footer_dark(KHATM + "mon khatm du Ramadan se suit dans l'appli Khatm", n)
    return night_page(body, gap=14)

def p_mois(n, tablet, ids):
    cols = ['Jeûne', 'Prières', 'Tarawih', 'Dhikr', 'Sadaqa']
    def row(d):
        night = d > 20
        cells = ''.join(f'<span style="display: flex; justify-content: center">{box(15, GREEN, 4)}</span>' for _ in cols)
        dl = f'<a {"href=\"#j%d\"" % d if tablet else ""} style="text-decoration: none; font: 700 14px \'Bricolage Grotesque\', sans-serif; color: {"#B8741F" if night else GREEN}">{d}{" ✦" if night and d % 2 else ""}</a>'
        return f'<div style="display: grid; grid-template-columns: 38px repeat(5, minmax(0, 1fr)); align-items: center; height: 29px; border-bottom: 1px solid #EFE6D3">{dl}{cells}</div>'
    def half(a, b):
        hd = ''.join(f'<span style="text-align: center">{c}</span>' for c in cols)
        return f'<div style="{CARDS}; gap: 0; padding: 10px 16px 12px"><div style="display: grid; grid-template-columns: 38px repeat(5, minmax(0, 1fr)); padding: 4px 0 8px; font: 700 12px \'Bricolage Grotesque\', sans-serif; color: {GOLD}; border-bottom: 1.5px solid {LINE}"><span>Jour</span>{hd}</div>{"".join(row(d) for d in range(a, b + 1))}</div>'
    body = head_light('Ramadan 1448', "Mon mois d'un coup d'œil") + f'''
<p style="margin: 0; font-size: 14px; color: {MUTED}">Une case par jour, pour voir le chemin parcouru. « Prières » : les 5 prières du jour. ✦ : les nuits impaires.</p>
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px">{half(1, 15)}{half(16, 30)}</div>
<div style="{CARDS}; flex-direction: row; align-items: center; gap: 14px"><h2 style="{H2}; white-space: nowrap">Mon mot du mois</h2><span style="flex: 1; height: 26px; border-bottom: 1px solid #D8C8A6"></span></div>
''' + footer_light(KHATM + "ma part du jour m'attend dans l'appli Khatm", n)
    return light_page(body)

def p_rattrapage(n, tablet, ids):
    rows = ''.join(f'<div style="display: grid; grid-template-columns: 40px minmax(0, 1fr) minmax(0, 1fr) 70px; gap: 14px; align-items: end; height: 38px; border-bottom: 1px solid #EFE6D3"><span style="font: 700 14px \'Bricolage Grotesque\', sans-serif; color: {GOLD}; padding-bottom: 8px">{i}</span><span style="height: 26px; border-bottom: 1px dashed #D8C8A6"></span><span style="height: 26px; border-bottom: 1px dashed #D8C8A6"></span><span style="display: flex; justify-content: center; padding-bottom: 8px">{box(18, "#9A4F43", 5)}</span></div>' for i in range(1, 16))
    body = head_light('Ramadan 1448', 'Mes jours à rattraper') + f'''
<div style="{CARDS}; background: #FBEDEA; border-color: #F0D3CC; flex-direction: row; gap: 14px; align-items: flex-start">
<svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#9A4F43" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="flex: none; margin-top: 2px"><path d="M12 21s-7-4.4-9.2-9A5 5 0 0 1 12 6.5 5 5 0 0 1 21.2 12C19 16.6 12 21 12 21z"></path></svg>
<p style="margin: 0; font-size: 14.5px; line-height: 1.55; color: #5B4440">Notez ici les jours de jeûne à rattraper, sans culpabilité : c'est Allah qui nous a donné cette facilité. Cochez chaque jour rattrapé, avant le prochain Ramadan in châ Allah.</p></div>
<div style="{CARDS}; gap: 0; padding: 10px 20px 14px">
<div style="display: grid; grid-template-columns: 40px minmax(0, 1fr) minmax(0, 1fr) 70px; gap: 14px; padding: 4px 0 8px; font: 700 13px 'Bricolage Grotesque', sans-serif; color: {GOLD}; border-bottom: 1.5px solid {LINE}"><span></span><span>Jour du Ramadan</span><span>Rattrapé le</span><span style="text-align: center">Fait</span></div>{rows}</div>
''' + footer_light(KHATM + "mon khatm du Ramadan se suit dans l'appli Khatm", n)
    return light_page(body)

def p_bilan(n, tablet, ids):
    qs = [('Ce que ce mois m\'a appris', 3), ('Mes plus beaux moments', 2), ('Les habitudes que je garde', 3),
          ('Les dou\'a que je continue de faire', 2), ('Un mot pour moi, au prochain Ramadan', 2)]
    cards = ''.join(f'<div style="{NCARD}"><h2 style="{NH2}">{t}</h2>{nightline(k, 27)}</div>' for t, k in qs)
    body = head_night('Ramadan 1448', 'Mon bilan du Ramadan', 'Alhamdoulillah pour chaque jour de ce mois') + cards + footer_dark(KHATM + "mon khatm se poursuit dans l'appli Khatm", n)
    return night_page(body, gap=12)

def p_apres(n, tablet, ids):
    six = ''.join(f'<div style="display: flex; flex-direction: column; align-items: center; gap: 8px"><span style="width: 52px; height: 52px; border-radius: 50%; border: 2px solid {GREEN}; display: flex; align-items: center; justify-content: center; font: 800 20px \'Bricolage Grotesque\', sans-serif; color: {GREEN}">{i}</span><span style="width: 70px; height: 20px; border-bottom: 1px solid #D8C8A6"></span><span style="font-size: 11px; color: {MUTED}">date</span></div>' for i in range(1, 7))
    body = head_light('Chawwal 1448', 'Et après le Ramadan ?') + f'''
<div style="border-radius: 22px; padding: 26px 28px; background: radial-gradient(120% 120% at 50% 0%, #1A4A41 0%, #0C2A25 70%); color: #F4EAD6; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 6px">
<div style="font: italic 600 46px/1.1 'Cormorant Garamond', serif">Aïd moubarak</div>
<p style="margin: 0; font: italic 500 19px 'Cormorant Garamond', serif; color: #E8B7B0">Qu'Allah accepte notre jeûne, nos prières et nos dou'a.</p></div>
<div style="{CARDS}"><h2 style="{H2}">Mes 6 jours de jeûne de Chawwal</h2><div style="display: flex; justify-content: space-between; padding: 6px 4px 0">{six}</div></div>
<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px">
<div style="{CARDS}"><h2 style="{H2}">Ce que je garde du Ramadan</h2>{lines(5, 27)}</div>
<div style="{CARDS}; background: #EEF4F1; border-color: #D5E4DD"><h2 style="{H2}">Garder le lien avec le Coran</h2>
<p style="margin: 0; font-size: 14px; line-height: 1.55; color: #3E5650">Après le khatm du Ramadan, continuez à votre rythme : un khatm en 1, 2 ou 3 mois, seule ou en groupe avec vos sœurs, dans l'appli <b>Khatm al-Qur'an</b>.</p>
<div style="display: flex; align-items: center; gap: 12px; margin-top: auto"><img src="{LOGO}" alt="" style="width: 44px; height: 44px; border-radius: 11px"><span style="font: 700 15px 'Bricolage Grotesque', sans-serif; color: {GREEN}">Khatm al-Qur'an</span></div></div></div>
<div style="{CARDS}"><h2 style="{H2}">Mes dou'a pour l'année qui vient</h2>{lines(4, 27)}</div>
''' + footer_light(KHATM + "mon prochain khatm m'attend dans l'appli Khatm", n)
    return light_page(body)

# ---------- pages des gabarits ----------
def p_cover(n, tablet, ids): return render(tpl('Main.dc.html'), {})
def p_ftour(n, tablet, ids):
    d = lambda kind, name, tag, text: dict(name=name, tag=tag, text=text, **{k: kind == v for k, v in [('isDates', 'dates'), ('isTea', 'tea'), ('isMoni', 'moni'), ('isFrou', 'frou'), ('isSoup', 'soup'), ('isFruit', 'fruit'), ('isGlass', 'glass')]})
    secs = [
        dict(title='POUR ROMPRE LE JEÛNE', dishes=[d('dates', 'Dattes et lait frais', 'Douceur', "Quelques dattes, un verre de lait frais ou d'eau : la douceur qui ouvre le ftour.")]),
        dict(title='LE MALI À TABLE', dishes=[
            d('tea', 'Kinkeliba', 'Boisson chaude', "Infusion de feuilles de kinkeliba, sucrée à votre goût, avec une touche de menthe ou de citron."),
            d('moni', 'Môni', 'Bouillie', "Bouillie de mil en petites boules, parfumée au citron ou au tamarin, servie tiède, nature ou au lait caillé."),
            d('frou', 'Froufrou', 'Beignets', "Petits beignets ronds et dorés, croustillants dehors, moelleux dedans, à partager tant qu'ils sont chauds.")]),
        dict(title="ET D'AILLEURS", dishes=[
            d('soup', 'Soupe de lentilles corail', 'Chaude', "Lentilles, oignon, carotte et cumin, un filet de citron : réconfortante après une longue journée."),
            d('fruit', 'Salade de fruits à la menthe', 'Fraîche', "Mangue, banane, orange et feuilles de menthe, juste un peu de sucre ou de miel."),
            d('glass', 'Smoothie banane et dattes', 'Pour le suhoor', "Banane, dattes dénoyautées et lait, mixés bien frais : de l'énergie pour la journée.")])]
    return render(tpl('Menu.dc.html'), dict(sections=secs, pageNo=n))

def p_menus(week):
    def f(n, tablet, ids):
        s = tpl('Cuisine.dc.html').replace('Menus de la semaine</h1>', f'Menus de la semaine {week}</h1>')
        s = s.replace('Ramadan 1448 · Cuisine', 'Ramadan 1448 · Cuisine · ' + ['jours 1 à 7', 'jours 8 à 14', 'jours 15 à 21', 'jours 22 à 30'][week - 1])
        return render(s, dict(days=['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'], shops=['Fruits et légumes', 'Frais', 'Épicerie', 'Pour recevoir'], rows=list(range(5)), pageNo=n))
    return f

def p_nuits(n, tablet, ids):
    s = tpl('Nuits.dc.html')
    if tablet:  # nuits cliquables
        s = s.replace('<span style="font: 800 19px \'Bricolage Grotesque\', sans-serif; color: #F4EAD6">Nuit {{n.num}}</span>',
                      '<a href="#j{{n.num}}" style="text-decoration: none; font: 800 19px \'Bricolage Grotesque\', sans-serif; color: #F4EAD6">Nuit {{n.num}}</a>')
    nights = [dict(num=k, star='visible' if k % 2 else 'hidden', bg='rgba(217,164,65,.14)' if k % 2 else 'rgba(244,234,214,.05)', line='rgba(217,164,65,.5)' if k % 2 else 'rgba(244,234,214,.14)') for k in range(21, 31)]
    return render(s, dict(nights=nights, acts=['Qiyam', "Dou'a", 'Dhikr', 'Sadaqa'], lines=[0, 1, 2], duas=[1, 2, 3], pageNo=n))

def p_jour(day):
    def f(n, tablet, ids):
        s = tpl('Jour.dc.html')
        night = day > 20
        badge = ''
        if night:
            star = '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 14 14"><path d="M7 0 l1.8 5.2 l5.2 1.8 l-5.2 1.8 l-1.8 5.2 l-1.8 -5.2 l-5.2 -1.8 l5.2 -1.8 z" fill="#D9A441"></path></svg>' if day % 2 else ''
            badge = f'<span style="display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; background: #0C2A25; color: #F1D9A6; font: 700 13px \'Bricolage Grotesque\', sans-serif; letter-spacing: 0">{star}Nuit {day}{" · impaire" if day % 2 else ""}</span>'
        s = s.replace('Jour <span style="display: inline-block; width: 72px; border-bottom: 2px solid #D8C8A6; height: 34px"></span>', f'Jour {day} {badge}')
        assert f'Jour {day}' in s
        old = re.search(r"« Et quand Mes serviteurs.*?</span></p>", s).group(0)
        t, ref = daily_text(*DAILY[day - 1])
        s = s.replace(old, f'« {html.escape(t, quote=False)} » <span style="color: #B8741F">{ref}</span></p>')
        p = lambda name, **o: dict(dict(name=name, bg='#F4EEE2', ink='#1F5C52', ring='#1F5C52', sunna='visible'), **o)
        dark = dict(bg='#1F5C52', ink='#F4EAD6', ring='#D9A441', sunna='hidden')
        prayers = [p('Fajr'), p('Dhuhr'), p('Asr'), p('Maghrib'), p('Isha'), p('Tarawih', **dark)] + ([p('Qiyam', **dark)] if night else []) + [p('Witr', **dark)]
        if night: s = s.replace('grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 8px', 'grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 7px')
        txt = "ma part de la nuit m'attend dans l'appli Khatm" if night else "ma part du jour m'attend dans l'appli Khatm"
        s = s.replace("ma part du jour m'attend dans l'appli Khatm", txt)
        return render(s, dict(drops=range(8), beads=range(33), lines4=range(3), pageNo=n,
            moods=[dict(label='Fatiguée', bg='#EFE7D8'), dict(label='Bof', bg='#F3EDE2'), dict(label='Bien', bg='#E6EFEA'), dict(label='Sereine', bg='#D9E9E2'), dict(label='Au top', bg='#F4E3BE')],
            prayers=prayers, dhikr=['Dhikr du matin', 'Dhikr du soir', 'Istighfar', 'Salat sur le Prophète ﷺ']))
    return f

# ---------- ordre des pages ----------
PAGES = [('couv', p_cover, 'Couverture'), ('guide', p_guide, 'Sommaire'), ('intentions', p_intentions, 'Intentions'),
         ('mois', p_mois, 'Mon mois'), ('ftour', p_ftour, 'Cuisine')]
PAGES += [(f'menus{w}', p_menus(w), 'Cuisine') for w in range(1, 5)]
PAGES += [(f'j{d}', p_jour(d), 'Jours 1-10' if d <= 10 else 'Jours 11-20') for d in range(1, 21)]
PAGES += [('nuits', p_nuits, '10 nuits')] + [(f'j{d}', p_jour(d), '10 nuits') for d in range(21, 31)]
PAGES += [('rattrapage', p_rattrapage, 'Bilan'), ('bilan', p_bilan, 'Bilan'), ('apres', p_apres, 'Bilan')]
TABS = [('Sommaire', 'guide'), ('Intentions', 'intentions'), ('Mon mois', 'mois'), ('Cuisine', 'ftour'),
        ('Jours 1-10', 'j1'), ('Jours 11-20', 'j11'), ('10 nuits', 'nuits'), ('Bilan', 'rattrapage')]

def nav(pid, group, idx):
    tabs = ''.join(f'<a href="#{t}" class="tab{" on" if l == group else ""}">{l}</a>' for l, t in TABS)
    pn = ''
    if pid.startswith('j'):
        d = int(pid[1:])
        prev = f'<a href="#j{d-1}" class="arr">‹</a>' if d > 1 else '<span class="arr off">‹</span>'
        nxt = f'<a href="#j{d+1}" class="arr">›</a>' if d < 30 else '<span class="arr off">›</span>'
        pn = f'<div class="pn">{prev}<span>Jour<br>{d}</span>{nxt}</div>'
    return f'<nav><img src="{LOGO}" alt="" class="nl">{tabs}{pn}</nav>'

CSS = '''@font-face { font-family: "Hafs"; src: url("%s") format("truetype") }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact }
html, body { margin: 0; padding: 0 }
.pg { position: relative; overflow: hidden; page-break-after: always; break-after: page; display: flex }
.pg:last-child { page-break-after: auto; break-after: auto }
nav { width: 96px; flex: none; background: #0C2A25; display: flex; flex-direction: column; align-items: stretch; gap: 6px; padding: 18px 8px; box-sizing: border-box }
nav .nl { width: 40px; height: 40px; border-radius: 10px; align-self: center; margin-bottom: 10px }
nav .tab { display: flex; align-items: center; justify-content: center; text-align: center; min-height: 60px; padding: 6px 4px; border-radius: 12px; text-decoration: none; color: #F4EAD6; font: 700 13px/1.2 'Bricolage Grotesque', sans-serif; background: rgba(244,234,214,.07); border: 1px solid rgba(217,164,65,.25) }
nav .tab.on { background: #E8B7B0; color: #0C2A25; border-color: #E8B7B0 }
nav .pn { margin-top: auto; display: flex; flex-direction: column; align-items: center; gap: 8px; color: #F1D9A6; font: 700 13px/1.2 'Bricolage Grotesque', sans-serif; text-align: center }
nav .arr { display: flex; align-items: center; justify-content: center; width: 60px; height: 52px; border-radius: 12px; background: #D9A441; color: #0C2A25; font: 800 30px/1 'Bricolage Grotesque', sans-serif; text-decoration: none }
nav .arr.off { background: rgba(244,234,214,.08); color: rgba(244,234,214,.3) }
'''
FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Atkinson+Hyperlegible:wght@400;700&family=Cormorant+Garamond:ital,wght@0,600;1,500;1,600&display=swap">'

def build(tablet):
    ids = {pid: i + 1 for i, (pid, _, _) in enumerate(PAGES)}
    out = []
    for i, (pid, fn, group) in enumerate(PAGES):
        body = fn(i + 1, tablet, ids)
        out.append(f'<section class="pg" id="{pid}" style="width: {890 if tablet else 794}px; height: 1123px">{body}{nav(pid, group, i) if tablet else ""}</section>')
    w = 890 if tablet else 794
    doc = f'<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Mon Ramadan · planner</title>{FONTS}<style>{CSS % HAFS}@page {{ size: {w}px 1123px; margin: 0 }}</style></head><body>{"".join(out)}</body></html>'
    name = 'planner-tablette.html' if tablet else 'planner-imprimer.html'
    os.makedirs(os.path.join(HERE, 'out'), exist_ok=True)
    open(os.path.join(HERE, 'out', name), 'w').write(doc.replace(f'src="{LOGO}"', 'src="../logo.png"'))
    return len(PAGES)

if __name__ == '__main__':
    print(build(False), 'pages', build(True))

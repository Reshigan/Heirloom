# Cuts the Android drawables from brand/identity (made by brand/mark/make.mjs) and the wordmark from the app's own Fraunces.
import re
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import os
repo = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
res = repo + '/native/android/app/src/main/res'
HEAD = '<?xml version="1.0" encoding="utf-8"?>\n<!-- Generated from brand/identity/%s (brand/mark/make.mjs). Do not draw by hand. %s -->\n'

def shapes(name):
    s = open(f'{repo}/brand/identity/{name}').read()
    c = re.search(r'<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)" fill="(#\w+)"', s).groups()
    paths = re.findall(r'<path d="([^"]+)" fill="none" stroke="(#\w+)" stroke-width="([\d.]+)"', s)
    return c, paths

def vector(src, note, dp, scale, one=None, spot=None):  # one: every shape in this one colour; spot: the dot alone in this colour
    (cx, cy, r, fill), paths = shapes(src)
    cx, cy, r = float(cx), float(cy), float(r)
    dot = f'M{cx - r:.2f} {cy:.2f}a{r:.2f} {r:.2f} 0 1 0 {2 * r:.2f} 0a{r:.2f} {r:.2f} 0 1 0 {-2 * r:.2f} 0Z'
    out = HEAD % (src, note) + f'<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="{dp}dp" android:height="{dp}dp" android:viewportWidth="48" android:viewportHeight="48">\n'
    out += f'    <group android:pivotX="24" android:pivotY="24" android:scaleX="{scale}" android:scaleY="{scale}">\n'
    out += f'        <path android:fillColor="{(one or spot or fill).upper()}" android:pathData="{dot}" />\n'
    for d, stroke, w in paths:
        out += f'        <path android:strokeColor="{(one or stroke).upper()}" android:strokeWidth="{w}" android:strokeLineJoin="round" android:pathData="{d}" />\n'
    return out + '    </group>\n</vector>\n'

# Launch: Android 12 cuts the icon to a circle two thirds of its box.
MARK = 0.58
open(res + '/drawable/mark.xml', 'w').write(vector('mark.svg', f'Held at {MARK}: it reaches 91.5dp of the 96dp launch circle, and was shot whole at that (0.66 was cut).', 288, MARK))
# Beside the wordmark, 24dp and under: the dot and two heavier rings.
open(res + '/drawable/mark_small.xml', 'w').write(vector('mark-small.svg', 'The cut for small sizes, beside the wordmark.', 24, 1))
# On the book's cover on screen: ink rings, and the brown dot that print replaces with ink.
open(res + '/drawable/mark_small_paper.xml', 'w').write(vector('mark-small-ink.svg', 'The small cut on paper, on screen: the dot is brown.', 24, 1, spot='#8a4f1c'))
# In the printed book: the small ink cut as it is, set before the name by Book.kt.
os.makedirs(res + '/raw', exist_ok=True)
open(res + '/raw/mark_small_ink.svg', 'w').write(open(repo + '/brand/identity/mark-small-ink.svg').read())
# Launcher: a mask shows the middle 72 of 108. The small cut (two rings) spans 62% of what shows, as in icon.svg.
ICON = round(0.62 * 72 / 108, 4)
open(res + '/drawable/ic_launcher_foreground.xml', 'w').write(vector('icon.svg', 'Adaptive foreground: 44.6dp of 108, inside the 66dp safe zone.', 108, ICON))
# The same cut in one colour, for themed icons: the system supplies the colour.
open(res + '/drawable/ic_launcher_monochrome.xml', 'w').write(vector('icon.svg', 'The launcher icon in one colour, for themed icons.', 108, ICON, one='#ffffff'))

# The wordmark: Fraunces at weight 400, set at 24dp in the splash screen's 200x80dp branding slot.
font = instancer.instantiateVariableFont(TTFont(res + '/font/fraunces.ttf'), {'wght': 400})
upm, cap = font['head'].unitsPerEm, font['OS/2'].sCapHeight
glyphs, cmap, hmtx = font.getGlyphSet(), font.getBestCmap(), font['hmtx']
names = [cmap[ord(c)] for c in 'Heirloom']
k = 24 / upm
track = -0.01 * 24  # the wordmark's tracking, -0.01em
width = sum(hmtx[n][0] for n in names) * k + track * (len(names) - 1)
x, base, d = (200 - width) / 2, 40 + cap * k / 2, ''
for n in names:
    pen = SVGPathPen(glyphs, ntos=lambda v: f'{v:.2f}')
    glyphs[n].draw(TransformPen(pen, (k, 0, 0, -k, x, base)))
    d += pen.getCommands()
    x += hmtx[n][0] * k + track
open(res + '/drawable/wordmark.xml', 'w').write(
    '<?xml version="1.0" encoding="utf-8"?>\n<!-- "Heirloom" in Fraunces 400 at 24dp, tracked -0.01em, bone, as outlines: a launch window cannot set type. -->\n'
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="200dp" android:height="80dp" android:viewportWidth="200" android:viewportHeight="80">\n'
    f'    <path android:fillColor="#F2E6D0" android:pathData="{d}" />\n</vector>\n')
print('cap/em', cap / upm, 'wordmark width', width, 'axes', [a.axisTag for a in TTFont(res + '/font/fraunces.ttf')['fvar'].axes])

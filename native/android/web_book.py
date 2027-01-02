# Reads the web's printed book (the master) into app/src/test/resources/web-book.json, which BookPrintTest holds the phone's book to:
# for each page the words of every line, the height of its middle and whether it is set in Fraunces (a line box over 22pt: the text face's are 20pt at most), and every mark on it as a box of ink in points. Needs poppler (pdftotext, pdftoppm), Pillow and numpy.
# python3 native/android/web_book.py path/to/web/book.pdf
import html, json, os, re, subprocess, sys, tempfile
import numpy as np
from PIL import Image

S = 4  # pixels a point; BookPrintTest renders at the same
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'app/src/test/resources/web-book.json')

def boxes(dark):  # rows of ink, cut where 14pt of white lies between two marks; each box drawn tight
    found, rows = [], np.flatnonzero(dark.any(axis=1))
    for band in np.split(rows, np.flatnonzero(np.diff(rows) > 1) + 1):
        cols = np.flatnonzero(dark[band[0]:band[-1] + 1].any(axis=0))
        for run in np.split(cols, np.flatnonzero(np.diff(cols) > 14 * S) + 1):
            ys = band[0] + np.flatnonzero(dark[band[0]:band[-1] + 1, run[0]:run[-1] + 1].any(axis=1))
            found.append([round(v / S, 2) for v in (run[0], ys[0], run[-1] + 1, ys[-1] + 1)])
    return found

with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(['pdftoppm', '-r', str(72 * S), '-gray', sys.argv[1], tmp + '/p'], check=True)
    text = subprocess.run(['pdftotext', '-bbox-layout', sys.argv[1], '-'], check=True, capture_output=True).stdout.decode().split('<page ')[1:]
    pages = []
    for i, name in enumerate(sorted(os.listdir(tmp))):
        lines = [[' '.join(html.unescape(w) for w in re.findall(r'<word [^>]*>([^<]*)</word>', words)), round((float(top) + float(bottom)) / 2, 1), float(bottom) - float(top) > 22]
                 for top, bottom, words in re.findall(r'<line xMin="[\d.]+" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">(.*?)</line>', text[i], re.S)]
        pages.append({'lines': lines, 'ink': boxes(np.asarray(Image.open(f'{tmp}/{name}')) < 128)})
json.dump({'about': 'Made by native/android/web_book.py from the web\'s printed book. Do not edit by hand.', 'pages': pages}, open(out, 'w'), ensure_ascii=False, indent=0)
print(len(pages), 'pages,', sum(len(p['ink']) for p in pages), 'marks')

"""Record a fixed print edition from its two PDFs. Optionally publish the private files to R2."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

catalog = Path(__file__).with_name('editions.json')
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('book')
parser.add_argument('directory', type=Path, help='directory with interior.pdf and cover.pdf')
parser.add_argument('--upload', action='store_true', help='upload the two files to the private press bucket')
args = parser.parse_args()
books = json.loads(catalog.read_text())
if args.book not in books:
    parser.error('Choose a book in editions.json')
book = books[args.book]

def info(path):
    env = {**os.environ, 'LC_ALL':'C'}
    def read(*flags):
        return subprocess.check_output(['pdfinfo', *flags, str(path)], text=True, env=env)
    count = int(re.search(r'^Pages:\s+(\d+)', read(), re.M)[1])
    sizes = re.findall(r'\bsize:\s+([\d.]+) x ([\d.]+) pts', read('-f','1','-l',str(count)))
    if len(sizes) != count or len(set(sizes)) != 1:
        parser.error(f'Check the page dimensions of {path}')
    return count, tuple(map(float, sizes[0]))

directory = args.directory.resolve()
pages, trim = info(directory/'interior.pdf')
wrap, (width,height) = info(directory/'cover.pdf')
if wrap != 1 or pages%2 or not 24 <= pages <= 800:
    parser.error('Expected one wrap and an even number of interior pages')
expected = tuple(int(n)*.72 for n in book['sku'].split('.')[0].split('X'))
if any(abs(a-b)>.5 for a,b in zip(trim,expected)):
    parser.error(f'Expected {expected} pt interior, found {trim}')
files = {}
for name in ('interior','cover'):
    path = directory/(name+'.pdf')
    with path.open('rb') as source:
        digest = hashlib.file_digest(source,'sha256').hexdigest()
    files[name] = dict(sha256=digest,size=path.stat().st_size)
    if args.upload:
        subprocess.run(['npx','--yes','wrangler@4.176.0','r2','object','put',
                        f'history-dog-private/editions/{digest}.pdf','--file',str(path),
                        '--remote','--content-type','application/pdf'], check=True)
book.update(pages=pages,cover=dict(width=width,height=height),files=files)
book.pop('revision',None)
book['revision'] = hashlib.sha256(json.dumps(book,sort_keys=True).encode()).hexdigest()
catalog.write_text(json.dumps(books,indent=2,ensure_ascii=False)+'\n')
print(book['title'], pages, 'pages', book['revision'])

"""Private, networkless PDF generation. One immutable press master per image."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from uuid import UUID

import pymupdf as pdf

FILES = {'reading':'reading.pdf','cover':'cover.pdf','interior':'interior.pdf','pages':'pages.bin'}
revision = json.loads(Path('build/approved.json').read_text())['revision']

def render(job, output):
    if job['config']['revision'] != revision:
        raise ValueError('Source revision changed')
    path = output/'selection.json'
    path.write_text(json.dumps(job['config']))
    subprocess.run([sys.executable, '-B', 'book/custom.py', 'preview', '--prepared',
                    '--config', str(path), '--output', str(output), '--date', job['date']],
                   check=True, timeout=240, capture_output=True)
    path.unlink()
    manifest = json.loads((output/'manifest.json').read_text())
    offsets = {}
    # One file with an offset per page, so a phone fetches just the spread in view.
    with (output/'pages.bin').open('wb') as file:
        for pdfname, is_cover in [('reading.pdf',False), ('cover.pdf',True)]:
            with pdf.open(output/pdfname) as doc:
                # The preview indexes printed folios, with a separate wrap view.
                pages = doc if is_cover else doc.pages(1, len(doc)-1)
                for n, page in enumerate(pages, 1):
                    scale = (2200 if is_cover else 1400)/page.rect.width
                    image = page.get_pixmap(matrix=pdf.Matrix(scale,scale),alpha=False)
                    data = image.tobytes('jpeg',jpg_quality=88)
                    offsets['cover' if is_cover else str(n)]=[file.tell(),len(data)]
                    file.write(data)
    manifest['images']=offsets
    # Preserve exact byte counts independently of the container's HTTP proxy.
    manifest['sizes']={key:(output/name).stat().st_size for key,name in FILES.items()}
    (output/'manifest.json').write_text(json.dumps(manifest))
    return manifest

class Press(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        n = int(self.headers.get('Content-Length','0'))
        if self.path != '/build' or not 0<n<=65536:
            return self.send_error(400)
        job = json.loads(self.rfile.read(n))
        if str(UUID(job['id']))!=job['id']: return self.send_error(400)
        if job['config']['revision'] != revision: return self.send_error(409)
        if self.server.last: self.server.last.cleanup()
        self.server.last=tempfile.TemporaryDirectory()
        self.server.job=job['id']
        try:
            result = json.dumps(render(job,Path(self.server.last.name))).encode()
        except subprocess.TimeoutExpired:
            self.server.last.cleanup()
            return self.send_error(504)
        except Exception:
            self.server.last.cleanup()
            return self.send_error(422)
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(result)))
        self.end_headers()
        self.wfile.write(result)

    def do_GET(self):
        if self.path=='/health':
            self.send_response(200)
            self.end_headers()
            self.wfile.write(revision.encode())
            return
        name = self.path.rsplit('/',1)[-1]
        if name not in FILES or not self.server.last or self.path!='/file/'+self.server.job+'/'+name:
            return self.send_error(404)
        path=Path(self.server.last.name)/FILES[name]
        if not path.is_file(): return self.send_error(404)
        # Keep the file for a proxy retry. The next build removes the private
        # directory before rendering another customer's edition.
        with path.open('rb') as file:
            self.send_response(200)
            self.send_header('Content-Length',str(path.stat().st_size))
            self.end_headers()
            shutil.copyfileobj(file,self.wfile)

if __name__=='__main__':
    os.umask(0o077)
    if sys.argv[1:] == ['serve']:
        server=HTTPServer(('0.0.0.0',8080),Press)
        server.last=None
        server.serve_forever()
    elif sys.argv[1:]==['render']:
        render(json.load(sys.stdin),Path('/out'))
    else: raise SystemExit('Use serve or render')

"""Print the reviewed manuscript. Public wiki history enters only by explicit approval."""
from pathlib import Path
from hashlib import sha256
import difflib
import json
import sys

ROOT = Path(__file__).resolve().parents[1]
book = ROOT / 'book'
publication = book / 'publication.json'
family_path = book / 'family.json'
read = lambda path: json.loads(path.read_text(encoding='utf8'))
def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2)+'\n', encoding='utf8')

def approved(family, policy):
    return {key: subject for key,subject in family.items()
            if key not in policy['exclude'] and subject.get('print', True)}

def catalog():
    family, policy = read(family_path), read(publication)
    generated = json.loads((ROOT/'site/family.js').read_text().split('const family = ',1)[1].strip().removesuffix(';'))
    subjects = []
    for slug, article in approved(family, policy).items():
        kind = article.get('kind','russell')
        category = {'human':'Humans','horse':'Horses','pig':'Pigs','dog':'Other Dogs',
                    'russell':'The Russell Dynasty'}.get(kind, 'Other Animals')
        subjects.append(dict(id=slug, name=article['name'], thumbnail=generated[slug]['thumbnail'],
            href='/wiki/'+slug, category=policy['categories'].get(slug,category)))
    covers = []
    for key, cover in read(book/'covers.json').items():
        source = (ROOT/cover['file']).resolve()
        if not source.is_relative_to(ROOT/'include') or not source.is_file():
            raise ValueError(f'Check cover artwork for {key}')
        covers.append(dict(id=key, name=cover['name'], src=cover['src']))
    # Bind each build to the reviewed files, never to an unversioned live wiki.
    files = [ROOT/'master.tex', ROOT/'orders/renderer.py', ROOT/'Dockerfile']
    for folder in ['book','include','site/comics','site/plates','site/fonts','site/wiki']:
        files.extend(p for p in (ROOT/folder).rglob('*') if p.is_file() and '__pycache__' not in p.parts and p.suffix!='.md')
    files.extend(ROOT.glob('site/wiki*.css'))
    fingerprint = sha256()
    for path in sorted(files):
        if path.is_file():
            fingerprint.update(path.relative_to(ROOT).as_posix().encode()+b'\0')
            fingerprint.update(sha256(path.read_bytes()).digest())
    dump(ROOT/'build/approved.json', dict(revision=fingerprint.hexdigest(), subjects=subjects,covers=covers))

def review(action, slug=None, revision=None):
    exports = ROOT/'build/wiki-exports'
    history = read(max(exports.glob('*/history.json')))
    family, policy = read(family_path), read(publication)
    if action == 'approve' and (slug not in family or not revision or not revision.isdigit()):
        raise SystemExit('Choose SLUG and REVISION from make print-review')
    last = {item['slug']:item for item in history if not revision or str(item['id']) == revision}
    if slug and slug not in last:
        raise SystemExit('Revision not present for this article in the latest export')
    for key, current in family.items():
        if slug and key != slug or key not in last:
            continue
        latest = last[key]
        if action != 'approve' and (latest['id'] <= policy['approvals'].get(key,0)
                                    or latest['kind'] in ('original','repository') and latest['article']==latest.get('seed')):
            continue
        proposal = latest['article']
        # Only the editable text travels back from the wiki. Keep local image paths and IDs.
        updated = dict(current)
        for field in ['name','role','alt','lead','facts','sections']:
            if field in current and field in proposal:
                updated[field] = proposal[field]
        if 'references' in current:
            updated['references'] = {k:current['references'].get(k,[]) for k in ['lead',*updated['sections']]}
        if 'gallery' in current:
            updated['gallery'] = [dict(photo,caption=proposal.get('captions',{}).get(photo['file'],photo['caption']))
                                  for photo in current['gallery']]
        if action == 'approve':
            if any(c in updated['name'] for c in '\\^~\n\r'):
                raise SystemExit('Review this name locally before including it as a typeset heading.')
            family[key] = updated
            policy['approvals'][key] = latest['id']
            policy['exclude'] = [s for s in policy['exclude'] if s != key]
            dump(family_path,family)
            dump(publication,policy)
            print(f'Prepared {key} #{revision} for source review. Check git diff before publishing.')
        elif updated != current:
            lines = lambda x: json.dumps(x,indent=2,ensure_ascii=False).splitlines(True)
            print(''.join(difflib.unified_diff(lines(current),lines(updated),key,f"{key} REVISION={latest['id']}")))
    if action != 'approve':
        print('Choose a reviewed change with make approve-article SLUG=name REVISION=number.')

if __name__ == '__main__':
    if len(sys.argv)==1: catalog()
    else: review(*sys.argv[1:])

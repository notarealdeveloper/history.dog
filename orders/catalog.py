"""Print the reviewed manuscript. Public wiki history enters only by explicit approval."""
from pathlib import Path
from hashlib import sha256
import difflib
import json
import re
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
            if subject.get('kind') != 'unidentified' and key not in policy['exclude'] and subject.get('print', True)}

def catalog():
    family, policy = read(family_path), read(publication)
    generated = json.loads((ROOT/'site/family.js').read_text().split('const family = ',1)[1].strip().removesuffix(';'))
    subjects = []
    for slug, article in approved(family, policy).items():
        kind = article.get('kind','russell')
        if kind == 'animal':
            kind = article['facts'].get('Species','').lower()
        category = {'human':'Humans','horse':'Horses','pig':'Pigs','dog':'Other Dogs',
                    'russell':'The Russell Dynasty'}.get(kind, 'Other Animals')
        subjects.append(dict(id=slug, name=generated[slug]['name'], thumbnail=generated[slug]['thumbnail'],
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

def reader_entry(key, article, family):
    """Convert a named animal using only photographs already in the archive."""
    if not re.fullmatch(r'entry-[a-z]+(?:-[a-z]+)*', key) or article.get('kind') != 'animal':
        raise ValueError('Expected a reader-created animal')
    album = family['unidentified']
    first = album['portrait'][0]+'.webp'
    photos = {first:dict(file=first, caption=album['role'])}
    photos.update({photo['file']:photo for photo in album.get('gallery', [])})
    files = article.get('identified')
    if not isinstance(files, list) or not files:
        raise ValueError('No identified photograph remains')
    plates = (ROOT/'site/plates').resolve()
    for file in files:
        if (not isinstance(file, str) or not re.fullmatch(r'[a-z0-9-]+\.webp', file)
                or file not in photos or (plates/file).resolve().parent != plates
                or not (plates/file).is_file()):
            raise ValueError('Choose a current photograph from Unidentified Animals')
    if len(set(files)) != len(files):
        raise ValueError('Repeated photograph')
    # The editable wiki cannot add citations to an album. Never import a
    # visitor-supplied path, crop, source ID, HTML fragment or print policy.
    entry = dict(kind='animal', portrait=[Path(files[0]).stem, 0, 0, 1])
    for field in ('name','role','lead'):
        value = article.get(field)
        if not isinstance(value, str) or not value.strip():
            raise ValueError('Missing '+field)
        entry[field] = value
    for field in ('facts','sections'):
        values = article.get(field)
        if not isinstance(values, dict) or not all(isinstance(v, str) for v in values.values()):
            raise ValueError('Check '+field)
        entry[field] = values
    entry['references'] = {heading:[] for heading in ('lead', *entry['sections'])}
    if article.get('references') != entry['references']:
        raise ValueError('Animal albums cannot introduce citation sources')
    if len(files) > 1:
        entry['gallery'] = [photos[f] for f in files[1:]]
    return entry

def review(action, slug=None, revision=None):
    exports = ROOT/'build/wiki-exports'
    history = read(max(exports.glob('*/history.json')))
    family, policy = read(family_path), read(publication)
    if action == 'approve' and (not slug or not revision or not revision.isdigit()):
        raise SystemExit('Choose SLUG and REVISION from make print-review')
    last = {item['slug']:item for item in history if not revision or str(item['id']) == revision}
    if slug and slug not in last:
        raise SystemExit('Revision not present for this article in the latest export')
    created = {item['slug'] for item in history if item.get('version') == 1
               and item.get('seed') is None and item.get('kind') == 'identify'}
    for key, latest in last.items():
        if slug and key != slug:
            continue
        current = family.get(key)
        if action != 'approve' and (latest['id'] <= policy['approvals'].get(key,0)
                                    or latest['kind'] in ('original','repository') and latest['article']==latest.get('seed')):
            continue
        proposal = latest['article']
        # Only the editable text travels back from the wiki. Keep local image paths and IDs.
        if current is None:
            try:
                if key not in created:
                    raise ValueError('No reader-created first revision')
                updated = reader_entry(key, proposal, family)
            except ValueError as error:
                message = f"Withheld {key!r} REVISION={latest['id']}: {error}"
                if action == 'approve':
                    raise SystemExit(message) from error
                print(message)
                continue
            current = {}
        else:
            updated = dict(current)
        for field in ['name','role','alt','lead','facts','sections']:
            if field in current and field in proposal:
                updated[field] = proposal[field]
        # An unchanged placeholder is derived from manuscript order. Leave the
        # source name empty until the family approves an actual identification.
        if proposal.get('reference') and updated['name'] == 'Unidentified ' + proposal['reference']:
            updated['name'] = ''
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
            if not current:
                policy['categories'].setdefault(key, 'Other Animals')
            policy['exclude'] = [s for s in policy['exclude'] if s != key]
            dump(family_path,family)
            dump(publication,policy)
            print(f'Prepared {key} #{revision} for source review. Check git diff before publishing.')
        elif updated != current:
            lines = lambda x: (json.dumps(x, indent=2, ensure_ascii=False)+'\n').splitlines(True) if x else []
            print(''.join(difflib.unified_diff(lines(current),lines(updated),key,f"{key} REVISION={latest['id']}")))
    if action != 'approve':
        print('Choose a reviewed change with make approve-article SLUG=name REVISION=number.')

if __name__ == '__main__':
    if len(sys.argv)==1: catalog()
    else: review(*sys.argv[1:])

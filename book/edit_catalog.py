"""Index published text by source, so readers and reviewers see the same passage."""
import json
from ast import literal_eval
import re
from html import unescape

from web import ROOT, bookends, read_stories, write

site = ROOT / 'site'


def text(markup):
    markup = re.sub(r'<sup>.*?</sup>', '', markup)
    return unescape(re.sub('<[^>]*>', '', markup.replace('<br>', '\n'))).strip()


def passages(story):
    if 'continuations' in story:
        for n, part in enumerate([story, *story['continuations'].values()], 1):
            for label, original in spread_passages(part):
                yield f'Part {n} · {label}', original
    else:
        yield from spread_passages(story)


def spread_passages(story):
    if 'caption' in story:
        yield 'Caption', story['caption']
    if 'introduction' in story:
        yield 'Introduction', story['introduction']
    markup = story.get('intro', '') + story['html']
    titles = iter(re.findall(r'<h3>(.*?)</h3>', markup))
    for i, block in enumerate(re.findall(r'<p(?: [^>]*)?>(.*?)</p>', markup, re.S), 1):
        original = text(block)
        if 'sitters' in story or 'pages' in story:
            label = text(next(titles))
        else:
            words = ' '.join(original.split())
            label = f'{i}. ' + (words if len(words) <= 54 else words[:50].rsplit(' ', 1)[0] + '…')
        yield label, original


def build():
    catalog = {}

    def add(page, heading, url, source, entries):
        fields = [{'label': label, 'text': value} for label, value in entries]
        if not fields or any(not field['text'] or len(field['text']) > 1200 for field in fields):
            raise ValueError(f'Check the passages for {page}')
        catalog[page] = dict(heading=heading, url='https://history.dog/' + url,
                             source=source, fields=fields)

    family = json.loads((ROOT / 'book/family.json').read_text())
    for key, dog in family.items():
        add('wiki/' + key, dog['name'], 'wiki/' + key, 'book/family.json', [
            ('Introduction', dog['lead']), *dog['sections'].items(),
            ('Name', dog['name']), ('Portrait caption', dog['role']), *dog['facts'].items()
        ])
    ends = bookends()
    add('wiki', 'The Encyclopedia', 'wiki/', 'book/front.tex', [('Family names', text(ends['surnames']))])
    add('about', 'About the archive', '#about', 'book/front.tex', [
        ('Portrait caption', '\n'.join(map(text, ends['caption']))),
        ('Family names', text(ends['surnames'])),
    ])
    catalog['about']['fields'].append(dict(label='Yogi’s last word', source='master.tex',
                                           text='\n'.join(map(text, ends['quote']))))

    archive = (site / 'archive.js').read_text()
    home = (site / 'index.html').read_text()
    eras = set()
    for key, story in read_stories().items():
        ref = '#story/' + key if 'caption' in story else '#' + key
        add('story/' + key, story['title'], ref, story['source'], passages(story))
        if 'era' not in story or story['era'] in eras:
            continue
        eras.add(story['era'])
        if key == 'petie':
            fields = [(label, text(re.search(fr'id="{name}">([^<]*)<', home)[1]))
                      for label, name in [('Introduction', 'summary'), ('Date', 'date'), ('Place', 'place')]]
            add('hero/' + key, story['era'], '#' + key, 'site/index.html', fields)
        else:
            opening = re.search(rf"(?:id:\s*'{key}'|\b{key}:\s*\{{)[^}}]*?summary:\s*(['\"])(.*?)\1\s*[,\n}}]", archive)
            if not opening:
                raise ValueError(f'Use a literal summary in site/archive.js for {key}')
            ref = ('#generation/' if 'snapshots' in story else '#') + key
            value = literal_eval(opening[1] + opening[2] + opening[1])
            add('hero/' + key, story['era'], ref, 'site/archive.js', [('Introduction', value)])
    return catalog


if __name__ == '__main__':
    write(site / 'edit-catalog.json', json.dumps(build(), ensure_ascii=False, indent=2) + '\n')

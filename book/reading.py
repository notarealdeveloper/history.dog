"""Make a compact reading copy without re-typesetting pages or losing links."""
from pathlib import Path
import sys
import pymupdf as pdf


def structure(doc):
    return (doc.get_toc(), [
        (p.rect, p.get_text(), [(a['kind'], a.get('page'), a.get('nameddest'),
                                a.get('uri'), a['from']) for a in p.get_links()])
        for p in doc])


def compact_images(doc, *, quality=82):
    """Compress each image reference once, including shared album crops."""
    # Keep the fonts, masks, annotations and drawings intact. In this
    # book only the 909 dpi album panorama needs a lower resolution.
    images = {image[0]:image for page in doc for image in page.get_images(full=True)}
    for ref, image in images.items():
        panorama = image[2:4] == (7524, 1254)
        if image[5] not in ('DeviceRGB', 'ICCBased') or (image[8] != 'FlateDecode' and not panorama):
            continue
        bitmap = pdf.Pixmap(doc, ref)
        # Chrome embeds RGB photographs with an ICC profile on native article pages.
        # Keep that profile on the PDF image and skip other color spaces.
        if image[5] == 'ICCBased' and not bitmap.colorspace.name.startswith('ICCBased(RGB,'):
            continue
        if panorama:
            bitmap.shrink(1)
        encoded = bitmap.tobytes('jpeg', jpg_quality=quality)
        if len(encoded) >= len(doc.xref_stream_raw(ref)):
            continue
        doc.update_stream(ref, encoded, compress=False)
        doc.xref_set_key(ref, 'Width', str(bitmap.width))
        doc.xref_set_key(ref, 'Height', str(bitmap.height))
        doc.xref_set_key(ref, 'Filter', '/DCTDecode')
        doc.xref_set_key(ref, 'DecodeParms', 'null')


def link_publications(doc, family):
    """Keep the approved bibliography links live when article leaves become PDF forms."""
    headings = {title: number - 1 for _, title, number in doc.get_toc()}
    for article in family.values():
        start = headings.get(article["name"])
        if start is None or not article.get("publicationLinks"):
            continue
        for label, uri in article["publicationLinks"].items():
            if not uri.startswith("https://"):
                raise ValueError("Publication links must use HTTPS")
            found = False
            for n in range(start, start + len(article["printLeaves"])):
                page = doc[n]
                for rect in page.search_for(label):
                    page.insert_link({"kind": pdf.LINK_URI, "from": rect, "uri": uri})
                    found = True
            if not found:
                raise ValueError("Publication link label missing in " + article["name"] + ": " + label)


def prepare(source, output):
    if source.resolve() == output.resolve():
        raise ValueError('Keep the press original separate.')
    from encyclopedia import read_print_family
    with pdf.open(source) as doc:
        link_publications(doc, read_print_family())
        original = structure(doc)
        # Keep the public download compact without resampling article text.
        compact_images(doc, quality=76)
        doc.save(output, garbage=3, deflate=True, use_objstms=1)
    with pdf.open(output) as doc:
        if structure(doc) != original:
            raise ValueError('Reading copy changed the text, bookmarks or links.')
        if output.stat().st_size >= 25 * 1024 * 1024:
            raise ValueError('Reading copy exceeds the Cloudflare asset limit.')
        print(f'Checked {len(doc)} pages and {sum(len(p.get_links()) for p in doc)} links in {output}.')


if __name__ == '__main__':
    prepare(Path(sys.argv[1]), Path(sys.argv[2]))

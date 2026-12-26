"""Arrange reviewed plates by their subjects, retaining each reviewed photograph on every sitter’s profile."""
import json
from pathlib import Path

from subjects import group

ROOT = Path(__file__).resolve().parents[1]
SECTIONS = {"humans": "The Humancyclopedia", "otherAnimals": "Live Stock Photos", "places": "Places"}
SUPPLEMENT = "Supplementary Materials"
SUBTITLE = "Pictures without dogs"


def organize(family):
    editorial = json.loads((ROOT / "book/supplement.json").read_text())
    titles = json.loads((ROOT / "group-titles.json").read_text())
    for slug, photos in editorial["additional"].items():
        if slug in family:
            family[slug].setdefault("gallery", []).extend(photos)
    candidates = {}
    for slug, subject in family.items():
        portrait = subject.get("portrait", [])
        photos = list(subject.get("gallery", [])) + list(subject.get("linkedPhotos", []))
        if len(portrait) == 4:
            photos.insert(0, {"file": portrait[0] + ".webp", "caption": subject["role"]})
        for photo in photos:
            candidates.setdefault(photo["file"], []).append(slug)

    owners = {file: editorial["owners"].get(file, slugs[0]) for file, slugs in candidates.items()}
    for file, owner in owners.items():
        if owner not in candidates[file]:
            raise ValueError(f"Missing print plate {file} on {owner}")
    def titled(photo):
        file = photo["file"]
        title = titles.get(editorial["source"].get(file, file))
        caption = photo["caption"]
        if title and title.rstrip(".") != caption.rstrip(".") and not caption.startswith(title):
            caption = title + ". " + caption
        return dict(photo, caption=caption)

    for slug, subject in family.items():
        def mounted(photo):
            photo = titled(photo)
            if owners[photo["file"]] != slug:
                photo["repeated"] = True
            return photo

        if group(slug, subject) not in SECTIONS:
            seen = set()
            for field in ("gallery", "linkedPhotos"):
                if field in subject:
                    photos = []
                    for photo in subject[field]:
                        file = photo["file"]
                        if file in editorial["retired"] or file in seen:
                            continue
                        seen.add(file)
                        photos.append(mounted(photo))
                    subject[field] = photos
            continue

        portrait = subject.get("portrait", [])
        photos = list(subject.pop("gallery", [])) + list(subject.pop("linkedPhotos", []))
        if portrait:
            photos.insert(0, {"file": portrait[0] + ".webp", "caption": subject["role"]})
        unique = {}
        for photo in photos:
            if photo["file"] not in editorial["retired"]:
                unique.setdefault(photo["file"], mounted(photo))
        if unique:
            first = next(iter(unique))
            front = unique.pop(first)
            subject["portrait"] = [first.removesuffix(".webp"), 0, 0, 1]
            subject["role"] = front["caption"]
            if front.get("repeated"):
                subject["portraitRepeated"] = True
        else:
            subject.pop("portrait", None)
        subject["gallery"] = list(unique.values())
    return family

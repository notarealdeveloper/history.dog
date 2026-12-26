"""One manuscript order and eligibility policy for every printed edition."""
import json
from pathlib import Path
import re

GROUP_DEFAULTS = {"humans": True, "otherAnimals": True, "otherDogs": True, "places": True}
GROUPS = tuple(GROUP_DEFAULTS)
POLICY = Path(__file__).with_name("publication.json")
# Stable article IDs keep the dynasty together even when a breed or title changes.
CORE = frozenset(("petie", "charles", "mickey", "piper", "whiskers",
                  "yogi", "buddy", "jack", "archie"))
PLACEHOLDER = re.compile(
    r"^(?:(?:the\s+)?(?:unidentified|unnamed|unknown|unassigned|anonymous|nameless)\b"
    r"|(?:[\w -]+)?#\s*\d+\b|\[\[|\?+$)", re.I)


def group(slug, article):
    kind = article.get("kind", "").casefold()
    facts = article.get("facts", {})
    species = facts.get("Species", kind).casefold()
    breed = facts.get("Breed", "")
    if slug in CORE or kind == "russell" or re.search(r"\bjack[ -]russell\b", breed, re.I):
        return "core"
    if kind == "place":
        return "places"
    if kind == "human" or species == "human":
        return "humans"
    if kind == "dog" or species == "dog":
        return "otherDogs"
    return "otherAnimals"


def eligible(family, policy=None):
    """Never print a numbered sitter or upload desk, even after web numbering."""
    if policy is None:
        policy = json.loads(POLICY.read_text(encoding="utf-8"))
    names = policy.get("printNames", {})
    reviewed = {}
    for slug, article in family.items():
        if (slug == "unidentified" or article.get("kind") == "unidentified"
                or slug in policy.get("exclude", ()) or not article.get("print", True)):
            continue
        name = names.get(slug, article.get("name", "")).strip()
        if not name or PLACEHOLDER.match(name) or not any(c.isalpha() for c in name):
            continue
        reviewed[slug] = dict(article, name=name)
    return reviewed


def print_subjects(family, policy=None):
    """Include approved albums from the live wiki without creating duplicate web profiles."""
    if policy is None:
        policy = json.loads(POLICY.read_text(encoding="utf-8"))
    albums = policy.get("printOnly", {})
    if policy.get("groupAlbums"):
        groups = json.loads(POLICY.with_name(policy["groupAlbums"]).read_text(encoding="utf-8"))
        if groups.keys() & albums.keys():
            raise ValueError("An album appears twice in the publication policy.")
        albums = {**albums, **groups}
    if albums.keys() & family.keys():
        raise ValueError("A print album now has a manuscript article. Merge the two before publication.")
    reviewed = eligible({**family, **albums}, policy)
    for slug, photographs in policy.get("linkedPhotos", {}).items():
        # These are the approved equivalents of photos linked to a live profile.
        reviewed[slug]["linkedPhotos"] = photographs
    order = ("core", "otherDogs", "humans", "otherAnimals", "places")
    return dict(sorted(reviewed.items(), key=lambda item: order.index(group(*item))))


def selected_ids(family, config):
    omitted = {key for key in GROUPS if config.get(key, GROUP_DEFAULTS[key]) is False}
    return [slug for slug, article in eligible(family).items() if group(slug, article) not in omitted]

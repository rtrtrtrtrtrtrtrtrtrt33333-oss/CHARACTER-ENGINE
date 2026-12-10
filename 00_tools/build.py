"""Build the small searchable manifest used by Character Engine's home page."""

from __future__ import annotations

import json
import re
from pathlib import Path


ENGINE_ROOT = Path(__file__).resolve().parents[1]
CHARACTERS = ENGINE_ROOT / "Characters"
OUTPUT = ENGINE_ROOT / "assets" / "characters.json"
IMAGE_NAME = re.compile(r"image-(\d+)\.(png|gif|webp)$", re.IGNORECASE)


def sync_image_library(folder: Path) -> None:
    """Register manually added image-### files without touching URL entries."""
    images = folder / "assets" / "gallery"
    manifest = images / "gallery.json"
    if not images.is_dir() or not manifest.is_file():
        return
    try:
        raw = json.loads(manifest.read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as exc:
        raise ValueError(f"{folder.name}: gallery.json is invalid") from exc
    if not isinstance(raw, list):
        raise ValueError(f"{folder.name}: gallery.json must be a list")
    entries = [item for item in raw if isinstance(item, dict) and isinstance(item.get("src"), str)]
    known = {str(item["src"]) for item in entries}
    additions = []
    for path in sorted(images.iterdir(), key=lambda item: item.name.casefold()):
        match = IMAGE_NAME.fullmatch(path.name)
        if path.is_file() and match and path.name not in known:
            additions.append({"id": f"image-{int(match.group(1)):03d}", "src": path.name, "alt": ""})
    if additions:
        entries.extend(additions)
        manifest.write_text(json.dumps(entries, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
def read_character_file(path: Path) -> dict[str, object]:
    """Read the intentionally small YAML subset used by character.yaml.

    We keep it dependency-free: quoted strings and true/false are all this
    manifest needs, and JSON strings are valid YAML strings.
    """
    result: dict[str, object] = {}
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        if not line or line.lstrip().startswith("#") or ":" not in line:
            continue
        key, value = line.split(":", 1)
        key, value = key.strip(), value.strip()
        if value.lower() in {"true", "false"}:
            result[key] = value.lower() == "true"
        elif value.startswith('"'):
            result[key] = json.loads(value)
        else:
            result[key] = value
    return result


def build() -> list[dict[str, str]]:
    characters: list[dict[str, str]] = []
    for folder in sorted(CHARACTERS.iterdir(), key=lambda item: item.name.casefold()):
        if not folder.is_dir() or not (folder / "index.html").is_file():
            continue
        metadata_path = folder / ".character" / "character.yaml"
        if not metadata_path.is_file():
            raise ValueError(f"{folder.name}: missing .character/character.yaml")
        sync_image_library(folder)
        data = read_character_file(metadata_path)
        page = str(data.get("page", "index.html"))
        icon = str(data.get("icon", ""))
        characters.append({
            "id": str(data.get("id", folder.name)),
            "name": str(data.get("name", folder.name)),
            "page": f"Characters/{folder.name}/{page}",
            "icon": f"Characters/{folder.name}/{icon}" if icon else "",
            "universe": str(data.get("universe", "Unsorted")),
            "order": str(data.get("order", "")),
            "hidden": bool(data.get("hidden", False)),
        })
    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_text(json.dumps(characters, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return characters


if __name__ == "__main__":
    result = build()
    print(f"Built {OUTPUT.relative_to(ENGINE_ROOT)} for {len(result)} character(s).")

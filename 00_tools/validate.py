"""Check the independent Character Engine archive for missing profile essentials."""

from __future__ import annotations

from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
CHARACTERS = ROOT / "Characters"
REQUIRED = (".character/character.yaml", ".character/layout.json", "index.html", ".code/page.html", "assets/icon.png", "assets/banner.png",
    "assets/portrait.png", "assets/gallery/gallery.json", "assets/data/character-data.css", "assets/data/character-colors.css")


def main() -> None:
    errors: list[str] = []
    for folder in sorted(CHARACTERS.iterdir(), key=lambda item: item.name.casefold()):
        if not folder.is_dir():
            continue
        for relative in REQUIRED:
            if not (folder / relative).is_file():
                errors.append(f"{folder.name}: missing {relative}")
    if errors:
        print("Character Engine validation failed:")
        print("\n".join(errors))
        raise SystemExit(1)
    print("Character Engine validation passed.")


if __name__ == "__main__":
    main()

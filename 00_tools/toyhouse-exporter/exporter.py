"""Create canonical static Toyhouse exports of character profiles.

The original site remains the source of truth.  This tool reads its CSS
variables and writes a separate toyhouse-page.html with inline styles only.
"""

from __future__ import annotations

import html
import json
import re
import tkinter as tk
from dataclasses import dataclass
from pathlib import Path
from tkinter import filedialog, messagebox, ttk
from urllib.parse import quote


ROOT = Path(__file__).resolve().parents[2]
CHARACTER_ROOTS = (ROOT / "Characters",)
EXPORTS = Path(__file__).resolve().parent / "exports"
VARIABLE = re.compile(r"(?m)^\s*(--[\w-]+)\s*:\s*(.*?);\s*$")
URL_VALUE = re.compile(r"^url\((?:['\"])?(.*?)(?:['\"])?\)$")


@dataclass(frozen=True)
class Character:
    label: str
    folder: Path


def read_variables(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    text = path.read_text(encoding="utf-8")
    return {name: value.strip() for name, value in VARIABLE.findall(text)}


def css_text(value: str, fallback: str = "") -> str:
    value = value.strip()
    if len(value) > 1 and value[0] in "\"'" and value[-1] == value[0]:
        value = value[1:-1]
    return value or fallback


def collect_characters() -> list[Character]:
    characters: list[Character] = []
    for root in CHARACTER_ROOTS:
        if not root.exists():
            continue
        for page in root.rglob(".code/page.html"):
            if not (page.parent.parent / "assets" / "data").is_dir():
                continue
            data = read_variables(page.parent.parent / "assets" / "data" / "character-data.css")
            universe = css_text(data.get("--character-universe", ""), "Unassigned")
            characters.append(Character(f"{universe} / {page.parent.parent.name}", page.parent.parent))
    return sorted(characters, key=lambda item: item.label.casefold())


def profile_data(character: Character) -> dict[str, str]:
    data_dir = character.folder / "assets" / "data"
    merged: dict[str, str] = {}
    for filename in ("character-colors.css", "character-data.css", "character-links.css"):
        merged.update(read_variables(data_dir / filename))
    return merged


def linked_asset(value: str, folder: Path, site_base: str) -> str:
    """Turn a CSS url(...) from assets/data into an HTTPS GitHub Pages URL."""
    match = URL_VALUE.match(value.strip())
    if not match:
        return ""
    relative_to_data = match.group(1)
    if relative_to_data.startswith(("https://", "http://")):
        return relative_to_data
    target = (folder / "assets" / "data" / relative_to_data).resolve()
    try:
        repository_path = target.relative_to(ROOT).as_posix()
    except ValueError:
        return ""
    if not site_base.strip():
        return repository_path
    return site_base.rstrip("/") + "/" + quote(repository_path, safe="/-_.~")


def gallery_html(character: Character, full_page: str, site_base: str) -> str:
    manifest = character.folder / "assets" / "gallery" / "gallery.json"
    if not manifest.is_file():
        return ""
    try:
        entries = json.loads(manifest.read_text(encoding="utf-8-sig"))
    except (OSError, json.JSONDecodeError):
        return ""
    cards: list[str] = []
    for entry in entries if isinstance(entries, list) else []:
        if not isinstance(entry, dict) or not isinstance(entry.get("src"), str):
            continue
        source = entry["src"]
        if source.startswith(("https://", "http://")):
            url = source
        else:
            target = character.folder / "assets" / "gallery" / source
            try:
                relative = target.resolve().relative_to(ROOT).as_posix()
            except ValueError:
                continue
            url = (site_base.rstrip("/") + "/" if site_base.strip() else "") + quote(relative, safe="/-_.~")
        alt = html.escape(str(entry.get("alt", "Gallery image")), quote=True)
        cards.append(f'<a href="{full_page}#gallery" target="_blank" rel="noopener noreferrer" style="display:block;flex:1 1 150px;min-width:0;"><img src="{html.escape(url, quote=True)}" alt="{alt}" style="display:block;width:100%;height:145px;object-fit:cover;"></a>')
    return "".join(cards)

def page_url(character: Character, site_base: str) -> str:
    relative = (character.folder / "index.html").relative_to(ROOT).as_posix()
    return (site_base.rstrip("/") + "/" if site_base.strip() else "") + quote(relative, safe="/-_.~")


def value(values: dict[str, str], key: str, fallback: str = "—") -> str:
    return html.escape(css_text(values.get(key, ""), fallback), quote=True)


def image(values: dict[str, str], key: str, folder: Path, site_base: str) -> str:
    return html.escape(linked_asset(values.get(key, ""), folder, site_base), quote=True)


def render(character: Character, site_base: str) -> str:
    values = profile_data(character)
    colors = {
        "main": css_text(values.get("--background-main", ""), "#181b22"),
        "primary": css_text(values.get("--background-primary", ""), "#242a35"),
        "secondary": css_text(values.get("--background-secondary", ""), "#3a4352"),
        "tertiary": css_text(values.get("--background-tertiary", ""), "#303845"),
        "accent": css_text(values.get("--color-accent", ""), "#d9a441"),
        "text": css_text(values.get("--text-color-primary", ""), "#edf0f4"),
        "muted": css_text(values.get("--text-color-secondary", ""), "#c2c9d4"),
    }
    hero = image(values, "--hero-banner", character.folder, site_base)
    hero_background = ""
    title_pattern = image(values, "--hero-title-pattern", character.folder, site_base)
    portrait = image(values, "--infobox-image", character.folder, site_base)
    playlist_background = image(values, "--playlist-background", character.folder, site_base)
    page_background = image(values, "--page-background", character.folder, site_base)
    main_pattern = image(values, "--background-main-pattern", character.folder, site_base)
    full_page = html.escape(page_url(character, site_base), quote=True)
    def text(key: str, fallback: str = "") -> str:
        return value(values, key, fallback).replace("|", "<br>")

    def img(key: str, alt: str, style: str) -> str:
        source = image(values, key, character.folder, site_base)
        return f'<img src="{source}" alt="{html.escape(alt)}" style="{style}">' if source else ""

    divider = f'<div style="display:flex;align-items:center;justify-content:center;gap:12px;margin:14px 0;color:var(--accent);font-size:18px;white-space:nowrap;"><span style="width:110px;height:2px;background:currentColor;"></span><span style="font-size:10px;">&#9679;</span><span>{text("--theme-symbol", "&#10022;")}</span><span style="font-size:10px;">&#9679;</span><span style="width:110px;height:2px;background:currentColor;"></span></div>'
    description_images = "".join(img(f"--description-image-{number}", "", "display:block;flex:1 1 0;min-width:0;width:25%;height:58px;object-fit:cover;") for number in range(1, 5))
    gallery = gallery_html(character, full_page, site_base)
    def audio(number: int) -> str:
        source = image(values, f"--playlist-track-{number}", character.folder, site_base)
        if not source:
            return ""
        return f'<div style="margin-top:10px;padding-top:10px;border-top:1px solid {html.escape(colors["accent"])};text-align:center;"><div style="font-size:13px;color:{html.escape(colors["text"])};">{text(f"--track-{number}-name")}</div><div style="margin:2px 0 6px;font-size:11px;color:{html.escape(colors["muted"])};">{text(f"--track-{number}-artist")}</div><audio controls preload="none" style="display:block;width:100%;height:30px;"><source src="{source}" type="audio/mpeg"></audio></div>'

    accent = html.escape(colors["accent"])
    secondary = html.escape(colors["secondary"])
    tertiary = html.escape(colors["tertiary"])
    primary = html.escape(colors["primary"])
    main = html.escape(colors["main"])
    text_primary = html.escape(colors["text"])
    text_secondary = html.escape(colors["muted"])
    palette = [html.escape(css_text(values.get(f"--color-palette-{number}", ""), "#ffffff")) for number in range(1, 6)]
    playlist_primary = html.escape(css_text(values.get("--playlist-head-text-color-primary", ""), colors["text"]))
    playlist_secondary = html.escape(css_text(values.get("--playlist-head-text-color-secondary", ""), colors["muted"]))
    playlist_tertiary = html.escape(css_text(values.get("--playlist-head-text-color-tertiary", ""), colors["muted"]))
    symbol = text("--theme-symbol", "&#10022;")
    section_heading = lambda label: f'<div style="margin:0 -12px;background:var(--bg-secondary);border-top:4px dashed var(--accent);border-bottom:4px dashed var(--accent);padding:6px 14px;color:var(--text);font-family:Arial,sans-serif;font-size:20px;font-weight:bold;letter-spacing:2px;text-align:center;text-transform:uppercase;">{label}</div>'
    playlist_divider = f'<div style="position:relative;z-index:1;padding:8px 0;background:var(--bg-secondary);"><div style="display:flex;align-items:center;justify-content:space-between;margin:0 12px;color:var(--accent);font-size:24px;line-height:1;background:linear-gradient(currentColor,currentColor) center/100% 2px no-repeat;"><span style="padding:0 8px;background:var(--bg-secondary);">{symbol}</span><span style="padding:0 8px;background:var(--bg-secondary);">{symbol}</span></div></div>'

    return f'''<!-- Canonical Toyhouse export generated by 00_tools/toyhouse-exporter.
Do not edit generated data here;
update character-data.css / character-colors.css / character-links.css, then export again. -->
<div style="--accent:{accent};--bg-main:{main};--bg-primary:{primary};--bg-secondary:{secondary};--bg-tertiary:{tertiary};--text:{text_primary};--muted:{text_secondary};--palette-1:{palette[0]};--palette-2:{palette[1]};--palette-3:{palette[2]};--palette-4:{palette[3]};--palette-5:{palette[4]};--playlist-text:{playlist_primary};--playlist-muted:{playlist_secondary};--playlist-progress:{playlist_tertiary};box-sizing:border-box;position:relative;z-index:1;max-width:1200px;margin:20px auto;padding:28px 70px;background-color:{main}!important;background-color:var(--bg-main)!important;color:{text_primary}!important;color:var(--text)!important;font-family:Georgia,serif;line-height:1.55;">
  <div style="position:relative;">
  <div style="display:flex;align-items:center;gap:20px;margin:0 0 14px;color:var(--accent);font-size:48px;line-height:1;"><span style="display:block;flex:0 0 150px;height:3px;background:currentColor;"></span><span>{symbol}</span><span style="display:block;flex:1;height:3px;background:currentColor;"></span></div>
  <div style="position:relative;display:block!important;width:100%!important;height:400px!important;overflow:hidden;background:{primary}!important;background:var(--bg-primary)!important;">
    {f'<img src="{hero_background}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.55;">' if hero_background else ''}
    {f'<img src="{hero}" alt="{text("--character-name")}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;">' if hero else ''}

  </div>
  <blockquote style="box-sizing:border-box;width:100%;margin:12px 0 0;padding:14px 24px;color:var(--text);text-align:center;"><p style="margin:0;font:italic 17px/1.5 Georgia,serif;">{text('--quote')}</p><cite style="display:block;margin-top:6px;color:var(--text);font:normal 12px/1.3 Georgia,serif;letter-spacing:1.2px;">&mdash; {text('--quote-author')}</cite></blockquote><table role="presentation" style="display:table!important;width:100%!important;max-width:100%!important;margin-top:18px;border-collapse:separate;border-spacing:0;table-layout:fixed;"><tr><td valign="top" style="display:table-cell!important;padding:0 18px 0 0;vertical-align:top;">
      {f'<div style="height:84px;margin:10px 0;overflow:hidden;border-left:10px solid var(--bg-secondary);border-right:10px solid var(--bg-secondary);"><img src="{title_pattern}" alt="" style="display:block;width:100%;height:100%;object-fit:cover;"></div>' if title_pattern else ''}
      {divider}
      <section style="box-sizing:border-box;min-width:0;padding:12px;background:{primary}!important;background:var(--bg-primary)!important;">
      {section_heading('Description')}
      <div style="margin-top:14px;padding:14px;background:var(--bg-tertiary);color:var(--muted);"><p style="margin:0 0 9px;">{text('--description')}</p><p style="margin:0;">{text('--description-2')}</p></div>
      <div style="display:flex;gap:8px;margin-top:9px;overflow:hidden;">{description_images}</div>
      </section>
      {divider}
      <section style="box-sizing:border-box;min-width:0;padding:12px;background:{primary}!important;background:var(--bg-primary)!important;">
      {section_heading('Appearance')}
      <div style="margin-top:12px;">{img('--appearance-main', 'Appearance', 'display:block;width:100%;height:460px;object-fit:contain;background:transparent;')}</div>
      <div style="display:flex;justify-content:center;flex-wrap:wrap;gap:12px;padding:20px 0;"><span style="width:36px;height:36px;border-radius:50%;border:2px solid var(--muted);background:var(--palette-1);"></span><span style="width:36px;height:36px;border-radius:50%;border:2px solid var(--muted);background:var(--palette-2);"></span><span style="width:36px;height:36px;border-radius:50%;border:2px solid var(--muted);background:var(--palette-3);"></span><span style="width:36px;height:36px;border-radius:50%;border:2px solid var(--muted);background:var(--palette-4);"></span><span style="width:36px;height:36px;border-radius:50%;border:2px solid var(--muted);background:var(--palette-5);"></span></div>
      </section>
      {divider}
      <section style="box-sizing:border-box;min-width:0;padding:12px;background:{primary}!important;background:var(--bg-primary)!important;">
      {section_heading('Information')}
      <div style="display:grid;grid-template-columns:minmax(130px,24%) minmax(0,1fr);gap:16px;margin-top:14px;align-items:stretch;">
        {img('--information-side-image', '', 'display:block;grid-column:1;grid-row:1;width:100%;height:100%;min-height:260px;object-fit:cover;background:var(--bg-tertiary);')}
        <div style="grid-column:2;grid-row:1;min-width:0;padding:0 14px;background:var(--bg-tertiary);color:var(--muted);"><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 24px;"><p style="margin:0;padding:10px 0;border-bottom:2px solid var(--bg-primary);"><b style="color:var(--text);">Role</b><br>{text('--info-role')}</p><p style="margin:0;padding:10px 0;border-bottom:2px solid var(--bg-primary);"><b style="color:var(--text);">Origin</b><br>{text('--info-origin')}</p><p style="grid-column:1/-1;margin:0;padding:14px 0;border-bottom:2px solid var(--bg-primary);"><b style="color:var(--text);">Personality</b><br>{text('--personality')}</p><p style="grid-column:1/-1;margin:0;padding:14px 0;"><b style="color:var(--text);">Trivia</b><br>{text('--trivia')}</p></div></div>
      </div>
      </section>
      {divider}
      <section style="box-sizing:border-box;min-width:0;padding:12px;background:{primary}!important;background:var(--bg-primary)!important;">
      {section_heading('Gallery')}
      <div style="display:flex;flex-wrap:wrap;gap:7px;margin-top:12px;">{gallery}</div>
      </section>
    </td><td valign="top" style="display:table-cell!important;width:280px!important;min-width:280px!important;max-width:280px!important;vertical-align:top;"><div style="box-sizing:border-box;position:sticky;top:20px;width:280px!important;min-width:280px!important;max-width:280px!important;height:700px!important;display:flex!important;flex-direction:column;justify-content:space-between;overflow:hidden;background:{primary}!important;background:var(--bg-primary)!important;box-shadow:0 2px 12px rgba(0,0,0,.3);">
      {f'<img src="{playlist_background}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(1.5px);transform:scale(1.12);pointer-events:none;">' if playlist_background else ''}
      {playlist_divider}
      <div style="position:relative;z-index:1;width:100%;display:flex;flex-direction:column;align-items:center;">
      {f'<img src="{portrait}" alt="" style="position:relative;z-index:1;display:block;width:calc(100% - 24px);height:350px;margin:12px auto 0;object-fit:cover;border:2px solid var(--playlist-text);background:var(--bg-secondary);box-shadow:0 4px 12px rgba(0,0,0,.3);">' if portrait else ''}
      <div style="position:relative;z-index:1;box-sizing:border-box;width:100%;padding:14px;text-align:center;"><div style="font-size:21px;font-weight:600;color:var(--playlist-text);">No track playing</div><div style="margin:2px 0 12px;font-size:14px;color:var(--playlist-muted);">&mdash;</div><div style="display:flex;align-items:center;gap:5px;"><span style="font:10px monospace;color:var(--playlist-text);">0:00</span><span style="flex:1;height:3px;background:var(--playlist-progress);"></span><span style="font:10px monospace;color:var(--playlist-text);">0:00</span></div><div style="display:flex;justify-content:center;align-items:center;gap:15px;min-height:40px;margin-top:8px;"><button type="button" style="width:24px;height:24px;border:0;background:transparent;color:var(--playlist-text);font-size:10px;">&#9198;</button><button type="button" style="width:40px;height:40px;border:0;background:transparent;color:var(--playlist-text);font-size:18px;">&#9654;</button><button type="button" style="width:24px;height:24px;border:0;background:transparent;color:var(--playlist-text);font-size:10px;">&#9197;</button></div></div>
      </div>
      {playlist_divider}
    </div></td></tr></table>
  <p style="margin:20px 0 0;padding-top:12px;border-top:1px solid var(--accent);font-size:15px;color:var(--text);">The page you see is not the full version. If you're interested, the character's full-scale page is here: <a href="{full_page}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);">the character page on GitHub &#8599;</a>. I've been coding these pages myself since before I created my Toyhouse account; recreating them here would take a lot of work, so this is a shortened version.</p>
  </div>
</div>
'''


class Exporter(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        self.title("Canonical Toyhouse exporter")
        self.minsize(670, 470)
        self.characters = collect_characters()
        self.site_base = tk.StringVar()
        self.status = tk.StringVar(value="Choose a character, set the GitHub Pages base URL, then export the full static profile.")
        self._build()

    def _build(self) -> None:
        outer = ttk.Frame(self, padding=14)
        outer.pack(fill="both", expand=True)
        ttk.Label(outer, text="GitHub Pages base URL (optional for local preview):").pack(anchor="w")
        ttk.Entry(outer, textvariable=self.site_base).pack(fill="x", pady=(3, 12))
        ttk.Label(outer, text="Example: https://username.github.io/repository").pack(anchor="w", pady=(0, 8))

        self.listbox = tk.Listbox(outer, selectmode="extended", exportselection=False, height=16)
        self.listbox.pack(fill="both", expand=True)
        for character in self.characters:
            self.listbox.insert("end", character.label)

        actions = ttk.Frame(outer)
        actions.pack(fill="x", pady=(12, 0))
        ttk.Button(actions, text="Select all", command=lambda: self.listbox.select_set(0, "end")).pack(side="left")
        ttk.Button(actions, text="Export selected", command=self.export).pack(side="right")
        ttk.Label(outer, textvariable=self.status, wraplength=620).pack(anchor="w", pady=(12, 0))

    def export(self) -> None:
        selected = self.listbox.curselection()
        if not selected:
            messagebox.showinfo("Toyhouse exporter", "Select at least one character.")
            return
        written = 0
        EXPORTS.mkdir(exist_ok=True)
        for index in selected:
            character = self.characters[index]
            output = EXPORTS / f"{character.folder.name}-toyhouse-page.html"
            output.write_text(render(character, self.site_base.get()), encoding="utf-8")
            written += 1
        self.status.set(f"Exported {written} page(s) to exports/. Replace or host assets if you used no GitHub Pages URL.")


if __name__ == "__main__":
    Exporter().mainloop()

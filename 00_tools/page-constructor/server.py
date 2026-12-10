"""Local bridge between Page Constructor and independent Character Engine folders."""
from __future__ import annotations

import json
import html
import re
import shutil
from datetime import datetime
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

TOOL_ROOT = Path(__file__).resolve().parent
ENGINE_ROOT = TOOL_ROOT.parents[1]
CHARACTERS = ENGINE_ROOT / "Characters"
CONSTRUCTOR_LAYOUTS = ENGINE_ROOT / "Templates" / "Page Constructor Layouts"
HOST, PORT = "127.0.0.1", 8768
MAX_BODY = 2 * 1024 * 1024


def yaml_value(path: Path, key: str, default: str = "") -> str:
    if not path.is_file():
        return default
    match = re.search(rf"(?mi)^\s*{re.escape(key)}\s*:\s*[\"']?([^\"'\r\n]+)", path.read_text(encoding="utf-8-sig"))
    return match.group(1).strip() if match else default


def character_folder(name: str) -> Path:
    folder = (CHARACTERS / name).resolve()
    if not folder.is_dir() or folder.parent != CHARACTERS.resolve() or not (folder / ".character").is_dir():
        raise ValueError("Unknown character")
    return folder


def json_response(handler: SimpleHTTPRequestHandler, status: HTTPStatus, payload: object) -> None:
    raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(raw)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(raw)


def read_body(handler: SimpleHTTPRequestHandler) -> dict:
    size = int(handler.headers.get("Content-Length", "0"))
    if size <= 0 or size > MAX_BODY:
        raise ValueError("Invalid request size")
    payload = json.loads(handler.rfile.read(size).decode("utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("Invalid request")
    return payload


def layout_file(folder: Path) -> Path:
    return folder / ".character" / "layout.json"


def constructor_layout_file(name: str) -> Path:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 _-]{0,79}", name):
        raise ValueError("Invalid layout name")
    CONSTRUCTOR_LAYOUTS.mkdir(parents=True, exist_ok=True)
    return (CONSTRUCTOR_LAYOUTS / f"{name}.json").resolve()


def constructor_layouts() -> list[dict[str, str]]:
    if not CONSTRUCTOR_LAYOUTS.is_dir():
        return []
    return [{"id": item.stem, "name": item.stem}
            for item in sorted(CONSTRUCTOR_LAYOUTS.glob("*.json"), key=lambda item: item.name.casefold())]


def read_layout(folder: Path) -> dict:
    path = layout_file(folder)
    if not path.is_file():
        return {"version": 1, "preset": "classic-legacy"}
    try:
        raw = json.loads(path.read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError:
        return {"version": 1, "preset": "classic-legacy"}
    return raw if isinstance(raw, dict) else {"version": 1, "preset": "classic-legacy"}


def css_variables(path: Path) -> dict[str, str]:
    if not path.is_file():
        return {}
    return {name: value.strip() for name, value in re.findall(r"(?m)^\s*(--[\w-]+)\s*:\s*(.*?);\s*$", path.read_text(encoding="utf-8-sig"))}


def variable_path(folder: Path, kind: str) -> Path:
    names = {"data": "character-data.css", "colors": "character-colors.css"}
    if kind not in names:
        raise ValueError("Unknown variable kind")
    return folder / "assets" / "data" / names[kind]


def write_css_variable(folder: Path, kind: str, variable: str, value: str) -> None:
    if not re.fullmatch(r"--[a-z][a-z0-9-]*", variable):
        raise ValueError("Invalid variable name")
    if len(value) > 20_000:
        raise ValueError("Variable value is too long")
    path = variable_path(folder, kind)
    if not path.is_file():
        raise ValueError("Character variable file is missing")
    original = path.read_text(encoding="utf-8-sig")
    line = f"  {variable}: {value};"
    pattern = rf"(?m)^\s*{re.escape(variable)}\s*:\s*.*?;\s*$"
    if re.search(pattern, original):
        updated = re.sub(pattern, line, original, count=1)
    else:
        root = re.search(r":root\s*\{", original)
        if not root:
            raise ValueError("Missing :root in variable file")
        closing = original.find("}", root.end())
        if closing < 0:
            raise ValueError("Unclosed :root in variable file")
        updated = original[:closing].rstrip() + "\n" + line + "\n" + original[closing:]
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = folder / ".character" / "backups" / f"constructor-vars-{stamp}"
    backup.mkdir(parents=True, exist_ok=True)
    shutil.copy2(path, backup / path.name)
    path.write_text(updated, encoding="utf-8")


def classic_layout(folder: Path) -> dict:
    data = css_variables(folder / "assets" / "data" / "character-data.css")
    colors = css_variables(folder / "assets" / "data" / "character-colors.css")
    links = css_variables(folder / "assets" / "data" / "character-links.css")
    return {
        "schema": "character-page-layout",
        "version": 1,
        "preset": "classic-legacy",
        "components": [
            {"id": "header", "type": "header"},
            {"id": "hero", "type": "hero", "banner": "--hero-banner"},
            {"id": "description", "type": "section", "title": "Description", "text": ["--description", "--description-2"], "images": [f"--description-image-{number}" for number in range(1, 5)]},
            {"id": "appearance", "type": "section", "title": "Appearance", "image": "--appearance-main"},
            {"id": "information", "type": "section", "title": "Information", "fields": ["--info-role", "--info-origin", "--personality", "--trivia"]},
            {"id": "gallery", "type": "gallery", "source": "assets/gallery/gallery.json"},
            {"id": "playlist", "type": "playlist", "sticky": True, "icon": "--infobox-image", "quote": ["--quote", "--quote-author"], "tracks": ["--track-1-name", "--track-2-name"]},
        ],
        "bindings": {"data": data, "colors": colors, "links": links},
        "generated": [".code/page.html", ".code/style.css", ".code/page.js"],
    }

def safe_code(value: object, label: str) -> str:
    if not isinstance(value, str) or len(value) > 800_000:
        raise ValueError(f"Invalid {label}")
    return value


def backup_code(folder: Path) -> None:
    code = folder / ".code"
    # Exports can happen twice within one second (for example, after a retry).
    # Microseconds keep each backup directory independent.
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    destination = folder / ".character" / "backups" / stamp
    destination.mkdir(parents=True, exist_ok=True)
    for filename in ("page.html", "style.css", "page.js"):
        source = code / filename
        if source.is_file():
            shutil.copy2(source, destination / filename)


def css_value(rule: str, property_name: str, default: str = "") -> str:
    match = re.search(rf"(?mi)^\s*{re.escape(property_name)}\s*:\s*([^;]+);", rule)
    return match.group(1).strip() if match else default


def px_value(value: str, default: str = "0") -> str:
    match = re.match(r"(-?[\d.]+)px$", value.strip())
    return match.group(1) if match else default


def import_generated_constructor(folder: Path) -> dict | None:
    code = folder / ".code"
    page_path, css_path = code / "page.html", code / "style.css"
    if not page_path.is_file() or not css_path.is_file():
        return None
    page, css = page_path.read_text(encoding="utf-8-sig"), css_path.read_text(encoding="utf-8-sig")
    if "Generated by Page Constructor" not in css:
        return None
    blocks = []
    pattern = re.compile(r'<(div|p|h[1-6]) class="pc-block pc-(\d+) pc-([\w-]+)">(.*?)</\1>', re.S)
    for tag, raw_id, block_type, inner in pattern.findall(page):
        match = re.search(rf"\.pc-{re.escape(raw_id)}\s*\{{(.*?)\}}", css, re.S)
        if not match:
            continue
        rule = match.group(1)
        image = re.search(r'<img[^>]*src="([^"]+)"[^>]*alt="([^"]*)"[^>]*>', inner, re.S)
        content = re.sub(r"<[^>]+>", "", inner).strip()
        style = {
            "padding": px_value(css_value(rule, "padding")),
            "background": css_value(rule, "background", "transparent"),
            "color": css_value(rule, "color", "#242424"),
            "borderColor": "#242424",
            "borderWidth": "0",
            "radius": px_value(css_value(rule, "border-radius")),
            "fontSize": px_value(css_value(rule, "font-size"), "16"),
            "width": css_value(rule, "width", "100%").removesuffix("%"),
            "minHeight": px_value(css_value(rule, "min-height")),
            "x": px_value(css_value(rule, "left")),
            "y": px_value(css_value(rule, "top")),
            "z": css_value(rule, "z-index", "1"),
        }
        border = css_value(rule, "border")
        border_match = re.match(r"([\d.]+)px\s+solid\s+(.+)", border)
        if border_match:
            style["borderWidth"], style["borderColor"] = border_match.group(1), border_match.group(2)
        block = {"id": int(raw_id), "type": block_type, "content": html.unescape(content), "style": style, "children": []}
        if tag.startswith("h"):
            block["type"], block["headingLevel"] = "heading", tag
        if image:
            block["type"], block["imageUrl"], block["content"] = "image", html.unescape(image.group(1)), html.unescape(image.group(2))
        blocks.append(block)
    if not blocks:
        return None
    return {"blocks": blocks, "nextId": max(block["id"] for block in blocks) + 1}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(TOOL_ROOT), **kwargs)

    def log_message(self, *_args: object) -> None:
        pass

    def end_headers(self) -> None:
        # The constructor changes often while it is open in a browser.
        # Never let an old JavaScript/CSS copy survive a refresh.
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        try:
            if parsed.path == "/api/characters":
                result = []
                for folder in sorted((item for item in CHARACTERS.iterdir() if item.is_dir() and (item / ".character").is_dir()), key=lambda item: item.name.casefold()):
                    meta = folder / ".character" / "character.yaml"
                    result.append({"folder": folder.name, "name": yaml_value(meta, "name", folder.name), "universe": yaml_value(meta, "universe", "Unsorted"), "preset": read_layout(folder).get("preset", "manual")})
                return json_response(self, HTTPStatus.OK, result)
            if parsed.path == "/api/layouts":
                return json_response(self, HTTPStatus.OK, constructor_layouts())
            if parsed.path == "/api/layout":
                name = parse_qs(parsed.query).get("name", [""])[0]
                path = constructor_layout_file(name)
                if not path.is_file():
                    raise ValueError("Unknown constructor layout")
                raw = json.loads(path.read_text(encoding="utf-8-sig"))
                if not isinstance(raw, dict) or not isinstance(raw.get("constructor"), dict):
                    raise ValueError("Invalid constructor layout")
                return json_response(self, HTTPStatus.OK, raw)
            if parsed.path == "/api/project":
                name = parse_qs(parsed.query).get("name", [""])[0]
                folder = character_folder(name)
                return json_response(self, HTTPStatus.OK, {"folder": folder.name, "layout": read_layout(folder)})
            if parsed.path == "/api/variables":
                name = parse_qs(parsed.query).get("name", [""])[0]
                folder = character_folder(name)
                return json_response(self, HTTPStatus.OK, {"data": css_variables(variable_path(folder, "data")), "colors": css_variables(variable_path(folder, "colors"))})
            if parsed.path == "/api/character-image":
                query = parse_qs(parsed.query)
                folder = character_folder(query.get("name", [""])[0])
                filename = {"icon": "icon.png", "portrait": "portrait.png", "banner": "banner.png"}.get(query.get("kind", [""])[0])
                if not filename:
                    raise ValueError("Unknown character image")
                image = folder / "assets" / filename
                if not image.is_file():
                    raise ValueError("Character image is missing")
                mime = {".png": "image/png", ".gif": "image/gif", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}.get(image.suffix.lower(), "application/octet-stream")
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(image.stat().st_size))
                self.end_headers()
                self.wfile.write(image.read_bytes())
                return
        except (ValueError, OSError) as error:
            return json_response(self, HTTPStatus.BAD_REQUEST, {"error": str(error)})
        return super().do_GET()

    def do_POST(self) -> None:
        try:
            payload = read_body(self)
            if self.path == "/api/save-layout":
                name = str(payload.get("layoutName", "")).strip()
                constructor = payload.get("constructor")
                if not isinstance(constructor, dict):
                    raise ValueError("Constructor project is missing")
                path = constructor_layout_file(name)
                path.write_text(json.dumps({"version": 1, "constructor": constructor}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                return json_response(self, HTTPStatus.OK, {"ok": True, "id": name})
            folder = character_folder(str(payload.get("name", "")))
            if self.path == "/api/create-variable":
                kind = str(payload.get("kind", ""))
                variable = str(payload.get("variable", ""))
                value = str(payload.get("value", ""))
                write_css_variable(folder, kind, variable, value)
                return json_response(self, HTTPStatus.OK, {"ok": True})
            if self.path == "/api/import-generated":
                constructor = import_generated_constructor(folder)
                if not constructor:
                    raise ValueError("No Page Constructor export was found")
                layout = read_layout(folder)
                layout["constructor"] = constructor
                layout_file(folder).write_text(json.dumps(layout, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                return json_response(self, HTTPStatus.OK, {"ok": True, "constructor": constructor})
            if self.path == "/api/save-project":
                constructor = payload.get("constructor")
                if not isinstance(constructor, dict):
                    raise ValueError("Constructor project is missing")
                layout = read_layout(folder)
                layout["version"] = 1
                layout["preset"] = "classic-legacy"
                layout["constructor"] = constructor
                layout_file(folder).write_text(json.dumps(layout, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                return json_response(self, HTTPStatus.OK, {"ok": True})
            if self.path == "/api/import-classic":
                existing = read_layout(folder)
                imported = classic_layout(folder)
                if isinstance(existing.get("constructor"), dict):
                    imported["constructor"] = existing["constructor"]
                layout_file(folder).write_text(json.dumps(imported, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                return json_response(self, HTTPStatus.OK, {"ok": True, "components": len(imported["components"])})
            if self.path == "/api/generate":
                html = safe_code(payload.get("html"), "HTML")
                css = safe_code(payload.get("css"), "CSS")
                js = safe_code(payload.get("js"), "JavaScript")
                backup_code(folder)
                code = folder / ".code"
                code.mkdir(exist_ok=True)
                (code / "page.html").write_text(html, encoding="utf-8")
                (code / "style.css").write_text(css, encoding="utf-8")
                (code / "page.js").write_text(js, encoding="utf-8")
                constructor = payload.get("constructor")
                if isinstance(constructor, dict):
                    layout = read_layout(folder)
                    layout["constructor"] = constructor
                    layout_file(folder).write_text(json.dumps(layout, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                return json_response(self, HTTPStatus.OK, {"ok": True, "backup": ".character/backups"})
            raise ValueError("Unknown action")
        except (ValueError, OSError, json.JSONDecodeError) as error:
            return json_response(self, HTTPStatus.BAD_REQUEST, {"error": str(error)})


if __name__ == "__main__":
    print(f"Page Constructor: http://{HOST}:{PORT}")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()

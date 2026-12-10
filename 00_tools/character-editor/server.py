"""Local visual editor for the character archive.

Run through start.bat, then open http://127.0.0.1:8765.
The server deliberately binds only to this computer and only permits writes
inside CHARACTER ENGINE/Characters/<character>/assets.
"""

from __future__ import annotations

import base64
import io
import json
import os
import re
import shutil
import sys
from datetime import datetime
import subprocess
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse


ENGINE_ROOT = Path(__file__).resolve().parents[2]
ROOT = ENGINE_ROOT
CHARACTERS = ENGINE_ROOT / "Characters"
HEADERS = ENGINE_ROOT / "Headers"
LAYOUTS = ENGINE_ROOT / "Templates" / "layout-variations"
HOST = "127.0.0.1"
PORT = 8765
VARIABLE = re.compile(r"(?m)^\s*(--[\w-]+)\s*:\s*(.*?);\s*$")
URL = re.compile(r"^url\((?:['\"])?(.*?)(?:['\"])?\)$")
IMAGE_SUFFIXES = {".png", ".gif", ".webp", ".jpg", ".jpeg"}
IMAGE_VARIABLE_PREFIXES = (
    "--page-background", "--background-main-pattern", "--hero-", "--infobox-image",
    "--description-image-", "--appearance-", "--playlist-background",
    "--information-side-image",
)
PINTEREST_IMAGE_PREFIXES = (
    "--page-background", "--background-main-pattern", "--description-image-",
    "--playlist-background", "--information-side-image", "--hero-title-pattern",
)
EXTERNAL_IMAGE_HOSTS = {"i.pinimg.com", "f2.toyhou.se"}
GALLERY_FILE = "gallery.json"
sys.path.insert(0, str(ROOT / "00_tools" / "asset-updater" / "_vendor"))


def yaml_value(path: Path, key: str, default: str = "") -> str:
    if not path.is_file():
        return default
    match = re.search(rf"(?mi)^\s*{re.escape(key)}\s*:\s*[\"']?([^\"'\r\n]+)", path.read_text(encoding="utf-8-sig"))
    return match.group(1).strip() if match else default


def update_yaml_value(path: Path, key: str, value: str) -> None:
    text = path.read_text(encoding="utf-8-sig")
    pattern = re.compile(rf"(?mi)^(\s*{re.escape(key)}\s*:\s*)[^\r\n]*$")
    text, changed = pattern.subn(rf'\g<1>"{value}"', text, count=1)
    if not changed:
        text = text.rstrip() + f'\n{key}: "{value}"\n'
    path.write_text(text, encoding="utf-8")


def header_templates() -> list[dict[str, str]]:
    if not HEADERS.is_dir():
        return []
    result = []
    for folder in sorted((item for item in HEADERS.iterdir() if item.is_dir()), key=lambda item: item.name.casefold()):
        header_file = folder / "header.yaml"
        if header_file.is_file():
            result.append({"id": folder.name, "name": yaml_value(header_file, "name", folder.name)})
    return result


def layout_templates() -> list[dict[str, str]]:
    if not LAYOUTS.is_dir():
        return []
    return [{"id": folder.name, "name": folder.name.replace("-", " ").title()}
            for folder in sorted(LAYOUTS.iterdir(), key=lambda item: item.name.casefold())
            if folder.is_dir() and (folder / ".code" / "page.html").is_file()]


def apply_layout(folder: Path, layout_id: str) -> str:
    source = LAYOUTS / layout_id / ".code"
    if layout_id not in {item["id"] for item in layout_templates()} or not source.is_dir():
        raise ValueError("Unknown layout template")
    target = folder / ".code"
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = folder / ".character" / "backups" / f"layout-{stamp}"
    backup.mkdir(parents=True, exist_ok=True)
    for name in ("page.html", "style.css", "page.js"):
        if (target / name).is_file():
            shutil.copy2(target / name, backup / name)
        shutil.copy2(source / name, target / name)
    update_yaml_value(folder / ".character" / "character.yaml", "layout", layout_id)
    return f".character/backups/layout-{stamp}"

def character_hidden(folder: Path) -> bool:
    metadata = folder / ".character" / "character.yaml"
    if not metadata.is_file():
        return False
    match = re.search(r"(?mi)^\s*hidden\s*:\s*(true|false)\s*$", metadata.read_text(encoding="utf-8-sig"))
    return bool(match and match.group(1).lower() == "true")


def update_character_hidden(folder: Path, hidden: bool) -> None:
    metadata = folder / ".character" / "character.yaml"
    text = metadata.read_text(encoding="utf-8-sig")
    value = "true" if hidden else "false"
    pattern = re.compile(r"(?mi)^(\s*hidden\s*:\s*)(?:true|false)\s*$")
    text, changed = pattern.subn(rf"\g<1>{value}", text, count=1)
    if not changed:
        text = text.rstrip() + f"\nhidden: {value}\n"
    metadata.write_text(text, encoding="utf-8")
    subprocess.run([sys.executable, str(ENGINE_ROOT / "00_tools" / "build.py")], check=True, cwd=ENGINE_ROOT)

def character_dir(name: str) -> Path:
    candidate = (CHARACTERS / name).resolve()
    if not candidate.is_dir() or candidate.parent != CHARACTERS.resolve():
        raise ValueError("Unknown character")
    return candidate


def variables(path: Path) -> dict[str, str]:
    if not path.is_file():
        return {}
    return {name: value.strip() for name, value in VARIABLE.findall(path.read_text(encoding="utf-8-sig"))}


def css_value(value: str) -> str:
    value = value.strip()
    if len(value) > 1 and value[0] in "\"'" and value[-1] == value[0]:
        return value[1:-1]
    return value


def image_path(folder: Path, links: dict[str, str], variable: str) -> Path | None:
    match = URL.match(links.get(variable, "").strip())
    if not match:
        return None
    value = unquote(match.group(1))
    if value.startswith(("http:", "https:", "data:")):
        return None
    path = (folder / "assets" / "data" / value).resolve()
    assets = (folder / "assets").resolve()
    if not path.is_relative_to(assets) or path.suffix.lower() not in IMAGE_SUFFIXES:
        return None
    return path


def image_variables(folder: Path) -> dict[str, Path]:
    links = variables(folder / "assets" / "data" / "character-links.css")
    return {name: path for name in links if (path := image_path(folder, links, name))}


def is_image_variable(name: str) -> bool:
    return name.startswith(IMAGE_VARIABLE_PREFIXES)


def pinterest_allowed(name: str) -> bool:
    return name.startswith(PINTEREST_IMAGE_PREFIXES)


def external_image_url(value: str) -> str | None:
    parsed = urlparse(value.strip())
    if parsed.scheme != "https" or parsed.hostname not in EXTERNAL_IMAGE_HOSTS:
        return None
    if Path(parsed.path).suffix.lower() not in IMAGE_SUFFIXES:
        return None
    return value.strip()


def gallery_manifest(folder: Path) -> Path:
    return folder / "assets" / "gallery" / GALLERY_FILE


def read_gallery(folder: Path) -> list[dict[str, str]]:
    path = gallery_manifest(folder)
    if not path.is_file():
        return []
    try:
        raw = json.loads(path.read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as exc:
        raise ValueError("gallery.json is invalid") from exc
    if not isinstance(raw, list):
        raise ValueError("gallery.json must contain a list")
    entries: list[dict[str, str]] = []
    for index, item in enumerate(raw, start=1):
        if isinstance(item, str):
            entries.append({"id": f"image-{index:03d}", "src": item, "alt": ""})
        elif isinstance(item, dict) and isinstance(item.get("src"), str):
            image_id = str(item.get("id", f"image-{index:03d}"))
            entries.append({"id": image_id, "src": item["src"], "alt": str(item.get("alt", ""))})
    return entries


def write_gallery(folder: Path, entries: list[dict[str, str]]) -> None:
    path = gallery_manifest(folder)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(entries, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def gallery_local_path(folder: Path, source: str) -> Path | None:
    if source.startswith(("http:", "https:", "data:")):
        return None
    target = (folder / "assets" / "gallery" / source).resolve()
    images = (folder / "assets" / "gallery").resolve()
    if not target.is_relative_to(images) or target.suffix.lower() not in IMAGE_SUFFIXES:
        return None
    return target


def next_library_id(folder: Path) -> str:
    images = gallery_manifest(folder).parent
    images.mkdir(parents=True, exist_ok=True)
    occupied = [4]  # image-004 was renamed to the reserved portrait.png
    occupied.extend(int(match.group(1)) for path in images.glob("image-*.*") if (match := re.fullmatch(r"image-(\d+)", path.stem)))
    occupied.extend(int(match.group(1)) for item in read_gallery(folder) if (match := re.fullmatch(r"image-(\d+)", item["id"])))
    return f"image-{max(occupied, default=0) + 1:03d}"


def assign_library_image(folder: Path, variable: str, image_id: str) -> dict[str, str]:
    entry = next((item for item in read_gallery(folder) if item["id"] == image_id), None)
    if not entry:
        raise ValueError("Image library item was not found")
    local = gallery_local_path(folder, entry["src"])
    if local:
        if not local.is_file():
            raise ValueError("Local image file was not found")
        update_image_link(folder, variable, local)
    else:
        update_image_url(folder, variable, entry["src"])
    return entry


def image_entries(folder: Path, name: str) -> list[dict[str, object]]:
    links = variables(folder / "assets" / "data" / "character-links.css")
    entries: list[dict[str, object]] = []
    for variable, raw_value in links.items():
        if not is_image_variable(variable):
            continue
        local = image_path(folder, links, variable)
        if local:
            relative = local.relative_to(folder).as_posix()
            entries.append({"variable": variable, "path": relative, "url": f"/asset?name={name}&path={relative}", "external": False, "pinterestAllowed": pinterest_allowed(variable)})
            continue
        match = URL.match(raw_value.strip())
        remote = external_image_url(match.group(1)) if match and pinterest_allowed(variable) else None
        if remote:
            entries.append({"variable": variable, "path": "External URL", "url": remote, "external": True, "pinterestAllowed": True})
            continue
        # Keep this slot visible even before its first image is chosen.
        if variable == "--hero-title-pattern":
            entries.append({"variable": variable, "path": "Not set", "url": "", "external": False, "pinterestAllowed": True})
    return entries


def update_colors(path: Path, updates: dict[str, str]) -> None:
    original = path.read_text(encoding="utf-8-sig")
    for name, color in updates.items():
        if not re.fullmatch(r"--[\w-]+", name) or not re.fullmatch(r"#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?", color):
            raise ValueError("Invalid colour value")
        pattern = re.compile(rf"(?m)^(\s*{re.escape(name)}\s*:\s*)[^;]+;")
        original, changed = pattern.subn(rf"\g<1>{color};", original, count=1)
        if not changed:
            raise ValueError(f"Colour variable not found: {name}")
    path.write_text(original, encoding="utf-8")


def update_image_link(folder: Path, variable: str, target: Path) -> None:
    path = folder / "assets" / "data" / "character-links.css"
    original = path.read_text(encoding="utf-8-sig")
    relative = Path(os.path.relpath(target, path.parent)).as_posix()
    pattern = re.compile(rf"(?m)^(\s*{re.escape(variable)}\s*:\s*)url\([^;]*\);")
    updated, changed = pattern.subn(rf"\g<1>url('{relative}');", original, count=1)
    if not changed:
        raise ValueError(f"Image variable not found: {variable}")
    path.write_text(updated, encoding="utf-8")


def update_image_url(folder: Path, variable: str, remote_url: str) -> None:
    if not pinterest_allowed(variable) or not external_image_url(remote_url):
        raise ValueError("Use a direct i.pinimg.com or f2.toyhou.se image URL")
    path = folder / "assets" / "data" / "character-links.css"
    original = path.read_text(encoding="utf-8-sig")
    pattern = re.compile(rf"(?m)^(\s*{re.escape(variable)}\s*:\s*)url\([^;]*\);")
    updated, changed = pattern.subn(rf"\g<1>url('{remote_url}');", original, count=1)
    if not changed:
        raise ValueError(f"Image variable not found: {variable}")
    path.write_text(updated, encoding="utf-8")


def update_mass_link(folder: Path, variable: str, remote_url: str, stamp: str) -> bool:
    """Write an external image URL and retain the prior CSS beside character metadata."""
    parsed = urlparse(remote_url.strip())
    if parsed.scheme not in {"https", "http"} or not parsed.netloc:
        raise ValueError("Use a direct http(s) image URL")
    if not is_image_variable(variable):
        raise ValueError("Unknown image slot")
    path = folder / "assets" / "data" / "character-links.css"
    original = path.read_text(encoding="utf-8-sig")
    escaped = remote_url.strip().replace("'", "%27")
    pattern = re.compile(rf"(?m)^(\s*{re.escape(variable)}\s*:\s*)[^;]*;")
    updated, changed = pattern.subn(rf"\g<1>url('{escaped}');", original, count=1)
    if not changed:
        root = re.search(r"(?m)^:root\s*\{", original)
        if not root:
            raise ValueError(f"Missing :root in {path}")
        updated = original[:root.end()] + f"\n  {variable}: url('{escaped}');" + original[root.end():]
    if updated == original:
        return False
    backup = folder / ".character" / "backups" / f"mass-links-{stamp}"
    backup.mkdir(parents=True, exist_ok=True)
    shutil.copy2(path, backup / "character-links.css")
    path.write_text(updated, encoding="utf-8")
    return True

def remove_unreferenced_local_image(folder: Path, previous: Path | None) -> bool:
    """Remove a replaced asset only when no link variable still owns it."""
    if previous is None or not previous.is_file():
        return False
    links = variables(folder / "assets" / "data" / "character-links.css")
    if any(image_path(folder, links, name) == previous for name in links):
        return False
    previous.unlink()
    return True


BUNDLE_IMAGE_VARIABLES = (
    "--description-image-1", "--description-image-2", "--description-image-3", "--description-image-4",
    "--hero-title-pattern", "--page-background", "--background-main-pattern",
)


def set_link_raw(folder: Path, variable: str, value: str) -> None:
    path = folder / "assets" / "data" / "character-links.css"
    original = path.read_text(encoding="utf-8-sig")
    safe_value = value.strip() or "url('')"
    pattern = re.compile(rf"(?m)^(\s*{re.escape(variable)}\s*:\s*)[^;]*;")
    updated, changed = pattern.subn(rf"\g<1>{safe_value};", original, count=1)
    if not changed:
        root = re.search(r"(?m)^:root\s*\{", original)
        if not root:
            raise ValueError(f"Missing :root in {path}")
        updated = original[:root.end()] + f"\n  {variable}: {safe_value};" + original[root.end():]
    path.write_text(updated, encoding="utf-8")


def copy_image_bundle(source: Path, destination: Path) -> None:
    if source.resolve() == destination.resolve():
        raise ValueError("Choose a different character for the image bundle")
    source_links = variables(source / "assets" / "data" / "character-links.css")
    for variable in BUNDLE_IMAGE_VARIABLES:
        local = image_path(source, source_links, variable)
        if local and local.is_file():
            suffix = local.suffix.lower()
            label = variable.removeprefix("--").replace("-", "_")
            target = destination / "assets" / "gallery" / f"bundle_{label}{suffix}"
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(local, target)
            update_image_link(destination, variable, target)
        else:
            # External URLs and intentionally blank slots remain exact links.
            set_link_raw(destination, variable, source_links.get(variable, "url('')"))

def copy_description_images(source: Path, destination: Path) -> None:
    if source.resolve() == destination.resolve():
        raise ValueError("Choose a different character for the Description copy")
    source_links = variables(source / "assets" / "data" / "character-links.css")
    for number in range(1, 5):
        variable = f"--description-image-{number}"
        source_file = image_path(source, source_links, variable)
        if source_file:
            target = destination / "assets" / "gallery" / f"02_description-{number:02d}{source_file.suffix.lower()}"
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source_file, target)
            update_image_link(destination, variable, target)
            continue
        match = URL.match(source_links.get(variable, "").strip())
        remote = external_image_url(match.group(1)) if match else None
        if remote:
            update_image_url(destination, variable, remote)
            continue
        raise ValueError(f"Source Description image {number} is missing or unsupported")


def jpeg_to_png(data: bytes) -> bytes:
    try:
        from PIL import Image, ImageOps
    except ImportError as exc:
        raise ValueError("Pillow is required to convert JPG/JPEG images") from exc
    with Image.open(io.BytesIO(data)) as image:
        image.load()
        image = ImageOps.exif_transpose(image).convert("RGB")
        output = io.BytesIO()
        image.save(output, format="PNG")
        return output.getvalue()


def update_fonts(path: Path, updates: dict[str, str]) -> None:
    allowed = {"--font-accent", "--font-primary", "--font-secondary"}
    original = path.read_text(encoding="utf-8-sig")
    for name, value in updates.items():
        if name not in allowed or any(character in value for character in "\r\n;"):
            raise ValueError("Invalid font value")
        pattern = re.compile(rf"(?m)^(\s*{re.escape(name)}\s*:\s*)[^;]+;")
        original, changed = pattern.subn(rf"\g<1>{value};", original, count=1)
        if not changed:
            raise ValueError(f"Font variable not found: {name}")
    path.write_text(original, encoding="utf-8")


def update_data(path: Path, updates: dict[str, str]) -> None:
    allowed = {
        "--page-title", "--theme-symbol", "--description",
        "--description-2", "--quote", "--quote-author", "--personality", "--trivia",
        "--info-role", "--info-origin", "--track-1-name", "--track-1-artist",
        "--track-2-name", "--track-2-artist", "--character-universe",
    }
    original = path.read_text(encoding="utf-8-sig")
    for name, value in updates.items():
        value = value.replace("\r", " ").replace("\n", " ").strip()
        if not re.fullmatch(r"--[\w-]+", name):
            raise ValueError(f"Invalid text variable: {name}")
        escaped = value.replace("\\", "\\\\").replace('"', '\\"')
        pattern = re.compile(rf'(?m)^(\s*{re.escape(name)}\s*:\s*)"(?:\\.|[^"\\])*";')
        original, changed = pattern.subn(lambda match: f'{match.group(1)}"{escaped}";', original, count=1)
        if not changed:
            raise ValueError(f"Data variable not found: {name}")
    path.write_text(original, encoding="utf-8")


def rewrite_variables(path: Path, values: dict[str, str], quote_values: bool) -> None:
    """Write an ordered variable map; used by the focused data editor."""
    if not isinstance(values, dict):
        raise ValueError("Variables are missing")
    lines: list[str] = [":root {"]
    for name, value in values.items():
        if not re.fullmatch(r"--[a-zA-Z][\w-]*", str(name)):
            raise ValueError(f"Invalid variable name: {name}")
        raw = str(value).replace("\r", " ").replace("\n", " ").strip()
        if quote_values:
            raw = '"' + raw.replace("\\", "\\\\").replace('"', '\\"') + '"'
        elif not re.fullmatch(r"#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?", raw):
            raise ValueError(f"Invalid colour: {name}")
        lines.append(f"  {name}: {raw};")
    lines.append("}")
    backup = path.parent.parent.parent / ".character" / "backups" / f"data-editor-{datetime.now().strftime('%Y%m%d-%H%M%S-%f')}"
    backup.mkdir(parents=True, exist_ok=True)
    if path.is_file():
        shutil.copy2(path, backup / path.name)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


class EditorHandler(BaseHTTPRequestHandler):
    def log_message(self, *_args: object) -> None:
        pass

    def respond(self, status: int, body: bytes, content_type: str = "application/json") -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def json(self, status: int, payload: object) -> None:
        self.respond(status, json.dumps(payload, ensure_ascii=False).encode("utf-8"))

    def body(self) -> dict[str, object]:
        size = int(self.headers.get("Content-Length", "0"))
        if size > 30 * 1024 * 1024:
            raise ValueError("File is too large (limit: 30 MB)")
        return json.loads(self.rfile.read(size).decode("utf-8"))

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        try:
            if parsed.path.startswith("/site/"):
                relative = Path(unquote(parsed.path.removeprefix("/site/")))
                target = (ENGINE_ROOT / relative).resolve()
                if not target.is_file() or not target.is_relative_to(ENGINE_ROOT.resolve()):
                    raise ValueError("Site file not found")
                mime = {
                    ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
                    ".js": "text/javascript; charset=utf-8", ".png": "image/png",
                    ".gif": "image/gif", ".webp": "image/webp", ".jpg": "image/jpeg",
                    ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".mp3": "audio/mpeg",
                }.get(target.suffix.lower(), "application/octet-stream")
                return self.respond(HTTPStatus.OK, target.read_bytes(), mime)

            if parsed.path == "/api/headers":
                return self.json(HTTPStatus.OK, header_templates())
            if parsed.path == "/api/layouts":
                return self.json(HTTPStatus.OK, layout_templates())

            if parsed.path == "/api/characters":
                result = []
                for folder in sorted(path for path in CHARACTERS.iterdir() if path.is_dir() and path.name != "00_code"):
                    data = variables(folder / "assets" / "data" / "character-data.css")
                    result.append({"name": folder.name, "universe": css_value(data.get("--character-universe", '"Unassigned"')), "hidden": character_hidden(folder), "header": yaml_value(folder / ".character" / "character.yaml", "header")})
                return self.json(HTTPStatus.OK, result)

            if parsed.path == "/api/character":
                name = parse_qs(parsed.query).get("name", [""])[0]
                folder = character_dir(name)
                data = variables(folder / "assets" / "data" / "character-data.css")
                colors = variables(folder / "assets" / "data" / "character-colors.css")
                fonts = variables(folder / "assets" / "data" / "character-font.css")
                images = image_entries(folder, name)
                return self.json(HTTPStatus.OK, {"name": name, "data": {key: css_value(value) for key, value in data.items()}, "colors": colors, "fonts": fonts, "images": images, "library": read_gallery(folder), "hidden": character_hidden(folder), "header": yaml_value(folder / ".character" / "character.yaml", "header"), "layout": yaml_value(folder / ".character" / "character.yaml", "layout")})

            if parsed.path == "/data-editor.html":
                return self.respond(HTTPStatus.OK, (Path(__file__).parent / "data-editor.html").read_bytes(), "text/html; charset=utf-8")

            if parsed.path == "/api/gallery":
                name = parse_qs(parsed.query).get("name", [""])[0]
                return self.json(HTTPStatus.OK, {"entries": read_gallery(character_dir(name))})

            if parsed.path == "/asset":
                query = parse_qs(parsed.query)
                folder = character_dir(query.get("name", [""])[0])
                relative = Path(query.get("path", [""])[0])
                target = (folder / relative).resolve()
                if not target.is_file() or not target.is_relative_to((folder / "assets").resolve()):
                    raise ValueError("Asset not found")
                mime = {".png": "image/png", ".gif": "image/gif", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}.get(target.suffix.lower(), "application/octet-stream")
                return self.respond(HTTPStatus.OK, target.read_bytes(), mime)

            if parsed.path in {"/", "/index.html"}:
                return self.respond(HTTPStatus.OK, (Path(__file__).parent / "index.html").read_bytes(), "text/html; charset=utf-8")
            return self.respond(HTTPStatus.NOT_FOUND, b"Not found", "text/plain")
        except (ValueError, OSError) as error:
            self.json(HTTPStatus.BAD_REQUEST, {"error": str(error)})

    def do_POST(self) -> None:  # noqa: N802
        try:
            payload = self.body()
            name = str(payload.get("name", ""))
            folder = character_dir(name)

            if self.path == "/api/mass-link":
                names = payload.get("names")
                variable = str(payload.get("variable", ""))
                remote_url = str(payload.get("url", ""))
                if not isinstance(names, list) or not names:
                    raise ValueError("Choose at least one character")
                if len(names) > 200:
                    raise ValueError("Too many characters")
                stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
                changed = 0
                for item in names:
                    target = character_dir(str(item))
                    changed += update_mass_link(target, variable, remote_url, stamp)
                return self.json(HTTPStatus.OK, {"ok": True, "changed": changed, "backup": f".character/backups/mass-links-{stamp}"})
            if self.path == "/api/colors":
                updates = payload.get("colors")
                if not isinstance(updates, dict):
                    raise ValueError("Colours are missing")
                update_colors(folder / "assets" / "data" / "character-colors.css", {str(key): str(value) for key, value in updates.items()})
                return self.json(HTTPStatus.OK, {"ok": True})

            if self.path == "/api/fonts":
                updates = payload.get("fonts")
                if not isinstance(updates, dict):
                    raise ValueError("Fonts are missing")
                update_fonts(folder / "assets" / "data" / "character-font.css", {str(key): str(value) for key, value in updates.items()})
                return self.json(HTTPStatus.OK, {"ok": True})

            if self.path == "/api/header":
                header_id = str(payload.get("header", ""))
                available = {item["id"] for item in header_templates()}
                if header_id not in available:
                    raise ValueError("Unknown Header template")
                update_yaml_value(folder / ".character" / "character.yaml", "header", header_id)
                return self.json(HTTPStatus.OK, {"ok": True, "header": header_id})
            if self.path == "/api/layout":
                layout_id = str(payload.get("layout", ""))
                backup = apply_layout(folder, layout_id)
                return self.json(HTTPStatus.OK, {"ok": True, "layout": layout_id, "backup": backup})
            if self.path == "/api/hidden":
                hidden = payload.get("hidden")
                if not isinstance(hidden, bool):
                    raise ValueError("Hidden status is missing")
                update_character_hidden(folder, hidden)
                return self.json(HTTPStatus.OK, {"ok": True, "hidden": hidden})
            if self.path == "/api/data":
                updates = payload.get("data")
                if not isinstance(updates, dict):
                    raise ValueError("Character data is missing")
                update_data(folder / "assets" / "data" / "character-data.css", {str(key): str(value) for key, value in updates.items()})
                return self.json(HTTPStatus.OK, {"ok": True})
            if self.path == "/api/data-variables":
                rewrite_variables(folder / "assets" / "data" / "character-data.css", payload.get("values"), True)
                return self.json(HTTPStatus.OK, {"ok": True})
            if self.path == "/api/color-variables":
                rewrite_variables(folder / "assets" / "data" / "character-colors.css", payload.get("values"), False)
                return self.json(HTTPStatus.OK, {"ok": True})

            if self.path == "/api/open-assets":
                assets = (folder / "assets").resolve()
                if not assets.is_dir() or not assets.is_relative_to(folder.resolve()):
                    raise ValueError("Assets folder not found")
                if not hasattr(os, "startfile"):
                    raise ValueError("Opening Explorer is available only on Windows")
                os.startfile(str(assets))  # type: ignore[attr-defined]
                return self.json(HTTPStatus.OK, {"ok": True})

            if self.path == "/api/image":
                variable = str(payload.get("variable", ""))
                filename = str(payload.get("filename", ""))
                encoded = str(payload.get("data", ""))
                target = image_variables(folder).get(variable)
                if not target:
                    raise ValueError("Unknown image target")
                suffix = Path(filename).suffix.lower()
                if suffix not in {".png", ".gif", ".jpg", ".jpeg"}:
                    raise ValueError("Choose a PNG, GIF, JPG or JPEG file")
                raw = base64.b64decode(encoded, validate=True)
                if not raw:
                    raise ValueError("Empty file")
                if suffix in {".jpg", ".jpeg"}:
                    raw = jpeg_to_png(raw)
                    suffix = ".png"
                if suffix != target.suffix.lower():
                    target = target.with_suffix(suffix)
                    update_image_link(folder, variable, target)
                target.write_bytes(raw)
                return self.json(HTTPStatus.OK, {"ok": True, "path": str(target.relative_to(folder)).replace("\\", "/")})

            if self.path == "/api/image-url":
                variable = str(payload.get("variable", ""))
                remote_url = str(payload.get("url", ""))
                previous = image_variables(folder).get(variable)
                update_image_url(folder, variable, remote_url)
                removed = remove_unreferenced_local_image(folder, previous)
                return self.json(HTTPStatus.OK, {"ok": True, "url": remote_url, "removedLocal": removed})

            if self.path == "/api/gallery-upload":
                filename = str(payload.get("filename", ""))
                encoded = str(payload.get("data", ""))
                alt = str(payload.get("alt", "")).replace("\r", " ").replace("\n", " ")[:240]
                suffix = Path(filename).suffix.lower()
                if suffix not in {".png", ".gif", ".jpg", ".jpeg"}:
                    raise ValueError("Choose a PNG, GIF, JPG or JPEG file")
                raw = base64.b64decode(encoded, validate=True)
                if not raw:
                    raise ValueError("Empty file")
                if suffix in {".jpg", ".jpeg"}:
                    raw, suffix = jpeg_to_png(raw), ".png"
                image_id = next_library_id(folder)
                target = gallery_manifest(folder).parent / f"{image_id}{suffix}"
                target.write_bytes(raw)
                entries = read_gallery(folder)
                entry = {"id": image_id, "src": target.name, "alt": alt}
                entries.append(entry)
                write_gallery(folder, entries)
                return self.json(HTTPStatus.OK, {"ok": True, "entry": entry})

            if self.path == "/api/gallery-remove":
                index = payload.get("index")
                if not isinstance(index, int):
                    raise ValueError("Gallery item index is invalid")
                entries = read_gallery(folder)
                if not 0 <= index < len(entries):
                    raise ValueError("Gallery item was not found")
                removed = entries.pop(index)
                write_gallery(folder, entries)
                local = gallery_local_path(folder, removed["src"])
                links = (folder / "assets" / "data" / "character-links.css").read_text(encoding="utf-8-sig")
                if local and local.is_file() and local.name not in links and all(item["src"] != removed["src"] for item in entries):
                    local.unlink()
                return self.json(HTTPStatus.OK, {"ok": True})

            if self.path == "/api/image-assign":
                variable = str(payload.get("variable", ""))
                image_id = str(payload.get("imageId", ""))
                entry = assign_library_image(folder, variable, image_id)
                return self.json(HTTPStatus.OK, {"ok": True, "entry": entry})

            if self.path == "/api/copy-image-bundle":
                source_name = str(payload.get("source", ""))
                source_folder = character_dir(source_name)
                copy_image_bundle(source_folder, folder)
                return self.json(HTTPStatus.OK, {"ok": True, "slots": len(BUNDLE_IMAGE_VARIABLES)})
            if self.path == "/api/copy-description-images":
                source_name = str(payload.get("source", ""))
                source_folder = character_dir(source_name)
                copy_description_images(source_folder, folder)
                return self.json(HTTPStatus.OK, {"ok": True})

            return self.json(HTTPStatus.NOT_FOUND, {"error": "Unknown action"})
        except (ValueError, OSError, json.JSONDecodeError) as error:
            self.json(HTTPStatus.BAD_REQUEST, {"error": str(error)})


if __name__ == "__main__":
    print(f"Character Editor: http://{HOST}:{PORT}")
    ThreadingHTTPServer((HOST, PORT), EditorHandler).serve_forever()

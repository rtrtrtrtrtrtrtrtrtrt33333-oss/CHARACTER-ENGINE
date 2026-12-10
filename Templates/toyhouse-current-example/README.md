# Canonical Toyhouse example

`toyhouse-page.html` is the reference copy of the current character-page design,
generated from **Testing Dummy**. It is the visual and structural example for
future Toyhouse exports.

The first outer `<div>` intentionally contains local CSS variables:

```html
--accent
--bg-main
--bg-primary
--bg-secondary
--bg-tertiary
--text
--muted
```

They cascade to every nested element, so a copy can be recoloured by editing
only those values. Do not edit this reference as if it were a character page;
change Testing Dummy or `00_tools/toyhouse-exporter/exporter.py`, regenerate,
then intentionally refresh the reference copy.

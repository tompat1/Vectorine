---
name: convert-to-webp
description: >-
  Convert image files (PNG, JPG, JPEG, GIF, TIFF, BMP) into optimized WebP format with custom quality,
  lossless modes, and batch directory conversion. Use this skill whenever requested to convert images to WebP,
  optimize asset sizes for web apps, or compress graphics.
---

# Convert to WebP Skill

This skill provides step-by-step instructions and automated tools for converting raster images into modern, highly optimized **WebP** images.

WebP provides 25-35% better compression than PNG or JPEG while maintaining full alpha transparency (alpha channel) and animation capabilities.

---

## Quick Start (Automated Script)

Use the built-in Python conversion utility: [convert_to_webp.py](./scripts/convert_to_webp.py)

### 1. Single File Conversion (Default Quality: 85)
```bash
python3 .agents/skills/convert-to-webp/scripts/convert_to_webp.py -i path/to/image.png
```

### 2. High-Quality / Specific Output Path
```bash
python3 .agents/skills/convert-to-webp/scripts/convert_to_webp.py -i input.jpg -o output.webp -q 90
```

### 3. Lossless Mode (Logos, Icons, Line Art)
```bash
python3 .agents/skills/convert-to-webp/scripts/convert_to_webp.py -i logo.png -l
```

### 4. Batch Directory Conversion (Recursive)
```bash
python3 .agents/skills/convert-to-webp/scripts/convert_to_webp.py -i public/images -r -q 80
```

---

## Conversion Modes & Best Practices

| Asset Type | Recommended Settings | Example Command |
| :--- | :--- | :--- |
| **Photos & Hero Images** | Lossy, Quality 80-85 | `python3 ... -i photo.jpg -q 85` |
| **Logos & Flat Graphics** | Lossless Mode (`-l`) | `python3 ... -i logo.png -l` |
| **UI Icons & Badges** | Lossy, Quality 90 | `python3 ... -i icon.png -q 90` |
| **Thumbnails & Cards** | Max dimension constraint (`-m 800`) | `python3 ... -i hero.png -m 800 -q 80` |

---

## Alternative One-Liners

### Using `cwebp` CLI (if installed)
```bash
cwebp -q 85 input.png -o output.webp
```

### Using Node.js + `sharp`
```javascript
const sharp = require('sharp');
sharp('input.png').webp({ quality: 85 }).toFile('output.webp');
```

---

## Verification

After conversion, verify the output file existence and compression savings:
```bash
ls -lh input.png output.webp
```

#!/usr/bin/env python3
"""
Convert image files (PNG, JPG, JPEG, GIF, TIFF, BMP, etc.) to WebP format.
Supports single file conversion and batch directory conversion.
"""

import argparse
import os
import sys
from PIL import Image

SUPPORTED_EXTENSIONS = {".png", ".jpg", ".jpeg", ".gif", ".tiff", ".bmp", ".webp"}

def convert_file(input_path, output_path, quality=85, lossless=False, max_dim=None):
    try:
        img = Image.open(input_path)
        
        # Preserve animation for animated GIFs / WebP
        is_animated = getattr(img, "is_animated", False)
        
        # Resize if max_dim specified
        if max_dim:
            img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        
        # Ensure directory exists
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        
        save_kwargs = {"format": "WEBP"}
        if lossless:
            save_kwargs["lossless"] = True
        else:
            save_kwargs["quality"] = quality

        if is_animated:
            save_kwargs["save_all"] = True

        img.save(output_path, **save_kwargs)
        
        in_size = os.path.getsize(input_path)
        out_size = os.path.getsize(output_path)
        savings = (1 - (out_size / in_size)) * 100 if in_size > 0 else 0
        
        print(f"✔ Converted: {input_path} -> {output_path}")
        print(f"  Size: {in_size / 1024:.1f} KB -> {out_size / 1024:.1f} KB ({savings:+.1f}% saved)")
        return True
    except Exception as e:
        print(f"✖ Error converting {input_path}: {e}", file=sys.stderr)
        return False

def main():
    parser = argparse.ArgumentParser(description="Convert images to WebP format.")
    parser.add_argument("-i", "--input", required=True, help="Input file or directory path")
    parser.add_argument("-o", "--output", help="Output file or directory path (default: same folder with .webp extension)")
    parser.add_argument("-q", "--quality", type=int, default=85, help="WebP quality (1-100, default: 85)")
    parser.add_argument("-l", "--lossless", action="store_true", help="Use lossless WebP compression")
    parser.add_argument("-r", "--recursive", action="store_true", help="Recursively process subdirectories")
    parser.add_argument("-m", "--max-dimension", type=int, help="Optional max width/height constraint")

    args = parser.parse_args()

    input_path = os.path.abspath(args.input)
    if not os.path.exists(input_path):
        print(f"Error: Input path '{input_path}' does not exist.", file=sys.stderr)
        sys.exit(1)

    if os.path.isfile(input_path):
        out_path = args.output
        if not out_path:
            base, _ = os.path.splitext(input_path)
            out_path = base + ".webp"
        convert_file(input_path, out_path, args.quality, args.lossless, args.max_dimension)

    elif os.path.isdir(input_path):
        out_dir = args.output or input_path
        files_to_convert = []

        if args.recursive:
            for root, _, files in os.walk(input_path):
                for f in files:
                    ext = os.path.splitext(f)[1].lower()
                    if ext in SUPPORTED_EXTENSIONS and ext != ".webp":
                        files_to_convert.append(os.path.join(root, f))
        else:
            for f in os.listdir(input_path):
                full = os.path.join(input_path, f)
                if os.path.isfile(full):
                    ext = os.path.splitext(f)[1].lower()
                    if ext in SUPPORTED_EXTENSIONS and ext != ".webp":
                        files_to_convert.append(full)

        if not files_to_convert:
            print(f"No non-WebP image files found in '{input_path}'.")
            return

        print(f"Found {len(files_to_convert)} image(s) to convert...")
        converted = 0
        for src in files_to_convert:
            rel = os.path.relpath(src, input_path)
            base_rel, _ = os.path.splitext(rel)
            dst = os.path.join(out_dir, base_rel + ".webp")
            if convert_file(src, dst, args.quality, args.lossless, args.max_dimension):
                converted += 1

        print(f"\nCompleted! Converted {converted}/{len(files_to_convert)} files.")

if __name__ == "__main__":
    main()

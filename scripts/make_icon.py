"""Génère l'icône de l'application (build/icon.png)."""

from pathlib import Path

from PIL import Image, ImageDraw

SIZE = 512
ACCENT = (210, 255, 0, 255)
ACCENT_DARK = (170, 215, 0, 255)

image = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)

# Fond
draw.rounded_rectangle((8, 8, SIZE - 8, SIZE - 8), radius=104, fill=(10, 10, 12, 255))
draw.rounded_rectangle((8, 8, SIZE - 8, SIZE - 8), radius=104, outline=(55, 60, 30, 255), width=4)

# Deux ailes stylisées formant un « F »
draw.polygon([(118, 330), (250, 118), (306, 118), (188, 330)], fill=ACCENT)
draw.polygon([(248, 330), (382, 118), (438, 118), (320, 330)], fill=ACCENT_DARK)
draw.rounded_rectangle((118, 352, 392, 396), radius=22, fill=ACCENT)

out = Path(__file__).resolve().parent.parent / "build" / "icon.png"
out.parent.mkdir(parents=True, exist_ok=True)
image.save(out)
print(f"Icône générée : {out}")

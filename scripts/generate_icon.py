from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)

canvas_size = 512
base = Image.new("RGBA", (canvas_size, canvas_size), "#0B1220")
draw = ImageDraw.Draw(base)

for radius, color, inset in [
    (72, "#1B6E8A", 30),
    (60, "#1AA772", 72),
    (46, "#E8F0FF", 128),
]:
    draw.rounded_rectangle(
        (inset, inset, canvas_size - inset, canvas_size - inset),
        radius=radius,
        outline=color,
        width=18,
    )

accent_points = [
    (116, 170),
    (160, 126),
    (352, 126),
    (396, 170),
    (396, 342),
    (352, 386),
    (160, 386),
    (116, 342),
]
draw.polygon(accent_points, fill="#10263C")

font = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf", 220)
draw.text((144, 120), "i", font=font, fill="#E8F0FF")
draw.rounded_rectangle((238, 156, 338, 352), radius=28, fill="#1AA772")
draw.rectangle((264, 178, 312, 330), fill="#0B1220")
draw.rounded_rectangle((330, 202, 378, 306), radius=16, fill="#F4B942")

shadow = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
shadow_draw = ImageDraw.Draw(shadow)
shadow_draw.rounded_rectangle((86, 86, 426, 426), radius=88, outline=(0, 0, 0, 64), width=28)
base = Image.alpha_composite(shadow, base)

png_path = ASSETS / "icon.png"
ico_path = ASSETS / "icon.ico"
base.save(png_path)
base.save(ico_path, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

print(f"Generated {png_path}")
print(f"Generated {ico_path}")

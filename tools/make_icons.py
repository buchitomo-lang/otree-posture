#!/usr/bin/env python3
"""アプリアイコンの生成スクリプト（要 Pillow）

  python3 tools/make_icons.py

icons/icon-192.png, icon-512.png, icon-512-maskable.png を作り直す。
maskable はホーム画面で角を丸く切られても欠けないよう、背景を全面に敷いて
中身を中央80%の安全領域に収めている。
"""
from PIL import Image, ImageDraw

TEAL = (0, 155, 148, 255)
PINK = (224, 178, 181, 255)
WHITE = (255, 255, 255, 255)


def draw_icon(S, rounded=True, scale=1.0):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded:
        m = int(S * 0.055)
        d.rounded_rectangle([m, m, S - m, S - m], radius=int(S * 0.225), fill=TEAL)
    else:
        d.rectangle([0, 0, S, S], fill=TEAL)

    cx, cy = S // 2, S // 2
    def P(fx, fy):
        return (cx + (fx * S - cx) * scale, cy + (fy * S - cy) * scale)
    L = lambda f: f * S * scale

    g = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(g)
    gd.line([P(0.5, 0.13), P(0.5, 0.87)], fill=PINK[:3] + (110,), width=max(3, int(L(0.007))))
    for gy in (0.30, 0.47, 0.64, 0.81):
        gd.line([P(0.17, gy), P(0.83, gy)], fill=(255, 255, 255, 55), width=max(2, int(L(0.005))))
    img = Image.alpha_composite(img, g)
    d = ImageDraw.Draw(img)

    lw = max(3, int(L(0.029)))
    head_r = L(0.078)
    hcx, hcy = P(0.5, 0.255)
    sh = P(0.5, 0.41); hip = P(0.5, 0.565)
    knee_y = P(0.5, 0.695)[1]; ank_y = P(0.5, 0.815)[1]
    half_sh, half_hip, half_leg = L(0.150), L(0.082), L(0.080)

    d.line([(hcx, hcy + head_r - L(0.006)), hip], fill=WHITE, width=lw)
    d.line([(sh[0] - half_sh, sh[1]), (sh[0] + half_sh, sh[1])], fill=WHITE, width=lw)
    for s in (-1, 1):
        d.line([(sh[0] + s * half_sh, sh[1]), P(0.5 + s * 0.185, 0.585)], fill=WHITE, width=lw)
        d.line([(hip[0] + s * half_hip, hip[1]), (hip[0] + s * half_leg, knee_y)], fill=WHITE, width=lw)
        d.line([(hip[0] + s * half_leg, knee_y), (hip[0] + s * half_leg, ank_y)], fill=WHITE, width=lw)
        d.line([(hip[0] + s * half_leg - L(0.018), ank_y + L(0.014)),
                (hip[0] + s * half_leg + L(0.018), ank_y + L(0.014))],
               fill=WHITE, width=max(3, int(L(0.020))))
    d.line([(hip[0] - half_hip, hip[1]), (hip[0] + half_hip, hip[1])], fill=WHITE, width=lw)
    d.ellipse([hcx - head_r, hcy - head_r, hcx + head_r, hcy + head_r], fill=WHITE)

    rr = L(0.032)
    joints = [(sh[0] - half_sh, sh[1]), (sh[0] + half_sh, sh[1]),
              (hip[0] - half_hip, hip[1]), (hip[0] + half_hip, hip[1]),
              (hip[0] - half_leg, knee_y), (hip[0] + half_leg, knee_y),
              (hip[0] - half_leg, ank_y), (hip[0] + half_leg, ank_y)]
    for (px, py) in joints:
        d.ellipse([px - rr, py - rr, px + rr, py + rr],
                  fill=PINK, outline=WHITE, width=max(2, int(L(0.009))))
    return img


if __name__ == '__main__':
    draw_icon(1024).resize((192, 192), Image.LANCZOS).save('icons/icon-192.png')
    draw_icon(1024).resize((512, 512), Image.LANCZOS).save('icons/icon-512.png')
    draw_icon(1024, rounded=False, scale=0.78).resize((512, 512), Image.LANCZOS).save('icons/icon-512-maskable.png')
    print('icons/ を更新しました')

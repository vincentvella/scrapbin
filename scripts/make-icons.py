"""Draws every app icon and splash file from one resistor (10k: brown, black, orange, gold).

Run from the repo root: python3 scripts/make-icons.py   (needs rsvg-convert: brew install librsvg)
"""
import subprocess

COPPER, LEAD, STEEL, TAN = '#cf8252', '#3a2114', '#a9abb0', '#f0dcb8'
BANDS = ((292, 64, '#74391a'), (432, 56, '#1a1a1b'), (536, 56, '#ee7b1c'), (668, 64, '#b58a2a'))
# Lying flat, centred on 512,512: two rounded ends easing into a narrower waist.
BODY = ('M300 352 H352 C404 352 412 392 456 392 H568 C612 392 620 352 672 352 H724 A84 84 0 0 1 808 436 V588 '
        'A84 84 0 0 1 724 672 H672 C620 672 612 632 568 632 H456 C412 632 404 672 352 672 H300 A84 84 0 0 1 216 588 V436 A84 84 0 0 1 300 352 Z')
DEFS = f'''<defs><clipPath id="body"><path d="{BODY}"/></clipPath>
<clipPath id="tile"><rect x="100" y="100" width="824" height="824" rx="186"/></clipPath>
<mask id="gaps" maskUnits="userSpaceOnUse" x="-600" y="-600" width="2224" height="2224"><rect x="-600" y="-600" width="2224" height="2224" fill="#fff"/>{''.join(f'<rect x="{x}" y="340" width="{w}" height="344"/>' for x, w, _ in BANDS)}</mask>
<linearGradient id="round" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset=".6" stop-opacity="0"/><stop offset="1" stop-opacity=".3"/></linearGradient></defs>'''


def tilt(inner, scale):
    return f'<g transform="translate(512 512) scale({scale}) rotate(-45) translate(-512 -512)">{inner}</g>'


def leads(color, bleed=True):
    x, w = (-600, 2224) if bleed else (40, 944)
    return f'<rect x="{x}" y="488" width="{w}" height="48" rx="24" fill="{color}"/>'


BANDED = ''.join(f'<rect x="{x}" y="340" width="{w}" height="344" fill="{c}"/>' for x, w, c in BANDS)
RESISTOR = f'<path d="{BODY}" fill="{TAN}"/><g clip-path="url(#body)">{BANDED}</g><path d="{BODY}" fill="url(#round)"/>'
FILL = f'<rect width="1024" height="1024" fill="{COPPER}"/>'
FULL = FILL + tilt(leads(LEAD) + RESISTOR, 1.1)


def png(inner, size, *paths):
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">{DEFS}{inner}</svg>'
    for path in paths:
        subprocess.run(['rsvg-convert', '-w', str(size), '-h', str(size), '-o', path], input=svg.encode(), check=True)


def both(name):
    return f'assets/images/{name}.png', f'desktop/assets/{name}.png'


png(FULL, 1024, 'assets/images/icon.png')
png(FULL, 48, *both('favicon'))
# macOS does not round or inset the icon itself, so the tile is drawn at Apple's 824pt size.
png(f'<g clip-path="url(#tile)"><g transform="translate(512 512) scale(.8047) translate(-512 -512)">{FULL}</g></g>', 1024, 'desktop/assets/icon.png')
png(tilt(leads(STEEL, bleed=False) + RESISTOR, 0.95), 480, *both('splash-icon'))
# Android crops to the middle two thirds, so the body stays inside that and only the leads run out.
png(FILL, 512, *both('android-icon-background'))
png(tilt(leads(LEAD) + RESISTOR, 0.78), 512, *both('android-icon-foreground'))
png(tilt(f'<g fill="#fff" mask="url(#gaps)">{leads("#fff")}<path d="{BODY}"/></g>', 0.78), 432, *both('android-icon-monochrome'))
# iOS 26 layers the icon itself: leads behind, resistor in front, colour from icon.json.
png(tilt(leads(LEAD), 1.1), 1024, 'assets/expo.icon/Assets/leads.png')
png(tilt(RESISTOR, 1.1), 1024, 'assets/expo.icon/Assets/resistor.png')

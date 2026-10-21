#!/bin/sh
# Re-renders build/icon.png (1024x1024) from the clinic launcher artwork in
# mobile/android/app/src/clinic/res (ic_launcher_paw.xml + ic_launcher_background.xml)
# using ImageMagick's SVG-path drawing, so no SVG delegate is needed.
# electron-builder derives icon.icns / icon.ico from this PNG.
set -e
cd "$(dirname "$0")"
CROSS='M26 8h12a3 3 0 0 1 3 3v12h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H41v12a3 3 0 0 1-3 3H26a3 3 0 0 1-3-3V41H11a3 3 0 0 1-3-3V26a3 3 0 0 1 3-3h12V11a3 3 0 0 1 3-3z'
HEART='M32 40.5c-5.5-3.7-8.6-6.6-8.6-9.9a4.4 4.4 0 0 1 8.6-1.4 4.4 4.4 0 0 1 8.6 1.4c0 3.3-3.1 6.2-8.6 9.9z'
convert -size 1024x1024 xc:none -fill '#1E3A5F' -draw "roundrectangle 0,0 1023,1023 230,230" \
  -draw "translate 512,512 scale 11.5,11.5 translate -32,-32 fill #FFFFFF path '$CROSS'" \
  -draw "translate 512,512 scale 11.5,11.5 translate -32,-32 fill #1E3A5F path '$HEART'" \
  -depth 8 PNG32:icon.png
convert icon.png -define icon:auto-resize=256,128,64,48,32,16 icon.ico

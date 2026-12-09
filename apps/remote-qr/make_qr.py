import qrcode, qrcode.image.svg, sys
url = sys.argv[1] if len(sys.argv) > 1 else 'http://192.168.1.50/RemoteTV.apk'
qrcode.make(url, image_factory=qrcode.image.svg.SvgPathFillImage, border=2, box_size=10).save('qr.svg')
print(url)

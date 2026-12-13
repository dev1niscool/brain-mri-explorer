"""Render the anatomical plates locally via the same WebGL programs as the atlas."""
import argparse
import base64
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading

from playwright.sync_api import sync_playwright


def main():
    here = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination', type=Path)
    parser.add_argument('--site', type=Path, default=here.parent.parent)
    parser.add_argument('--frames', type=str, default='47:134')
    parser.add_argument('--size', type=int, default=1680)
    parser.add_argument('--quality', type=int, default=2)
    parser.add_argument('--chromium', type=str)
    parser.add_argument('--cover', action='store_true')
    args = parser.parse_args()
    args.destination.mkdir(exist_ok=True, parents=True)

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *arg, **kw):
            super().__init__(*arg, directory=str(args.site.resolve()), **kw)

        def log_message(self, *arg):
            pass

    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as runner:
            browser = runner.chromium.launch(executable_path=args.chromium,
                args=['--disable-dev-shm-usage', '--disable-background-networking',
                      '--enable-unsafe-swiftshader'])
            page = browser.new_page()
            page.on('pageerror', lambda e: print(str(e), flush=True))
            url = f'http://127.0.0.1:{server.server_port}/'
            page.route(url+'studio.html', lambda route: route.fulfill(
                content_type='text/html', body='<link rel="stylesheet" href="./atlas.css">'))
            page.route(url+'echo.js', lambda route: route.fulfill(
                content_type='text/javascript', body=(here/'echo.js').read_text()))
            page.goto(url+'studio.html')
            if args.cover:
                image = page.evaluate("""async()=>{
                  const {Exhibit,preset,defaults}=await import('./atlas-scene.js?v=2');
                  const {compose}=await import('./atlas-poster.js?v=2');
                  const ex=new Exhibit(document.createElement('canvas'));
                  const s={...defaults(),reveal:.46};
                  await ex.prepare(s);
                  await document.fonts.load('600 48px "Space Grotesk"');
                  const out=document.createElement('canvas');
                  compose(out,ex,s,preset(s),{format:'social',dimensions:[1200,630],theme:'midnight',
                    labels:true,caption:['3D atlas','MRI   /   ANATOMY   /   SIGNAL']});
                  return out.toDataURL().split(',')[1];
                }""")
                (args.destination/'atlas-cover.png').write_bytes(base64.b64decode(image))
            else:
                page.evaluate("""async ([size,q])=>{
                  const {openStudio}=await import('./echo.js');
                  window.frame=await openStudio(size,q);
                }""", [args.size,args.quality])
                requested=[]
                for group in args.frames.split(','):
                    if ':' in group:
                        requested.extend(range(*map(int,group.split(':'))))
                    else:
                        requested.append(int(group))
                for f in requested:
                    output = args.destination/f'echo-{f:03d}.png'
                    image = page.evaluate('f=>window.frame(f)',f)
                    output.write_bytes(base64.b64decode(image))
                    print(output.name,flush=True)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__=='__main__':
    main()

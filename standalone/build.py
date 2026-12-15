#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Package the compiled csTimer source as a static site."""
import argparse
import base64
import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path
upstream = '103f4c2ccdddc0d0c3a574aac1f3e378d02a06e5'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('output', type=Path, help='new or empty output directory')
parser.add_argument('--previous-assets', type=Path, help='previous static build, to retain old asset URLs during rollout')
args = parser.parse_args()
src, dist = Path('src'), Path('dist')
dest = args.output
if dest.exists() and (not dest.is_dir() or any(dest.iterdir())):
    parser.error('output must be a new or empty directory')
dest.mkdir(parents=True, exist_ok=True)
locales=dest/'locales'; locales.mkdir(exist_ok=True)
rev=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
lang=src/'lang'; det=(lang/'langDet.php').read_text()
names=re.search(r"var LANG_SET = '\|([^']+)'",det)[1].split('|')
versions={}
fonts={}
def externalize_fonts(data):
    target=dest/'fonts'
    target.mkdir(exist_ok=True)
    pattern=r"(@font-face\s*\{\s*font-family:\s*'([^']+)';)(\s*src:\s*url\(')data:application/x-font-woff;charset=utf-8;base64,([A-Za-z0-9+/=]+)('\))"
    def replace(m):
        name=m.group(2)
        raw=base64.b64decode(m.group(4), validate=True)
        filename=f"{name.lower()}-{hashlib.sha256(raw).hexdigest()[:10]}.woff"
        (target/filename).write_bytes(raw)
        fonts[name]='/fonts/'+filename
        return m.group(1)+m.group(3)+fonts[name]+m.group(5)
    css=re.sub(pattern,replace,data.decode()).encode()
    assert set(fonts) == {'iconfont'}, fonts
    return css
for name,source in {'js/cstimer.js':dist/'js/cstimer.js','js/jquery.min.js':dist/'js/jquery.min.js','js/twisty.js':dist/'js/twisty.js','css/style.css':src/'css/style.css'}.items():
    p=Path(name); data=source.read_bytes()
    if name=='css/style.css': data=externalize_fonts(data)
    target=p.with_stem(p.stem+'-'+hashlib.sha256(data).hexdigest()[:16])
    (dest/target).parent.mkdir(exist_ok=True)
    (dest/target).write_bytes(data)
    versions[name]='/'+str(target)
    # Old home documents/service workers may briefly keep referencing the old paths.
    legacy=args.previous_assets/p if args.previous_assets else None
    if legacy and legacy.is_file(): shutil.copyfile(legacy,dest/p)
    else: shutil.copyfile(source,dest/p)
template=re.sub(r'^<\?php.*?\?>\n','',(dist/'timer.php').read_text(),count=1,flags=re.S)
template=template.replace('<html manifest="cache.manifest">','<!ignored><html>').replace('<!ignored>','')
preloads=''.join(f'<link rel="preload" href="{fonts[name]}" as="font" type="font/woff" crossorigin>\n' for name in ('iconfont',))
template=template.replace('<head>', '<head>\n  <base href="/">' + preloads)
for name in ['css/style.css','js/jquery.min.js','js/cstimer.js']: template=template.replace(name,versions[name])
boot='''<script>
window.CSTIMER_TWISTY_URL = '''+json.dumps(versions['js/twisty.js'])+''';
const requestedLanguage = new URLSearchParams(location.search).get("lang")?.toLowerCase();
const supportedLanguages = '''+json.dumps(names)+''';
if (supportedLanguages.includes(requestedLanguage) || requestedLanguage === "cn") {
    const target = requestedLanguage === "cn" ? "zh-cn" : requestedLanguage;
    const url = new URL(location.href);
    url.pathname = target === "en-us" ? "/" : "/locales/" + target;
    url.searchParams.delete("lang");
    location.replace(url);
}
</script>'''
for code in names:
    lang_js=(lang/(code+'.js')).read_text().replace('</script','<\\/script')
    title=re.search(r'\$lang == "'+code+r'"\) \{ \?>(.*?)<\?php',det,re.S)[1]
    decl=det[det.index('var CSTIMER_VERSION'):det.index("<?php include('lang/'.$lang.'.js');?>")]
    head=title+boot+'<script>'+decl.replace('<?php echo $version; ?>',rev[:7]).replace('<?php echo $lang; ?>',code)+lang_js+'</script>'
    about=(lang/(code+'.php')).read_text().replace('<?php echo $version;?>',rev[:7])
    for p in ['lang.php','color.php']:
        about=about.replace("<?php include('"+p+"') ?>",(lang/p).read_text())
    about=re.sub(r'value="\?lang=([^"]+)"',lambda m: 'value="'+('/' if m[1]=='en-us' else '/locales/'+m[1])+'"',about)
    about+='<p>Independent csTimer build. <a href="/source">Source and license</a>.</p>'
    page=template.replace("<?php include('lang/langDet.php');?>",head).replace("<?php include('baidutongji.php') ?>","").replace("<?php include('lang/'.$lang.'.php') ?>",about)
    assert '<?php' not in page,code
    (locales/(code+'.html')).write_text(page)
shutil.copy(locales/'en-us.html',dest/'index.html')
for file in ['cstimer512x512.png','cstimer.webmanifest']:
    shutil.copy(dist/file,dest/file)
shutil.copy('LICENSE',dest/'LICENSE.txt')
shutil.copy(__file__,dest/'build-fast.py')
for file in ('js', 'css'):
    if not args.previous_assets or not (args.previous_assets/file).is_dir():
        continue
    for previous in (args.previous_assets/file).iterdir():
        if previous.is_file() and re.search(r'-[0-9a-f]{10,16}\.(js|css|woff)$', previous.name):
            output = dest/file/previous.name
            if not output.exists():
                shutil.copyfile(previous, output)
with (dest/'cst-fast.patch').open('wb') as patch:
    subprocess.run(['git', 'diff', '--binary', upstream, '--', 'src', ':(exclude)src/css/style.css'], stdout=patch, check=True)
shutil.copyfile(src/'css/style.css', dest/'style-source.css')
(dest/'source.html').write_text(f'''<!doctype html><meta charset="utf-8"><title>csTimer source</title>
<h1>csTimer source and license</h1><p>Independent build of csTimer, released under GPL v3.</p>
<p><a href="https://github.com/cs0x7f/cstimer/archive/{upstream}.tar.gz">Exact upstream source, including compiler and Makefile</a> · <a href="/LICENSE.txt">GPLv3</a></p>
<p><a href="/cst-fast.patch">JavaScript source patch</a> · <a href="/style-source.css">Stylesheet source</a> · <a href="/build-fast.py">Build script</a> · <a href="/edge.js.txt">Worker source</a> · <a href="/sw.js">Offline service worker</a></p>
<p>Build: clone upstream and check out {upstream}, download the patch, stylesheet, and build script to the repository root, and run <code>git apply cst-fast.patch</code>, <code>cp style-source.css src/css/style.css</code>, <code>make dist/js/cstimer.js</code>, and <code>python3 build-fast.py site-build</code>. The patch contains the source changes, not minified bundles.</p>''')
version=hashlib.sha256((dest/'index.html').read_bytes()+Path(__file__).read_bytes()).hexdigest()[:16]
core=['/',versions['js/cstimer.js'],versions['js/jquery.min.js'],versions['css/style.css'],*fonts.values()]
(dest/'sw.js').write_text('''const cacheName = "cstimer-offline-'''+version+'''";
const core = '''+json.dumps(core)+''';
const optional = '''+json.dumps([versions['js/twisty.js']])+''';
self.addEventListener("install", event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(core)).then(() => self.skipWaiting())));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("cstimer-offline-") && k !== cacheName).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const shell = url => !url.search && (url.pathname === "/" || /^\\/locales\\/[a-z]{2}-[a-z]{2}$/.test(url.pathname));
const currentDocument = async response => {
  if (!response.ok || response.redirected ||
      !response.headers.get("content-type")?.includes("text/html")) return false;
  const html = await response.clone().text();
  return core.slice(1).filter(asset => !asset.startsWith("/fonts/")).every(asset => html.includes(asset));
};
self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && shell(url)) {
    const cache = caches.open(cacheName);
    const network = fetch(request).catch(() => undefined);
    const refresh = network.then(response => response?.clone());
    event.waitUntil((async () => {
      const response = await refresh;
      if (response && await currentDocument(response)) await (await cache).put(request, response);
    })().catch(() => {}));
    event.respondWith((async () => {
      const store = await cache;
      const hit = await store.match(request);
      if (hit && request.cache !== "reload") return hit;
      return await network || hit || await store.match("/") || Response.error();
    })());
  } else if ((core.includes(url.pathname) && url.pathname !== "/") || optional.includes(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok && !response.redirected) await cache.put(request, response.clone());
      return response;
    })());
  }
});
''')
(dest/'edge.js.txt').write_text('''const locales = '''+json.dumps(names)+''';
export default { async fetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== "/timer.php") return env.ASSETS.fetch(request);
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null,{status:405});
  const raw = url.searchParams.get("lang")?.toLowerCase();
  const lang = raw === "cn" ? "zh-cn" : raw;
  url.pathname = locales.includes(lang) && lang !== "en-us" ? "/locales/" + lang : "/";
  url.searchParams.delete("lang");
  return Response.redirect(url, 302);
}};
''')
(dest/'_headers').write_text(''.join(f'{v}\n  Cache-Control: public, max-age=31536000, immutable\n' for v in [*versions.values(),*fonts.values()])+'/sw.js\n  Cache-Control: no-cache\n')

// SPDX-License-Identifier: GPL-3.0-only
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const root = path.resolve(process.argv[2] || 'site-build');
const server = http.createServer((req, res) => {
 const pathname = new URL(req.url, 'http://localhost').pathname;
 const relative = pathname === '/' ? 'index.html' :
  /^\/locales\/[a-z]{2}-[a-z]{2}$/.test(pathname) ? pathname.slice(1) + '.html' : pathname.slice(1);
 const file = path.resolve(root, relative);
 if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
  res.writeHead(404).end(); return;
 }
 const contentType = {'.html':'text/html', '.js':'application/javascript', '.css':'text/css', '.woff':'font/woff', '.png':'image/png', '.webmanifest':'application/manifest+json'}[path.extname(file)] || 'text/plain';
 res.writeHead(200, {'Content-Type':contentType});
 fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cstimer-smoke-'));
const browser = spawn(process.env.CHROMIUM || 'chromium', [
 '--headless', '--no-proxy-server', ...(process.env.CHROMIUM_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
 '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
], {stdio:'ignore'});
let launchError;
browser.on('error', error => { launchError = error; });
let sock;
try{
 for(let j=0;j<90&&!sock;j++){try{const port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];const [tab]=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();sock=new WebSocket(tab.webSocketDebuggerUrl)}catch{await delay(60)}}
 if(!sock)throw launchError || new Error('chromium unavailable');
 await new Promise((ok,no)=>{sock.onopen=ok;sock.onerror=no});
 let id=0; const pending=new Map();
 sock.onmessage=({data})=>{const r=JSON.parse(data);if(r.method==='Network.loadingFailed')console.error(r.params.errorText);const p=pending.get(r.id);if(p){pending.delete(r.id);r.error?p[1](Error(r.error.message)):p[0](r.result);}};
 const c=(method,params={})=>new Promise((ok,no)=>{pending.set(++id,[ok,no]);sock.send(JSON.stringify({id,method,params}))});
 const js=async (expression)=>(await c('Runtime.evaluate',{returnByValue:true,awaitPromise:true,expression})).result?.value;
 await c('Page.enable');await c('Network.enable');
 await c('Emulation.setCPUThrottlingRate',{rate:Number(process.env.CPU||1)});
 await c('Page.addScriptToEvaluateOnNewDocument',{source:`
 window.readyMark=null;window.pressLog=[];
 for(const name of ['keydown','keyup']) window.addEventListener(name,e=>{if(e.code==='Space')pressLog.push([e.type,performance.now()]);},true);
 function detect(){const a=document.querySelector('#scrambleTxt'),b=document.querySelector('#lcd');if((a?.textContent?.trim().split(/\\s+/).length??0)>=8&&b?.textContent?.trim()&&window.readyMark===null)window.readyMark=performance.now()}
 new MutationObserver(detect).observe(document,{subtree:true,childList:true,characterData:true});
 `});
 async function go(){
  const url='http://localhost:'+server.address().port+'/';
  await c('Page.navigate',{url:'about:blank'}); await delay(55);
  const nr=await c('Page.navigate',{url});if(nr.errorText)throw Error(nr.errorText+' '+url);
  for(let i=0;i<240;i++){
   let x;try{x=await js(`location.href===${JSON.stringify(url)}&&window.readyMark!==null&&window.readyMark!==undefined ? {ready:window.readyMark,first:performance.getEntriesByType('navigation')[0].responseStart,control:!!navigator.serviceWorker.controller,lang:typeof CSTIMER_LANG==="undefined"?null:CSTIMER_LANG,scramble:document.querySelector('#scrambleTxt').textContent.trim()} : null`)}catch{}
   if(x)return x;await delay(35);
  }console.error(await js('({url:location.href,title:document.title,state:document.readyState,lcd:document.querySelector("#lcd")?.textContent,scramble:document.querySelector("#scrambleTxt")?.textContent,mark:window.readyMark,resources:[...performance.getEntriesByType("resource")].map(x=>[x.name,x.responseStatus])})'));throw Error(url+' not usable');
 }
 async function waitSW(){
  for(let i=0;i<100;i++){if(await js('!!navigator.serviceWorker.controller'))return;await delay(50)}
  throw Error('SW did not take control');
 }
 const platform=process.env.PLATFORM||'phone';
 const phone=platform==='phone'||platform==='landscape';
 const w=platform==='phone'?Number(process.env.WIDTH||390):platform==='landscape'?844:1280;
 const h=platform==='phone'?Number(process.env.HEIGHT||844):platform==='landscape'?390:820;
 await c('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:phone});
 await c('Emulation.setTouchEmulationEnabled',{enabled:phone,maxTouchPoints:1});
 await c('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:process.env.THEME||'dark'}]});
 await go();await waitSW();await delay(400);
 const snap=async (label)=>{if(!process.env.SCREENSHOTS)return;const a=await c('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(process.env.SCREENSHOTS,label+'.png'),Buffer.from(a.data,'base64'));};
 const opened=await js(`(()=>{
  document.querySelector('#leftbar .c1').click();
  const d=document.querySelector('.dialogoption');
  return {title:d.querySelector('.title').textContent.trim(),tabs:[...d.querySelectorAll('button.tab')].map(e=>[e.textContent.trim(),e.getBoundingClientRect().height]),count:d.querySelectorAll('input,select').length,open:!!d.getClientRects().length,nav:getComputedStyle(d.querySelector('.cst-options-nav')).display};
 })()`);
 if(!opened.open||opened.tabs.length!==8||opened.tabs.some(x=>x[1]<(w<=620?44:40))||opened.count!==276)throw Error('Settings controls missing '+JSON.stringify(opened));
 const selection=await js(`new Promise(resolve=>{
  const d=document.querySelector('.dialogoption'), tabs=[...d.querySelectorAll('button.tab')], tab=tabs.find(x=>x.textContent.endsWith('timer'));
  if(!tab){resolve(null);return;}tab.click();
  setTimeout(()=>{
   const cont=d.querySelector('.noScrollBar'), row=d.querySelector('input[name=useMouse]').closest('tr');
   const b=cont.getBoundingClientRect(), r=row.getBoundingClientRect();
   const section=tab.classList.contains('enable')&&cont.scrollTop>0&&(r.top<b.bottom);
   const ck=d.querySelector('input[name=useMilli]'),old=ck.checked;ck.click();
   resolve({section,before:old,after:ck.checked,tab:tab.textContent.trim()});
  },180);
 })`);
 if(!selection?.section||selection.before===selection.after)throw Error('Settings selection failed '+JSON.stringify({opened,selection}));
 await snap('settings-'+platform+'-'+w);
 await js("document.querySelector('.dialogoption .buttonOK').click()");
 const controls=await js(`(()=>{document.querySelector('#leftbar .c1').click();const d=document.querySelector('.dialogoption');const actual=d.querySelector('input[name=useMilli]').checked;document.querySelector('#gray').click();return {actual,closed:!d.getClientRects().length};})()`);
 if(!controls.closed||controls.actual!==selection.after)throw Error('Setting not preserved');
 console.log(JSON.stringify({phase:'settings',platform,opened,selection,controls}));
 const xy=await js(`(()=>{
  window.touchMarks=[];
  for(const name of ['touchstart','touchend']) document.addEventListener(name,()=>touchMarks.push([name,performance.now()]),true);
  const a=document.querySelector('#lcd').getBoundingClientRect();return [a.left+a.width/2,a.top+a.height/2];
 })()`);
 const input=async down=>{
   if(phone)await c('Input.dispatchTouchEvent',{type:down?'touchStart':'touchEnd',touchPoints:down?[{x:xy[0],y:xy[1]}]:[]});
   else await c('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',code:'Space',key:' ',windowsVirtualKeyCode:32,nativeVirtualKeyCode:32});
 };
 await delay(550);await input(true);await delay(425);await input(false);
 await delay(650);
 const vis=await js(`['#leftbar','#scrambleDiv','#stats'].map(s=>{const e=document.querySelector(s);return [s,!!e.getClientRects().length,Number(getComputedStyle(e).opacity)];})`);
 if(phone&&vis.some(([,v,o])=>!v||o<.9))throw Error('mobile auto-hid controls '+JSON.stringify(vis));
 if(!phone&&(!vis.some(([,v,o])=>!v||o<.1)))throw Error('desktop auto-hide regressed '+JSON.stringify(vis));
 await delay(420);await input(true);await input(false);await delay(650);
 const data=await js(`new Promise((resolve,reject)=>{const r=indexedDB.open('cstimer',1);r.onsuccess=()=>{const q=r.result.transaction('sessions','readonly').objectStore('sessions').getAll();q.onsuccess=()=>resolve(q.result.flat());q.onerror=()=>reject(q.error)};r.onerror=()=>reject(r.error)})`);
 const events=await js(phone?'window.touchMarks':'window.pressLog');
 const measured=events[2]?.[1]-events[1]?.[1],saved=data.at(-1)?.[0][1];
 if(data.length!==1||!Number.isFinite(saved)||!Number.isFinite(measured)||Math.abs(saved-measured)>12)throw Error('timer inaccurate '+JSON.stringify({platform,events,measured,saved}));
 console.log(JSON.stringify({platform,phase:'timing',vis,measured,saved,error:saved-measured}));
 await snap('timer-'+platform+'-'+w);
}finally{sock?.close();
 if (browser.pid && browser.exitCode === null) {
  const exited = new Promise(resolve => browser.once('exit', resolve));
  browser.kill(); await exited;
 }
 server.closeAllConnections(); server.close();
 fs.rmSync(profile,{recursive:true,force:true});}

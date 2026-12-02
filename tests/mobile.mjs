// Phone check: drives headless Chrome as a touch phone over the DevTools protocol (no extra packages, Node 22+).
// usage: node tests/mobile.mjs <url> <outdir> <width> <height> <label>
// e.g.   node tests/mobile.mjs file:///C:/path/index.html out 390 844 portrait
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const [,, url, outDir, W0, H0, label] = process.argv;
const W = +W0, H = +H0;
fs.mkdirSync(outDir, { recursive: true });
const port = 9400 + Math.floor(Math.random() * 400);
const chromePath = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const chrome = spawn(chromePath, [
  '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${port}`, `--user-data-dir=${outDir}/prof-${label}`, '--no-first-run', 'about:blank']);
const wait = ms => new Promise(r => setTimeout(r, ms));
let targets = [];
for (let i = 0; i < 60; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (targets.length) break; } catch {} await wait(250); }
const page = targets.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result.exceptionDetails ? 'EXC ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text) : r.result.result.value; };
const shot = async name => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${outDir}/${label}-${name}.png`, Buffer.from(s.result.data, 'base64')); };
const touch = (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts });
const tap = async (x, y) => { await touch('touchStart', [{ x, y, id: 1 }]); await wait(60); await touch('touchEnd', []); await wait(300); };
const rect = sel => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,b:r.bottom,t:r.top,l:r.left,r:r.right};})()`);
const out = [];
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true, screenOrientation: W > H ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
await send('Runtime.enable'); await send('Page.enable');
await send('Page.navigate', { url });
for (let i = 0; i < 120; i++) { await wait(250); if (await ev(`!!(window.__mall && document.getElementById('loading').hidden)`)) break; }
await wait(1500);
try {
  out.push(`[${label} ${W}x${H}] coarse pointer: ${await ev('matchMedia("(pointer: coarse)").matches')}, touch hints shown: ${await ev('!document.getElementById("stickHint").hidden')}`);
  out.push('UI off-screen at start: ' + await ev(`[...document.querySelectorAll('#sbar,#top,#map,#coach .bubble,#help,#gameDot,#stickHint,#lookHint')].map(e=>{const r=e.getBoundingClientRect();return r.width>0&&getComputedStyle(e).display!=='none'&&(r.right>innerWidth+1||r.bottom>innerHeight+1||r.left<-1||r.top<-1)?(e.id||e.className):null}).filter(Boolean).join(',')||'none'`));
  await shot('1-start');
  const ex = await rect('#cExplore'); await tap(ex.x, ex.y);
  out.push('tap "Just look around": coach closed=' + await ev('document.getElementById("coach").hidden'));
  await shot('2-explore');
  const p0 = await ev('({x:__mall.player.x,z:__mall.player.z})');
  const sx = 80, sy = H - 170;
  await touch('touchStart', [{ x: sx, y: sy, id: 1 }]);
  for (let i = 1; i <= 10; i++) { await touch('touchMove', [{ x: sx, y: sy - i * 5, id: 1 }]); await wait(20); }
  await wait(1500);
  await shot('3-joystick');
  await touch('touchEnd', []);
  const p1 = await ev('({x:__mall.player.x,z:__mall.player.z})');
  out.push(`joystick walk: moved ${Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(2)} m`);
  const y0 = await ev('__mall.player.yaw');
  await touch('touchStart', [{ x: W - 90, y: H / 2, id: 2 }]);
  for (let i = 1; i <= 10; i++) { await touch('touchMove', [{ x: W - 90 - i * 12, y: H / 2, id: 2 }]); await wait(16); }
  await touch('touchEnd', []);
  const y1 = await ev('__mall.player.yaw');
  out.push(`look drag: turned ${(y1 - y0).toFixed(2)} rad, look hint hidden=${await ev('document.getElementById("lookHint").hidden')}`);
  const q0 = await ev('({x:__mall.player.x,z:__mall.player.z,yaw:__mall.player.yaw})');
  await touch('touchStart', [{ x: sx, y: sy, id: 1 }]);
  await touch('touchMove', [{ x: sx, y: sy - 50, id: 1 }]);
  await touch('touchStart', [{ x: sx, y: sy - 50, id: 1 }, { x: W - 90, y: H / 2, id: 2 }]);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [{ x: sx, y: sy - 50, id: 1 }, { x: W - 90 - i * 8, y: H / 2, id: 2 }]); await wait(30); }
  await wait(600); await touch('touchEnd', []);
  const q1 = await ev('({x:__mall.player.x,z:__mall.player.z,yaw:__mall.player.yaw})');
  out.push(`two thumbs at once: moved ${Math.hypot(q1.x - q0.x, q1.z - q0.z).toFixed(2)} m and turned ${(q1.yaw - q0.yaw).toFixed(2)} rad`);
  await ev(`(()=>{const it=__mall.STORES.flatMap(s=>s.items).find(i=>i.n==='Soccer ball'); __mall.goTo(it); document.getElementById('card').hidden=true; __mall.step(0); __mall.render(); })()`);
  await wait(300);
  const sp = await ev(`(()=>{const it=__mall.STORES.flatMap(s=>s.items).find(i=>i.n==='Soccer ball'); const v=it.mesh.position.clone().project(__mall.camera); return {x:(v.x+1)/2*innerWidth, y:(1-v.y)/2*innerHeight};})()`);
  await tap(sp.x, sp.y);
  out.push(`tap product: card shown=${await ev('!document.getElementById("card").hidden')} (${await ev('document.getElementById("cardName").textContent')})`);
  const card = await rect('#card'); out.push(`card fits on screen: ${card.b <= H + 1 && card.t >= -1}`);
  await shot('4-card');
  const cl = await rect('#close'); await tap(cl.x, cl.y);
  const sb = await rect('#searchInput'); await tap(sb.x, sb.y);
  await send('Input.insertText', { text: 'pizza' }); await wait(600);
  out.push('search: dropdown shown=' + await ev('!document.getElementById("search").hidden') + ', results=' + await ev('document.querySelectorAll("#results li").length'));
  await shot('5-search');
  const first = await rect('#results li button'); await tap(first.x, first.y); await wait(1200);
  out.push('tap a result: walking=' + await ev('!!__mall.getAuto()') + ', walk bar shown=' + await ev('!document.getElementById("walking").hidden'));
  await shot('6-walking');
  const stop = await rect('#stopWalk'); await tap(stop.x, stop.y);
  out.push('tap Stop: walking=' + await ev('!!__mall.getAuto()'));
  const gd = await rect('#gameDot'); await tap(gd.x, gd.y); await wait(400);
  out.push('tap game dot: chase phase=' + await ev('__mall.chase.phase'));
  const hud = await rect('#chaseHud'), mp = await rect('#map');
  out.push(`chase HUD overlaps minimap: ${!(hud.r < mp.l || hud.l > mp.r || hud.b < mp.t || hud.t > mp.b)}`);
  await shot('7-chase');
  const gu = await rect('#giveUp'); await tap(gu.x, gu.y);
  const db = await rect('#dirBtn'); await tap(db.x, db.y);
  const dr = await rect('#dir'); out.push(`directory panel on screen: ${dr.b <= H + 1 && dr.r <= W + 1}`);
  await shot('8-directory');
  out.push('page scrolled (want 0,0): ' + await ev('scrollX+","+scrollY'));
  out.push('JS errors: ' + (errors.length ? errors.join(' | ') : 'none'));
} catch (e) { out.push('TEST ERROR ' + e.stack); }
console.log(out.join('\n'));
ws.close(); chrome.kill();
process.exit(0);

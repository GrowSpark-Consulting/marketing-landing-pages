/* Local preview: node tests/healthcare/preview.js  then open http://localhost:4173/healthcare
   Uses the real page and the real backend code, with pretend Google and Razorpay accounts. Nothing real is saved or charged. */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), { create } = require('./fake-google.js');
const SITE = path.join(__dirname, '../../site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const FAKE_CHECKOUT = `window.Razorpay=function(o){var ev={};this.on=function(n,f){ev[n]=f};this.open=function(){window.lastCheckout=o;
var d=document.createElement('div');d.id='fakepay';d.style.cssText='position:fixed;inset:0;z-index:9999;background:#0009;display:grid;place-content:center;gap:12px';
d.innerHTML='<b style="color:#fff">Pretend payment (preview only)</b><button id="fp-ok">Pay</button><button id="fp-fail">Fail</button><button id="fp-lost">Pay, then lose connection</button><button id="fp-close">Close</button>';document.body.appendChild(d);
var call=function(p){return fetch('/fake-pay?order='+o.order_id+'&status='+p).then(function(r){return r.json()})};
d.onclick=function(e){var i=e.target.id;if(i==='fp-ok')call('captured').then(function(p){d.remove();o.handler({razorpay_payment_id:p.paymentId,razorpay_order_id:o.order_id,razorpay_signature:p.signature})});
if(i==='fp-fail')call('failed').then(function(){ev['payment.failed']&&ev['payment.failed']({})});if(i==='fp-lost')call('captured').then(function(){d.remove()});if(i==='fp-close'){d.remove();o.modal.ondismiss()}}}};`;

function serve(port, opts = {}) {
  const world = create(opts);
  world.delay = opts.delay || 0;
  world.missing = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/exec') {
      let b = '';
      req.on('data', d => { b += d; }).on('end', () => setTimeout(() => {
        if (world.offline) { res.destroy(); return; }
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(world.post(b)));
      }, world.delay));
      return;
    }
    if (u.pathname === '/fake-pay') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(world.pay(u.searchParams.get('order'), { status: u.searchParams.get('status') }))); return; }
    if (u.pathname === '/fake-checkout.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(FAKE_CHECKOUT); return; }
    // Same address rules as vercel.json: no .html and no slash at the end.
    if (u.pathname === '/') { res.writeHead(302, { Location: '/healthcare' }); res.end(); return; }
    const base = path.join(SITE, decodeURIComponent(u.pathname));
    const file = [base, base + '.html', path.join(base, 'index.html')].find(f => f.startsWith(SITE) && fs.existsSync(f) && fs.statSync(f).isFile());
    if (!file) { world.missing.push(u.pathname); res.statusCode = 404; res.end(); return; }
    let body = fs.readFileSync(file);
    if (u.pathname === '/healthcare/settings.js') body = String(body).replace(/"backendUrl": "[^"]*"/, '"backendUrl": "/exec"');
    if (u.pathname === '/healthcare/js/app.js') body = String(body).replace('https://checkout.razorpay.com/v1/checkout.js', '/fake-checkout.js');
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.end(body);
  });
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok({ world, server, url: `http://localhost:${server.address().port}/healthcare` })));
}
module.exports = { serve };
if (require.main === module) serve(Number(process.env.PORT) || 4173, { delay: 500, quiet: false }).then(s => console.log('Preview ready: ' + s.url));

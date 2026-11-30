import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';
import {renderPublicLandingHtml} from '../components/public-landing/renderPublicLandingHtml';
import {template7RuntimeAssetResponse} from '../components/public-landing/template7RuntimeResponse';
import {buildLandingConfig} from '../lib/landing/buildLandingConfig';
import {DEFAULT_CONFIG} from '../lib/landing/mocks';
import {switchLandingTemplate} from '../lib/landing/templateVariants';

const port = 28747;
const origin = 'http://localhost:' + port;
const id = (n: number) => 'a0000000-0000-4000-8000-' + String(n).padStart(12, '0');
const advisor = {atrioClientId: id(2), atrioId: id(3), atrioSlug: 'advisor', preparationReady: true};
const filename = 'ATRIO-PRUEBA-LOCAL-7D14.png';
const csp = "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-src 'none'; form-action 'self'";
const knownEvents = new Set(['keyboard Enter', 'pixel Lead', 'pixel Contact', 'pixel CompleteRegistration']);
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: origin, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-fixture',
  INTERNAL_CHAT_ORIGIN: origin, GANAMOS_NET_GATEWAY_ORIGIN: origin, TEMPLATE7_LANDING_ORIGINS: origin,
});

// Observe the real runtime's events. Simulate only the advertising and casino services.
const observers = `<script>
window.fbq=(...args)=>{
  if(args[0]==='trackSingle' && ['Lead','CompleteRegistration','Contact'].includes(args[2])){
    fetch('/probe',{method:'POST',body:'pixel '+args[2]});
  }
};
window.fbq.callMethod=window.fbq;
document.addEventListener('keydown',event=>{
  if(event.key==='Enter')fetch('/probe',{method:'POST',body:'keyboard Enter'});
},true);
const originalFetch=window.fetch.bind(window);
window.fetch=async(url,opts)=>{
  const response=await originalFetch(url,opts);
  if(['/api/template7/start','/api/template7/prepare'].includes(new URL(url,location.href).pathname)){
    setTimeout(()=>location.replace('/picker'),1200);
  }
  return response;
};
</script>`;

const picker = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Prueba local de galería</title><h2>Prueba local de galería</h2>
<p><a href="/gallery-fixture.png" download="${filename}">Descargar imagen verde de prueba</a></p>
<p>Elegí la imagen verde que dice ATRIO PRUEBA LOCAL. La verificación se hace en el teléfono.</p>
<input aria-label="Foto de prueba" type="file" accept="image/*"><output aria-live="polite"></output>
<script>
document.querySelector('input').onchange=async function(){
  const file=this.files[0], output=document.querySelector('output');
  if(!file || !file.size || file.size>500000){ output.textContent='Elegí la imagen de prueba.';return; }
  const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  const hex=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  const response=await fetch('/photo-check',{method:'POST',body:JSON.stringify({digest:hex,type:file.type})});
  output.textContent=response.ok?'Foto de prueba recibida correctamente':'Ese archivo no coincide con la imagen de prueba.';
};
</script>`;

function record(message: string) {
  console.log(new Date().toISOString(), message);
}

async function main() {
  const image = await readFile(path.join(process.cwd(),'scripts','fixtures','receipt-android-test.png'));
  const expectedDigest = createHash('sha256').update(image).digest('hex');
  const theme = {
    ...switchLandingTemplate(DEFAULT_CONFIG, 'template9'),
    targetProvider: 'ganamos_net' as const, ctaMetaEvent: 'Lead' as const, template7WhatsappEnabled: true,
  };
  const payload = buildLandingConfig({
    id:id(1), name:'fixture', comment:'', pixelId:'123456789', postUrl:origin+'/mock', landingTag:'LOCAL_TEST', config:theme,
  });
  const config = {...payload, layout: {...payload.layout, ctaPosition:"bottom"}};
  const html = renderPublicLandingHtml({slug:'fixture',config}).replace('<head>','<head>'+observers);
  const server = createServer(async (req,res)=>{
    const url = new URL(req.url || '/',origin);
    function reply(status:number, data:string|Buffer, type='application/json') {
      res.writeHead(status,{'Content-Type':type,'Content-Security-Policy':csp,'Cache-Control':'no-store'}).end(data);
    }
    try {
      if(url.pathname==='/l/fixture'){
        const ua=req.headers['user-agent'] || '';
        record('opened T9; Android='+/Android/i.test(ua)+' Chrome='+(/Chrome\/(\d+)/.exec(ua)?.[1] || 'other'));
        return reply(200,html,'text/html;charset=utf-8');
      }
      if(url.pathname==='/gallery-fixture.png')return reply(200,image,'image/png');
      if(url.pathname==='/picker')return reply(200,picker,'text/html;charset=utf-8');
      if(url.pathname.startsWith('/public-assets/template-entry/')){
        const asset=template7RuntimeAssetResponse(url.pathname.split('/').at(-1)!);
        return reply(asset.status,await asset.text(),'text/javascript');
      }
      if(/^\/public-assets\/template9\/[a-z0-9_]+\.webp$/.test(url.pathname)){
        return reply(200,await readFile(path.join(process.cwd(),'public','.'+url.pathname)),'image/webp');
      }
      let body='';
      for await(const part of req){
        if(body.length+part.length>65536)return reply(413,'{}');
        body+=part;
      }
      if(url.pathname==='/photo-check'){
        const file = JSON.parse(body);
        const match=file.digest===expectedDigest && file.type==='image/png';
        record('synthetic image selected; matching PNG='+match);
        return reply(match?200:422,'{}');
      }
      if(url.pathname==='/probe'){
        if(knownEvents.has(body))record(body);
        return reply(204,'');
      }
      if(url.pathname==='/api/track'){
        const event = JSON.parse(body)?.payload?.event_name;
        if(['Contact','Lead','CompleteRegistration'].includes(event))record('local /api/track '+event);
        return reply(200,'{"ok":true}');
      }
      if(url.pathname==='/api/template7/destination')return reply(200,JSON.stringify(advisor));
      if(['/api/template7/prepare','/api/template7/start'].includes(url.pathname)){
        const request=JSON.parse(body);
        record('local preparation; valid T9 form='+(Boolean(request.name) && request.entry_funnel?.template===9));
        return reply(200,JSON.stringify({handoff_url:origin+'/picker'}));
      }
      return reply(200,'{"ok":true}');
    } catch {
      return reply(500,'{}');
    }
  });
  server.listen(port,'127.0.0.1',()=>console.log('Android USB: '+origin+'/l/fixture'));
}
void main().catch(error=>{console.error(error);process.exitCode=1;});

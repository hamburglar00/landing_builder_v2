import { getTemplate9Brand, TEMPLATE10_CTA_TEXT, TEMPLATE10_DEFAULT_TITLE, TEMPLATE9_DEFAULTS, template9Style } from "../../lib/landing/template9";
import type { PublicLandingConfig } from "./types";
import { template9LegalLinks } from "./template9Legal";
import { template11CredentialsCopy } from "../../../supabase/functions/_shared/whatsapp-landing-pilot";

const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Shared by public Builder, classic and the editor preview. No tracking or account logic. */
export function renderTemplate9View(config: PublicLandingConfig, preview: boolean | "gallery" = false, basePath = "/l/" + encodeURIComponent(config.name || "preview"), assetBase = ""): string {
  const brand = getTemplate9Brand(config.tracking?.target_provider || "rey_de_ases", config.tracking?.skin_code, assetBase);
  const isWhatsapp = config.layout?.template === 10;
  const isTemplate11 = config.layout?.template === 11;
  const title = (config.content?.title || []).map(s => s.trim()).filter(Boolean).join("\n") || TEMPLATE9_DEFAULTS.titleLine1;
  const whatsappTitle = config.content?.title?.slice(0, 2).map(line => line.trim());
  const [first, accent] = whatsappTitle?.some(Boolean) ? whatsappTitle : TEMPLATE10_DEFAULT_TITLE;
  const titleHtml = isWhatsapp
    ? [first && escape(first), accent && `<b>${escape(accent)}</b>`].filter(Boolean).join(" ")
    : title === TEMPLATE9_DEFAULTS.titleLine1 ? "Creá tu <b>cuenta gratis</b>" : escape(title).replaceAll("\n", "<br>");
  const subtitleLines = config.content?.subtitle || [];
  const subtitle = (isWhatsapp ? subtitleLines[0]?.trim() : subtitleLines.map(s => s.trim()).filter(Boolean).join("\n")) || TEMPLATE9_DEFAULTS.subtitleLine1;
  const email = isWhatsapp && config.emailCapture?.enabled
    ? '<label class="template9__phone-label" for="template10-email">Email (opcional)</label><input id="template10-email" data-inline-email-input type="email" name="email" autocomplete="email" inputmode="email" maxlength="254" placeholder="Ej.: nombre@correo.com" aria-describedby="inline-email-error"><small id="inline-email-error" class="template9__email-error" data-inline-email-error role="status"></small>'
    : "";
  const cta = config.content?.ctaText?.trim() || (isWhatsapp ? TEMPLATE10_CTA_TEXT : TEMPLATE9_DEFAULTS.ctaText);
  const country = (config.workspaceCurrency || config.tracking?.currency) === "PYG" ? "Paraguay" : "Argentina";
  const continuity = !isWhatsapp && preview !== "gallery";
  const phone = config.template7Capture?.whatsapp ? '<label class="template9__phone-label" for="template9-whatsapp">WhatsApp (opcional)</label><input id="template9-whatsapp" data-template7-whatsapp type="tel" name="phone" autocomplete="tel-national" inputmode="tel" enterkeyhint="go" maxlength="32" placeholder="Ej.: 11 0000-0000">' : "";
  const phoneWarning = phone ? '<p data-template7-phone-warning role="status" hidden></p>' : "";
  const credentials = isTemplate11 ? template11CredentialsCopy(config.content) : null;
  const account = credentials ? `<section data-template11-credentials hidden aria-labelledby="template11-ready">
    <h2 id="template11-ready" tabindex="-1">${escape(credentials.template11CredentialsTitle)}</h2>
    <div class="template11__credential"><label for="template11-user">Usuario</label><input id="template11-user" readonly autocapitalize="off"><button type="button" data-template11-copy="template11-user" aria-label="Copiar usuario">Copiar</button></div>
    <div class="template11__credential"><label for="template11-password">Clave</label><input id="template11-password" readonly autocomplete="off"><button type="button" data-template11-copy="template11-password" aria-label="Copiar clave">Copiar</button></div>
    <a class="template9__cta" data-template11-whatsapp rel="noreferrer noopener" referrerpolicy="no-referrer" target="_blank">${escape(credentials.template11WhatsappCta)}</a>
    <p class="template9__subtitle template11__help">${escape(credentials.template11CredentialsHelp)}</p>
  </section>` : "";
  const action = isWhatsapp
    ? `${email}<button type="button" class="template9__cta" data-public-landing-cta data-public-landing-rest-label="${escape(cta)}" data-public-landing-loading-label="Abriendo WhatsApp…" data-public-landing-disabled-label="Sin número disponible"${preview ? " disabled" : ""}><span data-public-landing-cta-label>${escape(cta)}</span></button>`
    : `<form data-template7-form autocomplete="off"><label class="template9__sr-only" for="template9-name">Tu nombre</label><input id="template9-name" data-template7-name type="text" name="nombre" autocomplete="off" autocapitalize="words" enterkeyhint="go" maxlength="80" required placeholder="Ej: Martín">${continuity ? `<div class="template9__phone-slot">${phone}</div>` : phone}${phoneWarning}${continuity ? '<div class="template9__action-slot">' : ""}<button type="${preview ? "button" : "submit"}" class="template9__cta" data-public-landing-cta data-public-landing-rest-label="${escape(cta)}" data-public-landing-loading-label="Abriendo..." data-public-landing-disabled-label="No disponible" disabled><span data-public-landing-cta-label>${escape(cta)}</span></button>${continuity ? "</div>" : ""}<p class="template9__error" data-template7-error role="alert" hidden></p></form>`;
  return `<main class="public-landing template9${continuity ? " template9--continuity" : ""}${preview ? " template9--preview" : ""}${preview === "gallery" ? " template9--gallery" : ""}" style="${template9Style(brand)}"><div class="template9__background" aria-hidden="true"></div><div class="template9__overlay" aria-hidden="true"></div><div class="template9__wrap"><section class="template9__card"><img src="${brand.logo}" alt="${escape(brand.name)}" class="template9__logo" width="220" height="110" decoding="async" fetchpriority="high"><h1>${titleHtml}</h1><p class="template9__subtitle">${escape(subtitle).replaceAll("\n", "<br>")}</p>${action}${account}<p class="template9__trust">🔒 registro seguro · sin tarjeta · gratis</p></section><footer class="template9__footer"><nav aria-label="Información del sitio">${template9LegalLinks(basePath, Boolean(preview))}</nav><p>Servicio disponible únicamente para mayores de 18 años en ${country}.</p><p>Ningún resultado está garantizado. Los bonos y promociones están sujetos a <a href="${escape(basePath)}/terminos" target="_blank" rel="noopener">términos y condiciones</a>.</p><p>Este sitio no forma parte de Facebook, Instagram ni Meta Platforms, Inc. y no está respaldado por ellos. Facebook e Instagram son marcas de Meta Platforms, Inc.</p></footer></div><aside class="template9__cookies" data-template9-cookie-notice aria-label="Información sobre cookies"><span>Usamos cookies propias y de Meta para el funcionamiento del sitio y para medir nuestra publicidad. <a href="${escape(basePath)}/cookies" target="_blank" rel="noopener">Más información.</a></span><button type="button" data-template9-cookie-dismiss>Entendido</button></aside></main>`;
}

export const TEMPLATE9_UI_SCRIPT = `<script>(function(){
  var root=document.querySelector('.template9');
  if(!root)return;
  if(document.documentElement.hasAttribute('data-t9-simple')){
    var optionalPhone=root.querySelector('[data-template7-whatsapp]');
    if(optionalPhone){optionalPhone.value='';optionalPhone.disabled=true}
  }
  var notice=root.querySelector('[data-template9-cookie-notice]');
  try{if(localStorage.getItem('template9:cookie-notice:v1')==='ack')notice.hidden=true}catch(e){}
  root.addEventListener('click',function(event){
    var target=event.target.closest('button');
    if(target&&target.hasAttribute('data-template9-cookie-dismiss')){
      notice.hidden=true;
      try{localStorage.setItem('template9:cookie-notice:v1','ack')}catch(e){}
    }
  });
  var form=root.querySelector('[data-template7-form]'),button=form&&form.querySelector('[data-public-landing-cta]');
  var wrap=root.querySelector('.template9__wrap'),viewport=window.visualViewport;
  if(!button||button.type!=='submit')return;
  window.__T9_PREPARE_LAYOUT__=function(){
    var card=form.closest('.template9__card'),slot=button.closest('.template9__action-slot');
    if(!card||!slot)return '1';
    var action=button.hidden?slot.querySelector('[data-template7-creating]'):button;
    if(!action)return '1';
    return ['1',window.innerWidth,window.innerHeight,card.offsetTop,card.querySelector('h1'),card.querySelector('.template9__subtitle'),action].map(function(value){
      return typeof value==='object'?Math.round(value.getBoundingClientRect().height*10):value;
    }).join('-');
  };
  if(window.__T7_RUNTIME_READY__===false)button.disabled=false;
  if(!viewport)return;
  var frame;
  function fitForm(){
    var field=document.activeElement;
    if(!form.contains(field)||!field.matches('input')||viewport.scale!==1||viewport.width>900){
      root.style.removeProperty('--t9-visible-height');
      root.style.removeProperty('--t9-visible-top');
      return;
    }
    root.style.setProperty('--t9-visible-height',viewport.height+'px');
    root.style.setProperty('--t9-visible-top',viewport.offsetTop+'px');
    var bounds=wrap.getBoundingClientRect();
    var hiddenButton=button.getBoundingClientRect().bottom-bounds.bottom+8;
    var spaceAboveField=field.getBoundingClientRect().top-bounds.top-8;
    if(hiddenButton>0&&spaceAboveField>0)wrap.scrollTop+=Math.min(hiddenButton,spaceAboveField);
  }
  function scheduleFit(){cancelAnimationFrame(frame);frame=requestAnimationFrame(fitForm)}
  form.addEventListener('focusin',scheduleFit);
  form.addEventListener('focusout',scheduleFit);
  viewport.addEventListener('resize',scheduleFit);
  viewport.addEventListener('scroll',scheduleFit);
})();</script>`;

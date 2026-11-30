import { validExperimentCohort } from "./entryFunnel";
/** Stored per landing, using a distinct bit for each independent experiment. */
export const ENTRY_EXPERIMENT_OWNER = "goldencajeros@gmail.com";
export const EXPERIMENTS = [
  [1, "Formulario simple"],
  [2, "Mostrar el CBU junto a las credenciales"],
  [4, "Abrir Safari con un toque en iPhone"],
] as const;

export function assignedExperiment(config: unknown, cohort: unknown) {
  if (!config || typeof config !== "object" || !validExperimentCohort(cohort)) return;
  const row = config as { layout?: { template?: number }; entryExperimentMask?: number };
  const [, enabledMask, selectedMask] = cohort.split("-");
  const enabled = Number(enabledMask), selected = Number(selectedMask);
  if (row.layout?.template !== 9 || row.entryExperimentMask !== enabled) return;
  return { cohort, early_bank: !!(selected & 2), safari_tap: !!(selected & 4) };
}

/** First paint uses a browser-local bucket. HTML stays cacheable and contains no player data. */
export function experimentHead(config: { id?: string; layout?: { template?: number }; entryExperimentMask?: number }) {
  const mask = config.entryExperimentMask;
  if (config.layout?.template !== 9 || !config.id || !/^[a-f0-9-]{36}$/i.test(config.id) || !Number.isInteger(mask) || !mask || mask < 1 || mask > 7) return "";
  return `<script>(function(){
    var key="t9:ab:v1:${config.id}", bucket, stores=["localStorage","sessionStorage"];
    for(var i=0;i<stores.length;i++){try{var saved=window[stores[i]].getItem(key);if(/^[0-7]$/.test(saved)){bucket=Number(saved);break}}catch(e){}}
    if(bucket===undefined){
      try{bucket=crypto.getRandomValues(new Uint8Array(1))[0]&7}catch(e){bucket=Math.floor(Math.random()*8)}
      for(var j=0;j<stores.length;j++){try{window[stores[j]].setItem(key,String(bucket))}catch(e){}}
    }
    var selected=bucket&${mask};window.__T9_ENTRY_COHORT__="v1-${mask}-"+selected;
    if(selected&1)document.documentElement.setAttribute("data-t9-simple","");
  })()</script><style>
    [data-t9-simple] .template9__phone-label,[data-t9-simple] #template9-whatsapp,[data-t9-simple] [data-template7-phone-warning]{display:none}
    @media(max-height:750px){[data-t9-simple] .template9__wrap{justify-content:flex-start;padding-top:8px}[data-t9-simple] .template9__logo{max-height:52px;object-fit:contain}[data-t9-simple] .template9__card{padding-block:12px}}
  </style>`;
}

/** Document d'avoir : validation de la réponse du serveur, mise en page HTML (convertie en PDF
 * par le téléphone) et partage. Le document reste un PROJET tant que le serveur ne certifie pas
 * la validation du comptable ; la numérotation, les mentions, la TVA et le timbre restent à valider. */
export type CreditNoteDocument={version:1;validated:boolean;number:string;operationId:string;issuedDay:string;
 seller:{name:string;taxId:string;address:string;phone:string};client:{name:string;taxId:string;address:string};
 origin:{kind:'sale'|'preinvoice';invoiceId:string;day:string;version:number};reason:string;
 lines:{name:string;code:string;quantity:number;unitPrice:number;discountRate:number;vatRate:number;net:number}[]|null;
 vatByRate:{rate:number;base:number;vat:number}[]|null;totals:{ht:number|null;vat:number|null;total:number};
 treatment:{refund:number;credit:number;choice:'refund'|'credit'|null}};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,DAY=/^\d{4}-\d{2}-\d{2}$/;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const str=(x:unknown,max:number):x is string=>typeof x==='string'&&x.length<=max;
const amount=(x:unknown):x is number=>Number.isSafeInteger(x)&&Number(x)>=0;
const rate=(x:unknown):x is number=>amount(x)&&Number(x)<=10000;
const bad=():never=>{throw Error('Document d’avoir invalide : réponse du serveur refusée.');};
const day=(x:unknown):string=>{if(typeof x!=='string'||!DAY.test(x))return bad();const d=new Date(`${x}T00:00:00.000Z`);if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==x)return bad();return x;};
export function parseCreditNoteDocument(raw:unknown):CreditNoteDocument{
 if(!obj(raw)||raw.version!==1||typeof raw.validated!=='boolean'||typeof raw.number!=='string'||!/^AV-\d{6,}$/.test(raw.number)||typeof raw.operationId!=='string'||!UUID.test(raw.operationId))return bad();
 const issuedDay=day(raw.issuedDay);
 const party=(x:unknown,withPhone:boolean)=>{if(!obj(x)||!str(x.name,200)||!x.name.trim()||!str(x.taxId,100)||!str(x.address,300)||(withPhone&&!str(x.phone,50)))return bad();return x as Record<string,string>;};
 const seller=party(raw.seller,true),client=party(raw.client,false);
 if(!obj(raw.origin)||(raw.origin.kind!=='sale'&&raw.origin.kind!=='preinvoice')||typeof raw.origin.invoiceId!=='string'||!UUID.test(raw.origin.invoiceId)||!Number.isSafeInteger(raw.origin.version)||Number(raw.origin.version)<1)return bad();
 const originDay=day(raw.origin.day);
 if(!str(raw.reason,300)||!raw.reason.trim()||!obj(raw.totals)||!amount(raw.totals.total)||!obj(raw.treatment)||!amount(raw.treatment.refund)||!amount(raw.treatment.credit))return bad();
 const choice=raw.treatment.choice;if(choice!==null&&choice!=='refund'&&choice!=='credit')return bad();
 if(raw.treatment.refund+raw.treatment.credit>raw.totals.total)return bad();
 let lines:CreditNoteDocument['lines']=null,vatByRate:CreditNoteDocument['vatByRate']=null;
 const {ht,vat,total}=raw.totals as {ht:unknown;vat:unknown;total:number};
 if(raw.lines===null){
  if(raw.vatByRate!==null||ht!==null||vat!==null)return bad();
 }else{
  if(!Array.isArray(raw.lines)||!raw.lines.length||raw.lines.length>200||!Array.isArray(raw.vatByRate)||raw.vatByRate.length>50||!amount(ht)||!amount(vat))return bad();
  lines=raw.lines.map(l=>{if(!obj(l)||!str(l.name,200)||!str(l.code,100)||!amount(l.quantity)||l.quantity<1||!amount(l.unitPrice)||!rate(l.discountRate)||!rate(l.vatRate)||!amount(l.net))return bad();return {name:l.name,code:l.code,quantity:l.quantity,unitPrice:l.unitPrice,discountRate:l.discountRate,vatRate:l.vatRate,net:l.net};});
  vatByRate=raw.vatByRate.map(g=>{if(!obj(g)||!rate(g.rate)||!amount(g.base)||!amount(g.vat))return bad();return {rate:g.rate,base:g.base,vat:g.vat};});
  const sum=(xs:number[])=>xs.reduce((a,x)=>a+BigInt(x),0n);
  if(sum(vatByRate.map(g=>g.base))!==BigInt(ht)||sum(vatByRate.map(g=>g.vat))!==BigInt(vat)||BigInt(ht)+BigInt(vat)!==BigInt(total))return bad();
 }
 return {version:1,validated:raw.validated,number:raw.number,operationId:raw.operationId,issuedDay,seller:{name:seller.name,taxId:seller.taxId,address:seller.address,phone:seller.phone},client:{name:client.name,taxId:client.taxId,address:client.address},
  origin:{kind:raw.origin.kind,invoiceId:raw.origin.invoiceId,day:originDay,version:raw.origin.version as number},reason:raw.reason,lines,vatByRate,totals:{ht:ht as number|null,vat:vat as number|null,total},treatment:{refund:raw.treatment.refund,credit:raw.treatment.credit,choice}};
}
export const escapeHtml=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const money=(value:number)=>{const n=BigInt(value);return `${n/1000n},${String(n%1000n).padStart(3,'0')} DT`;};
const percent=(basis:number)=>`${basis/100} %`.replace('.',',');
const e=escapeHtml;
export function creditNoteDocumentHtml(doc:CreditNoteDocument):string{
 const banner=doc.validated?'':`<div class="draft"><strong>PROJET — document non validé.</strong> Ne pas remettre au client : la numérotation, les mentions obligatoires, la TVA et le timbre restent à valider avec le comptable.</div>`;
 const lines=doc.lines?`<table><thead><tr><th>Désignation</th><th>Code</th><th class="n">Qté</th><th class="n">Prix unit. HT</th><th class="n">Remise</th><th class="n">TVA</th><th class="n">Total HT</th></tr></thead><tbody>${doc.lines.map(l=>`<tr><td>${e(l.name)}</td><td>${e(l.code)}</td><td class="n">${l.quantity}</td><td class="n">${money(l.unitPrice)}</td><td class="n">${percent(l.discountRate)}</td><td class="n">${percent(l.vatRate)}</td><td class="n">${money(l.net)}</td></tr>`).join('')}</tbody></table>`
  :`<p class="note">Le détail des articles et de la TVA n’est pas disponible dans cette application : il figure sur la facture préétablie du système principal, à rapprocher de cet avoir.</p>`;
 const totals=`<table class="totals">${doc.totals.ht===null?'':`<tr><td>Total HT</td><td class="n">${money(doc.totals.ht)}</td></tr>`}${(doc.vatByRate??[]).map(g=>`<tr><td>TVA ${percent(g.rate)} (base ${money(g.base)})</td><td class="n">${money(g.vat)}</td></tr>`).join('')}<tr class="grand"><td>Total TTC de l’avoir</td><td class="n">${money(doc.totals.total)}</td></tr></table>`;
 const t=doc.treatment,treatment=t.choice==='refund'?`Remboursement au client : ${money(t.refund)}`:t.choice==='credit'?`Crédit conservé au nom du client : ${money(t.credit)}`:'Aucun paiement à rembourser ni à conserver.';
 return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"/><title>Avoir ${e(doc.number)}</title><style>
 body{font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#111;margin:24px}h1{font-size:22px;margin:0 0 4px}h2{font-size:13px;margin:14px 0 4px;text-transform:uppercase;color:#444}
 .draft{border:2px solid #b00020;color:#b00020;padding:8px;margin:0 0 14px}.cols{display:flex;gap:24px}.cols>div{flex:1}table{width:100%;border-collapse:collapse;margin:8px 0}
 th,td{border:1px solid #bbb;padding:5px;text-align:left}th{background:#eee}.n{text-align:right}.totals{width:60%;margin-left:auto}.grand td{font-weight:700;background:#f2f2f2}.note{color:#555}.foot{margin-top:18px;color:#666;font-size:10px}
 </style></head><body>${banner}<h1>AVOIR N° ${e(doc.number)}</h1><div>Date : ${e(doc.issuedDay)}</div>
 <div class="cols"><div><h2>Vendeur</h2><div><strong>${e(doc.seller.name)}</strong></div><div>Matricule fiscal : ${e(doc.seller.taxId)}</div>${doc.seller.address?`<div>${e(doc.seller.address)}</div>`:''}${doc.seller.phone?`<div>Tél. : ${e(doc.seller.phone)}</div>`:''}</div>
 <div><h2>Client</h2><div><strong>${e(doc.client.name)}</strong></div>${doc.client.taxId?`<div>Matricule fiscal : ${e(doc.client.taxId)}</div>`:''}${doc.client.address?`<div>${e(doc.client.address)}</div>`:''}</div></div>
 <h2>Facture d’origine</h2><div>${doc.origin.kind==='sale'?'Facture de vente':'Facture préétablie'} du ${e(doc.origin.day)} · référence ${e(doc.origin.invoiceId)} (version ${doc.origin.version})</div>
 <h2>Motif</h2><div>${e(doc.reason)}</div><h2>Détail annulé</h2>${lines}${totals}<h2>Traitement du montant</h2><div>${e(treatment)}</div>
 <div class="foot">Document généré par l’application SLS · avoir enregistré sous l’identifiant ${e(doc.operationId)}.</div></body></html>`;
}
type IO={cacheDirectory:string|null;available:()=>Promise<boolean>;write:(uri:string,data:string,encoding:'base64')=>Promise<void>;print:(html:string)=>Promise<{base64?:string}>;share:(uri:string,options:{mimeType:string;dialogTitle:string;UTI:string})=>Promise<void>;now:()=>number};
/** Le document est entièrement validé avant de créer ou partager un fichier. */
export async function shareCreditNoteDocument(doc:CreditNoteDocument,io:IO):Promise<string>{
 const html=creditNoteDocumentHtml(parseCreditNoteDocument(doc));
 if(!await io.available())throw Error('Le partage de fichiers n’est pas disponible sur cet appareil.');
 if(!io.cacheDirectory)throw Error('Stockage temporaire indisponible.');
 const stamp=io.now();if(!Number.isSafeInteger(stamp)||stamp<0)throw Error('Date d’export invalide.');
 const result=await io.print(html);if(!result.base64)throw Error('Le fichier PDF généré est vide ou indisponible.');
 const uri=`${io.cacheDirectory}${doc.number}-${stamp}.pdf`;
 await io.write(uri,result.base64,'base64');
 await io.share(uri,{mimeType:'application/pdf',dialogTitle:`Avoir ${doc.number}`,UTI:'com.adobe.pdf'});
 return uri;
}

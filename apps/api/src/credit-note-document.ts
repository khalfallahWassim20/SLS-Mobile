/** Numéro officiel d'avoir et données de son document. Le serveur attribue les numéros
 * dans l'ordre de réception des avoirs (série continue, sans trou, jamais modifiée).
 * Le document reste un PROJET tant que SLS_CREDIT_DOCUMENT_VALIDATED n'atteste pas la
 * validation du comptable : numérotation, mentions, TVA et timbre ne sont pas validés. */
import type {Pool,PoolClient} from 'pg';
import {calculateInvoice} from '@sls/domain';
import {assertIdentifiedMode,lockSyncModeExclusive} from './tour-sync-mode.js';
import {readPrototypeCreditHistoryInTransaction} from './credit-note-history-prototype.js';
import {verifyCommercialSession} from './commercial-session.js';
import {JournalAuthenticationError,JournalConflict} from './journal-store.js';
import type {RefundHandoverPrincipal} from './credit-refund-handover.js';
export const DOCUMENT_VALIDATED_VALUE='OUI_VALIDE_PAR_LE_COMPTABLE';
export function formatCreditNoteNumber(n:number):string{if(!Number.isSafeInteger(n)||n<=0)throw new RangeError('Numéro d’avoir invalide.');return `AV-${String(n).padStart(6,'0')}`;}
type Env=Record<string,string|undefined>;
export type SellerIdentity={name:string;taxId:string;address:string;phone:string};
/** Identité du vendeur : obligatoire pour émettre un document, jamais devinée. */
export function readSellerIdentity(env:Env):SellerIdentity|null{
 const clean=(v:string|undefined,max:number)=>(v??'').trim().slice(0,max);
 const name=clean(env.SLS_SELLER_NAME,200),taxId=clean(env.SLS_SELLER_TAX_ID,100);
 return name&&taxId?{name,taxId,address:clean(env.SLS_SELLER_ADDRESS,300),phone:clean(env.SLS_SELLER_PHONE,50)}:null;
}
export const isCreditDocumentValidated=(env:Env)=>env.SLS_CREDIT_DOCUMENT_VALIDATED===DOCUMENT_VALIDATED_VALUE;
/** À appeler dans une transaction déjà ouverte, verrou de mode pris. Numérote tous les avoirs
 * encore sans numéro, par ordre de réception puis d'identifiant : série continue et déterministe. */
export async function assignCreditNoteNumbers(db:PoolClient):Promise<void>{
 await db.query('LOCK TABLE credit_note_number IN SHARE ROW EXCLUSIVE MODE');
 const max=(await db.query(`SELECT COALESCE(max(number),0)::text AS n FROM credit_note_number`)).rows[0].n as string;
 const rows=(await db.query(`SELECT operation_id,kind FROM (
   SELECT operation_id,'sale' AS kind,received_at FROM credit_note_prototype_events
   UNION ALL SELECT operation_id,'preinvoice' AS kind,received_at FROM pre_invoice_credit_prototype_events) n
   WHERE NOT EXISTS (SELECT 1 FROM credit_note_number c WHERE c.note_operation_id=n.operation_id) ORDER BY received_at,operation_id`)).rows;
 let next=BigInt(max);
 for(const r of rows){next+=1n;await db.query('INSERT INTO credit_note_number(note_operation_id,kind,number) VALUES($1,$2,$3)',[r.operation_id,r.kind,next.toString()]);}
}
type Record_={kind:'sale'|'preinvoice';operationId:string;invoiceId:string;invoiceDay:string;recordedDay:string;clientId:string;clientName:string;ownerId:string;version:number;invoiceTotal:number;refund:number;retainedCredit:number};
type Deps={env?:Env;readHistory?:(db:PoolClient)=>Promise<Record_[]>};
export type CreditNoteDocument={version:1;validated:boolean;number:string;operationId:string;issuedDay:string;
 seller:SellerIdentity;client:{name:string;taxId:string;address:string};origin:{kind:'sale'|'preinvoice';invoiceId:string;day:string;version:number};reason:string;
 lines:{name:string;code:string;quantity:number;unitPrice:number;discountRate:number;vatRate:number;net:number}[]|null;
 vatByRate:{rate:number;base:number;vat:number}[]|null;totals:{ht:number|null;vat:number|null;total:number};
 treatment:{refund:number;credit:number;choice:'refund'|'credit'|null}};
const lineNet=(quantity:number,unitPrice:number,discountRate:number)=>Number((BigInt(quantity)*BigInt(unitPrice)*BigInt(10000-discountRate)+5000n)/10000n);
/** Données du document d'un avoir : le commercial propriétaire ou l'administrateur seulement. */
export async function readCreditNoteDocument(pool:Pool,principal:RefundHandoverPrincipal,operationId:string,deps:Deps={}):Promise<CreditNoteDocument>{
 const env=deps.env??process.env,db=await pool.connect();
 try{
  await db.query('BEGIN');assertIdentifiedMode(await lockSyncModeExclusive(db));
  let by:{kind:'commercial'|'admin';id:string};
  if(principal.kind==='commercial'){
   const commercial=await verifyCommercialSession(db,principal.secret,principal.token,true);
   if(!commercial)throw new JournalAuthenticationError('Session commerciale invalide ou expirée.');
   by={kind:'commercial',id:commercial.id};
  }else{
   if(typeof principal.actorId!=='string'||!principal.actorId.trim()||principal.actorId.length>200)throw new JournalAuthenticationError('Administrateur requis.');
   by={kind:'admin',id:principal.actorId};
  }
  const seller=readSellerIdentity(env);
  if(!seller)throw new JournalConflict('Identité du vendeur non configurée : définissez SLS_SELLER_NAME et SLS_SELLER_TAX_ID sur le serveur.');
  const history=await (deps.readHistory??(h=>readPrototypeCreditHistoryInTransaction(h) as unknown as Promise<Record_[]>))(db);
  const note=history.find(h=>h.operationId===operationId);
  if(!note)throw new JournalConflict('Avoir introuvable : actualisez le journal.');
  if(by.kind==='commercial'&&note.ownerId.toLowerCase()!==by.id.toLowerCase())throw new JournalConflict('Seul le commercial propriétaire de la facture, ou l’administrateur, peut obtenir ce document.');
  await assignCreditNoteNumbers(db);
  const numbered=await db.query('SELECT number::text AS number FROM credit_note_number WHERE note_operation_id=$1',[operationId]);
  if(numbered.rows.length!==1)throw new JournalConflict('Numéro d’avoir indisponible.');
  const client=await db.query('SELECT name,tax_id,address FROM clients WHERE id=$1',[note.clientId]);
  if(client.rows.length!==1)throw new JournalConflict('Client introuvable.');
  let lines:CreditNoteDocument['lines']=null,vatByRate:CreditNoteDocument['vatByRate']=null,totals:CreditNoteDocument['totals']={ht:null,vat:null,total:note.invoiceTotal};
  if(note.kind==='sale'){
   const sale=await db.query(`SELECT payload->'sale' AS sale FROM identified_sale_events WHERE sale_id=$1 AND version=$2`,[note.invoiceId,note.version]);
   const raw=sale.rows[0]?.sale?.lines;
   if(!Array.isArray(raw)||!raw.length)throw new JournalConflict('Lignes de la facture introuvables : document non reconstituable.');
   const computed=calculateInvoice(raw.map((l:any)=>({quantity:l.quantity,unitPrice:l.unitPrice,discountRate:l.discount,vatRate:l.vat})));
   if(computed.total!==note.invoiceTotal)throw new JournalConflict('Le détail de la facture ne correspond pas au montant de l’avoir : document non reconstituable.');
   lines=raw.map((l:any)=>({name:String(l.name),code:String(l.code),quantity:l.quantity,unitPrice:l.unitPrice,discountRate:l.discount,vatRate:l.vat,net:lineNet(l.quantity,l.unitPrice,l.discount)}));
   vatByRate=computed.vatByRate;totals={ht:computed.net,vat:computed.vat,total:computed.total};
  }
  await db.query('COMMIT');
  return {version:1,validated:isCreditDocumentValidated(env),number:formatCreditNoteNumber(Number(numbered.rows[0].number)),operationId,issuedDay:note.recordedDay,seller,
   client:{name:client.rows[0].name,taxId:client.rows[0].tax_id??'',address:client.rows[0].address??''},origin:{kind:note.kind,invoiceId:note.invoiceId,day:note.invoiceDay,version:note.version},
   reason:'Annulation intégrale de la facture',lines,vatByRate,totals,treatment:{refund:note.refund,credit:note.retainedCredit,choice:note.refund>0?'refund':note.retainedCredit>0?'credit':null}};
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}

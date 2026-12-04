/** Confirmation de la remise effective d'un remboursement d'avoir. Le serveur reste
 * l'autorité : il impose le montant exact, la date, le justificatif et qui peut confirmer.
 * Cette confirmation est définitive et ne modifie ni soldes, ni journal, ni clôture. */
import {validSession} from './secure-commercial-session';
import type {CommercialSession} from './commercial-login';
export const PROOF_KINDS=[{id:'signature',label:'Signature du client'},{id:'recu_papier',label:'Reçu papier'},{id:'virement',label:'Virement'},{id:'autre',label:'Autre justificatif'}] as const;
export type ProofKind=typeof PROOF_KINDS[number]['id'];
export type HandoverInput={requestId:string;noteOperationId:string;amount:number;handedAt:string;proofKind:ProofKind;proofReference:string};
export type StoredHandover={noteOperationId:string;amount:number;handedAt:string;proofKind:ProofKind;proofReference:string;recordedAt:string};
type Response={ok:boolean;status:number;json:()=>Promise<unknown>};
type Request=(url:string,options:{method:'GET'|'POST';headers:Record<string,string>;body?:string})=>Promise<Response>;
export type RefundHandoverClient={list:()=>Promise<Map<string,StoredHandover>>;confirm:(input:HandoverInput)=>Promise<'received'|'duplicate'>};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kinds=new Set<string>(PROOF_KINDS.map(k=>k.id));
const isKind=(x:unknown):x is ProofKind=>typeof x==='string'&&kinds.has(x);
/** Prépare la demande ; le montant est toujours celui de l'avoir, jamais saisi. */
export function prepareHandoverInput(note:{operationId:string;refund:number},form:{proofKind:ProofKind|null;proofReference:string},requestId:string,now:Date):HandoverInput{
 if(!UUID.test(note.operationId)||!UUID.test(requestId))throw Error('Identifiant invalide.');
 if(!Number.isSafeInteger(note.refund)||note.refund<=0)throw Error('Cet avoir ne comporte aucun remboursement à remettre.');
 if(!isKind(form.proofKind))throw Error('Choisissez le type de justificatif.');
 const reference=form.proofReference.trim();
 if(!reference)throw Error('Indiquez la référence du justificatif.');
 if(reference.length>200)throw Error('La référence du justificatif est trop longue (200 caractères au maximum).');
 if(!Number.isFinite(now.getTime()))throw Error('Date invalide.');
 return {requestId,noteOperationId:note.operationId,amount:note.refund,handedAt:now.toISOString(),proofKind:form.proofKind,proofReference:reference};
}
const message=async(response:Response)=>{try{const body=await response.json() as {error?:unknown}|null;if(typeof body?.error==='string'&&body.error.length<=300)return body.error;}catch{}return null;};
export function createRefundHandoverClient(session:CommercialSession,request:Request,onUnauthorized:()=>void,isCurrent:()=>boolean=()=>true):RefundHandoverClient{
 const bound={commercialId:session.id,serverOrigin:session.serverOrigin},url=`${session.serverOrigin}/api/mobile/identified/credit-notes/refund-handovers`;
 const headers=()=>({Authorization:`Bearer ${session.token}`,'X-SLS-Reference-Version':'5','Content-Type':'application/json'});
 const guard=()=>{if(!isCurrent()||!validSession(session,bound))throw Error('Session expirée : reconnectez-vous.');};
 const fail=async(response:Response):Promise<never>=>{
  if(response.status===401){onUnauthorized();throw Error('Session refusée : reconnectez-vous.');}
  const text=await message(response);
  if(response.status===409&&text)throw Error(text);
  if(response.status===400)throw Error('Confirmation refusée : données invalides.');
  throw Error(`Confirmation impossible (${response.status}). Réessayez plus tard.`);
 };
 return {
  async list(){
   guard();const response=await request(url,{method:'GET',headers:headers()});guard();
   if(!response.ok)return fail(response);
   const body=await response.json() as {handovers?:unknown}|null;guard();
   if(!body||!Array.isArray(body.handovers)||body.handovers.length>10000)throw Error('Réponse du serveur invalide.');
   const out=new Map<string,StoredHandover>();
   for(const h of body.handovers as Record<string,unknown>[]){
    if(!h||typeof h.noteOperationId!=='string'||!UUID.test(h.noteOperationId)||!Number.isSafeInteger(h.amount)||Number(h.amount)<=0||typeof h.handedAt!=='string'||!Number.isFinite(Date.parse(h.handedAt))||!isKind(h.proofKind)||typeof h.proofReference!=='string'||typeof h.recordedAt!=='string'||out.has(h.noteOperationId))throw Error('Réponse du serveur invalide.');
    out.set(h.noteOperationId,{noteOperationId:h.noteOperationId,amount:h.amount as number,handedAt:h.handedAt,proofKind:h.proofKind,proofReference:h.proofReference,recordedAt:h.recordedAt});
   }
   return out;
  },
  async confirm(input){
   guard();const response=await request(url,{method:'POST',headers:headers(),body:JSON.stringify(input)});guard();
   if(!response.ok)return fail(response);
   const body=await response.json() as {status?:unknown;noteOperationId?:unknown;amount?:unknown}|null;guard();
   if(!body||(body.status!=='received'&&body.status!=='duplicate')||body.noteOperationId!==input.noteOperationId||body.amount!==input.amount)throw Error('Réponse du serveur invalide : la remise n’est pas confirmée.');
   return body.status;
  }
 };
}

/** Confirmation de la remise effective d'un remboursement d'avoir. Le serveur reste
 * l'autorité : il impose le montant exact, la date, le justificatif et qui peut confirmer.
 * Cette confirmation est définitive et ne modifie ni soldes, ni journal, ni clôture. */
import {validSession} from './secure-commercial-session';
import type {CommercialSession} from './commercial-login';
import {PROOF_KINDS,prepareHandoverInput,type ProofKind,type HandoverInput,type StoredHandover} from '@sls/domain';
export {PROOF_KINDS,prepareHandoverInput};
export type {ProofKind,HandoverInput,StoredHandover};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kindSet=new Set<string>(PROOF_KINDS.map(k=>k.id));
const isKind=(x:unknown):x is ProofKind=>typeof x==='string'&&kindSet.has(x);
type Response={ok:boolean;status:number;json:()=>Promise<unknown>};
type Request=(url:string,options:{method:'GET'|'POST';headers:Record<string,string>;body?:string})=>Promise<Response>;
export type RefundHandoverClient={list:()=>Promise<Map<string,StoredHandover>>;confirm:(input:HandoverInput)=>Promise<'received'|'duplicate'>};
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

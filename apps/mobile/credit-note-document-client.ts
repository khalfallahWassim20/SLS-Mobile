/** Lecture du document d'un avoir auprès du serveur authentifié. Le serveur attribue le numéro
 * officiel ; la réponse est entièrement revalidée avant tout affichage ou partage. */
import {validSession} from './secure-commercial-session';
import type {CommercialSession} from './commercial-login';
import {parseCreditNoteDocument,type CreditNoteDocument} from './credit-note-document';
type Response={ok:boolean;status:number;json:()=>Promise<unknown>};
type Request=(url:string,options:{method:'GET';headers:Record<string,string>})=>Promise<Response>;
export type CreditNoteDocumentClient={fetch:(operationId:string)=>Promise<CreditNoteDocument>};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createCreditNoteDocumentClient(session:CommercialSession,request:Request,onUnauthorized:()=>void,isCurrent:()=>boolean=()=>true):CreditNoteDocumentClient{
 const bound={commercialId:session.id,serverOrigin:session.serverOrigin};
 const guard=()=>{if(!isCurrent()||!validSession(session,bound))throw Error('Session expirée : reconnectez-vous.');};
 return {async fetch(operationId){
  if(!UUID.test(operationId))throw Error('Identifiant d’avoir invalide.');
  guard();
  const response=await request(`${session.serverOrigin}/api/mobile/identified/credit-notes/documents/${operationId}`,{method:'GET',headers:{Authorization:`Bearer ${session.token}`,'X-SLS-Reference-Version':'5'}});guard();
  if(!response.ok){
   if(response.status===401){onUnauthorized();throw Error('Session refusée : reconnectez-vous.');}
   let text:string|null=null;try{const body=await response.json() as {error?:unknown}|null;if(typeof body?.error==='string'&&body.error.length<=300)text=body.error;}catch{}
   if(response.status===409&&text)throw Error(text);
   throw Error(`Document indisponible (${response.status}). Réessayez plus tard.`);
  }
  const raw=await response.json();guard();
  const doc=parseCreditNoteDocument(raw);
  if(doc.operationId!==operationId)throw Error('Document d’avoir invalide : réponse du serveur refusée.');
  return doc;
 }};
}

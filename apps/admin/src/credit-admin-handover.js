/** Remises de remboursement et documents d'avoir côté administration. Le serveur reste l'autorité :
 * montant exact, date, justificatif, avoir existant. Toute réponse est revalidée avant affichage. */
import {PROOF_KINDS,prepareHandoverInput,parseCreditNoteDocument} from '@sls/domain';
const V5={'X-SLS-Reference-Version':'5'};
const kinds=new Set(PROOF_KINDS.map(k=>k.id));
export {PROOF_KINDS,prepareHandoverInput};
/** Remises déjà confirmées, indexées par identifiant d'avoir. */
export async function loadAdminRefundHandovers(request){
 const value=await request('identified-tour-actions/credit-notes/refund-handovers',{headers:V5});
 if(!value||!Array.isArray(value.handovers)||value.handovers.length>10000)throw Error('Réponse du serveur invalide.');
 const out=new Map();
 for(const h of value.handovers){
  if(!h||typeof h.noteOperationId!=='string'||!Number.isSafeInteger(h.amount)||h.amount<=0||typeof h.handedAt!=='string'||!Number.isFinite(Date.parse(h.handedAt))||!kinds.has(h.proofKind)||typeof h.proofReference!=='string'||out.has(h.noteOperationId))throw Error('Réponse du serveur invalide.');
  out.set(h.noteOperationId,{noteOperationId:h.noteOperationId,amount:h.amount,handedAt:h.handedAt,proofKind:h.proofKind,proofReference:h.proofReference});
 }
 return out;
}
/** Confirmation définitive. Renvoyer la même demande (même requestId) est sans effet. */
export async function confirmAdminRefundHandover(request,note,form,requestId,now=new Date()){
 const input=prepareHandoverInput({operationId:note.operationId,refund:note.refund},form,requestId,now);
 const response=await request('identified-tour-actions/credit-notes/refund-handover',{method:'POST',headers:V5,body:JSON.stringify(input)});
 if(!response||(response.status!=='received'&&response.status!=='duplicate')||response.noteOperationId!==input.noteOperationId||response.amount!==input.amount)throw Error('Accusé invalide : la remise n’est pas confirmée.');
 return response.status;
}
/** Document d'un avoir, validé strictement ; le numéro officiel est attribué par le serveur. */
export async function loadAdminCreditDocument(request,operationId){
 if(typeof operationId!=='string'||!/^[0-9a-f-]{36}$/i.test(operationId))throw Error('Identifiant d’avoir invalide.');
 const doc=parseCreditNoteDocument(await request(`identified-tour-actions/credit-notes/documents/${encodeURIComponent(operationId)}`,{headers:V5}));
 if(doc.operationId!==operationId)throw Error('Document d’avoir invalide : réponse du serveur refusée.');
 return doc;
}

/** Confirmation de la remise effective d'un remboursement d'avoir : types et préparation de la demande,
 * partagés entre le téléphone et l'administration. Le serveur reste l'autorité (montant exact, date,
 * justificatif, personne autorisée). */
export const PROOF_KINDS=[{id:'signature',label:'Signature du client'},{id:'recu_papier',label:'Reçu papier'},{id:'virement',label:'Virement'},{id:'autre',label:'Autre justificatif'}] as const;
export type ProofKind=typeof PROOF_KINDS[number]['id'];
export type HandoverInput={requestId:string;noteOperationId:string;amount:number;handedAt:string;proofKind:ProofKind;proofReference:string};
export type StoredHandover={noteOperationId:string;amount:number;handedAt:string;proofKind:ProofKind;proofReference:string;recordedAt:string};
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

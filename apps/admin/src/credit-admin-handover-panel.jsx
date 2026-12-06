/** Remises de remboursement et documents d'avoir pour les avoirs du journal affiché. Le document reste
 * un PROJET (bandeau rouge) tant que le serveur n'atteste pas la validation du comptable. */
import React,{useEffect,useRef,useState} from 'react';
import {creditNoteDocumentHtml} from '@sls/domain';
import {PROOF_KINDS,loadAdminRefundHandovers,confirmAdminRefundHandover,loadAdminCreditDocument} from './credit-admin-handover.js';
const money=x=>{const n=BigInt(x),a=n<0n?-n:n;return `${n<0n?'-':''}${a/1000n},${String(a%1000n).padStart(3,'0')} DT`;};
const label=kind=>PROOF_KINDS.find(k=>k.id===kind)?.label??kind;
export function CreditAdminHandoverPanel({request,journal,busy}){
 const events=journal?.creditEvents??[],key=events.map(e=>e.operationId).join(',');
 const [handovers,setHandovers]=useState(null),[error,setError]=useState(''),[open,setOpen]=useState(null),[kind,setKind]=useState(''),[reference,setReference]=useState(''),[requestId,setRequestId]=useState(''),[working,setWorking]=useState(false);
 const mounted=useRef(true),running=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{
  setHandovers(null);setError('');setOpen(null);
  if(!key)return;
  let current=true;
  loadAdminRefundHandovers(request).then(v=>{if(current&&mounted.current)setHandovers(v);}).catch(e=>{if(current&&mounted.current)setError(e instanceof Error?e.message:'Remises indisponibles.');});
  return()=>{current=false;};
 },[request,key]);
 if(!events.length)return null;
 const openForm=id=>{if(running.current)return;if(typeof globalThis.crypto?.randomUUID!=='function'){setError('Identifiant sécurisé indisponible : utilisez HTTPS ou localhost.');return;}setOpen(id);setKind('');setReference('');setRequestId(globalThis.crypto.randomUUID());setError('');};
 const confirm=async note=>{
  if(running.current)return;
  if(!window.confirm(`Confirmer la remise de ${money(note.refund)} à ${note.clientName} ? Cette confirmation est définitive et ne peut plus être modifiée.`))return;
  running.current=true;setWorking(true);setError('');
  try{
   await confirmAdminRefundHandover(request,note,{proofKind:kind||null,proofReference:reference},requestId);
   const list=await loadAdminRefundHandovers(request);
   if(mounted.current){setHandovers(list);setOpen(null);}
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Confirmation impossible.');}
  finally{running.current=false;if(mounted.current)setWorking(false);}
 };
 const showDocument=async note=>{
  if(running.current)return;
  const win=window.open('','_blank');
  if(!win){setError('Autorisez les fenêtres contextuelles pour préparer le PDF.');return;}
  win.document.title='Préparation du document';win.document.body.textContent='Préparation du document d’avoir…';
  running.current=true;setWorking(true);setError('');
  try{
   const doc=await loadAdminCreditDocument(request,note.operationId);
   if(win.closed)throw Error('La fenêtre du document a été fermée.');
   win.document.open();win.document.write(creditNoteDocumentHtml(doc));win.document.close();win.focus();win.print();
  }catch(e){if(!win.closed)win.close();if(mounted.current)setError(e instanceof Error?e.message:'Document indisponible.');}
  finally{running.current=false;if(mounted.current)setWorking(false);}
 };
 const disabled=busy||working;
 return <section className="panel"><h2>Remises de remboursement et documents d’avoir</h2>
  <p className="notice">Choisir « remboursement » ne prouve pas que l’argent a été remis : confirmez la remise après versement réel. La confirmation est définitive. Les documents sont des projets tant que le comptable n’a pas validé numérotation, mentions, TVA et timbre.</p>
  {error&&<p className="error" role="alert">{error}</p>}
  <div className="table-wrap"><table><thead><tr><th>Client</th><th>Type</th><th>Total avoir</th><th>Remboursement</th><th>Remise</th><th>Document</th></tr></thead><tbody>{events.map(note=>{
   const done=handovers?.get(note.operationId),isOpen=open===note.operationId&&!done;
   return <tr key={note.operationId}><td>{note.clientName}</td><td>{note.kind==='sale'?'vente':'préétablie'}</td><td>{money(note.invoiceTotal)}</td><td>{money(note.refund)}</td>
    <td>{note.refund<=0?'Sans remboursement':done?`Confirmée le ${done.handedAt.slice(0,10)} · ${label(done.proofKind)} · ${done.proofReference}`:handovers===null&&!error?'Vérification…':handovers===null?'Indisponible':!isOpen?<button disabled={disabled} onClick={()=>openForm(note.operationId)}>Confirmer la remise</button>
     :<div><label>Justificatif<select value={kind} disabled={working} onChange={e=>setKind(e.target.value)}><option value="">Sélectionner</option>{PROOF_KINDS.map(k=><option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
      <label>Référence<input value={reference} maxLength={200} disabled={working} onChange={e=>setReference(e.target.value)} placeholder="n° du reçu, nom du signataire…"/></label>
      <button disabled={disabled} onClick={()=>void confirm(note)}>Confirmer définitivement</button><button disabled={working} onClick={()=>setOpen(null)}>Annuler</button></div>}</td>
    <td><button disabled={disabled} onClick={()=>void showDocument(note)}>Document PDF</button></td></tr>;
  })}</tbody></table></div></section>;
}

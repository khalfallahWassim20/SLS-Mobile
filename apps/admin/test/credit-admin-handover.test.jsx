import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {schemaSql} from '../../api/src/schema.js';
import {identifiedAdminRoutes} from '../../api/src/identified-tour-routes.js';
import {loadAdminRefundHandovers,confirmAdminRefundHandover,loadAdminCreditDocument} from '../src/credit-admin-handover.js';
import {CreditAdminHandoverPanel} from '../src/credit-admin-handover-panel.jsx';
const op='bbbbbbbb-bbbb-4bbb-8bbb-000000000001',req='dddddddd-dddd-4ddd-8ddd-000000000001',now=new Date('2026-01-01T15:00:00.000Z');
const doc=()=>({version:1,validated:false,number:'AV-000001',operationId:op,issuedDay:'2026-01-02',seller:{name:'S',taxId:'1',address:'',phone:''},client:{name:'C',taxId:'',address:''},
 origin:{kind:'preinvoice',invoiceId:'cccccccc-cccc-4ccc-8ccc-000000000001',day:'2026-01-01',version:1},reason:'Annulation intégrale de la facture',lines:null,vatByRate:null,totals:{ht:null,vat:null,total:500000},treatment:{refund:0,credit:200000,choice:'credit'}});
const good={noteOperationId:op,amount:300000,handedAt:'2026-01-01T15:00:00.000Z',proofKind:'signature',proofReference:'R-1'};
test('administration : remises et documents, réponses revalidées et requêtes exactes',async()=>{
 const calls=[],fake=value=>async(path,options={})=>{calls.push({path,options});return typeof value==='function'?value(path,options):value;};
 const map=await loadAdminRefundHandovers(fake({handovers:[good]}));assert.equal(map.get(op).amount,300000);
 assert.equal(calls[0].path,'identified-tour-actions/credit-notes/refund-handovers');assert.equal(calls[0].options.headers['X-SLS-Reference-Version'],'5');
 for(const bad of [{},{handovers:[good,good]},{handovers:[{...good,proofKind:'oral'}]},{handovers:[{...good,amount:0}]},{handovers:[{...good,handedAt:'x'}]}])await assert.rejects(loadAdminRefundHandovers(fake(bad)),/invalide/);
 calls.length=0;
 assert.equal(await confirmAdminRefundHandover(fake(input=>({status:'received',noteOperationId:JSON.parse(input&&calls.at(-1).options.body).noteOperationId,amount:300000})),{operationId:op,refund:300000},{proofKind:'signature',proofReference:' R-1 '},req,now),'received');
 assert.equal(calls[0].path,'identified-tour-actions/credit-notes/refund-handover');assert.equal(calls[0].options.method,'POST');
 assert.deepEqual(JSON.parse(calls[0].options.body),{requestId:req,noteOperationId:op,amount:300000,handedAt:'2026-01-01T15:00:00.000Z',proofKind:'signature',proofReference:'R-1'});
 await assert.rejects(confirmAdminRefundHandover(fake({status:'received',noteOperationId:op,amount:1}),{operationId:op,refund:300000},{proofKind:'signature',proofReference:'R'},req,now),/n’est pas confirmée/);
 await assert.rejects(confirmAdminRefundHandover(fake({}),{operationId:op,refund:300000},{proofKind:null,proofReference:'R'},req,now),/type de justificatif/);
 await assert.rejects(confirmAdminRefundHandover(fake({}),{operationId:op,refund:300000},{proofKind:'virement',proofReference:'  '},req,now),/référence/);
 assert.equal((await loadAdminCreditDocument(fake(doc()),op)).number,'AV-000001');
 assert.equal(calls.at(-1).path,`identified-tour-actions/credit-notes/documents/${op}`);
 await assert.rejects(loadAdminCreditDocument(fake({...doc(),operationId:'dddddddd-dddd-4ddd-8ddd-000000000009'}),op),/invalide/);
 await assert.rejects(loadAdminCreditDocument(fake({...doc(),number:'X'}),op),/invalide/);
 await assert.rejects(loadAdminCreditDocument(fake(doc()),'x'),/Identifiant/);
});
test('administration : le vrai serveur répond sur les chemins des remises et des documents',async()=>{
 const db=new PGlite();let server;
 try{
  await db.exec(schemaSql);await db.query("UPDATE tour_sync_mode SET mode='identified' WHERE id=1");
  const conn={query:(sql,args)=>sql.startsWith('SELECT pg_advisory_xact_lock')?Promise.resolve({rows:[]}):db.query(sql,args),release:()=>{}},pool={connect:async()=>conn,query:conn.query};
  const app=express();app.use(express.json());const auth=(r,s,n)=>r.get('Authorization')==='Bearer admin-test'?n():s.sendStatus(401);
  app.use('/api/identified-tour-actions',identifiedAdminRoutes(pool,auth,'admin',{allowCreditProtocol:true}));
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}`;
  const request=async(path,options={})=>{const r=await fetch(`${base}/api/${path}`,{...options,headers:{Authorization:'Bearer admin-test','Content-Type':'application/json',...options.headers}});const value=await r.json();if(!r.ok)throw Error(value.error||`HTTP ${r.status}`);return value;};
  assert.equal((await loadAdminRefundHandovers(request)).size,0);
  await assert.rejects(confirmAdminRefundHandover(request,{operationId:randomUUID(),refund:300000},{proofKind:'signature',proofReference:'R'},randomUUID(),new Date()),/Avoir introuvable/);
  await assert.rejects(loadAdminCreditDocument(request,randomUUID()),/Identité du vendeur/);
  const denied=await fetch(`${base}/api/identified-tour-actions/credit-notes/refund-handovers`,{headers:{'X-SLS-Reference-Version':'5'}});assert.equal(denied.status,401);
  const noHeader=await fetch(`${base}/api/identified-tour-actions/credit-notes/refund-handovers`,{headers:{Authorization:'Bearer admin-test'}});assert.equal(noHeader.status,409);
 }finally{if(server)await new Promise(r=>server.close(()=>r()));await db.close();}
});
test('administration : le panneau liste les avoirs, sans rien afficher pour un journal vide',()=>{
 const html=renderToStaticMarkup(<CreditAdminHandoverPanel request={async()=>({})} busy={false} journal={{creditEvents:[{operationId:op,clientName:'Client <i>X</i>',kind:'sale',invoiceTotal:297500,refund:100000,retainedCredit:0},{operationId:req,clientName:'Autre',kind:'preinvoice',invoiceTotal:500000,refund:0,retainedCredit:200000}]}}/>);
 assert.ok(html.includes('Remises de remboursement et documents d’avoir'));assert.ok(html.includes('Client &lt;i&gt;X&lt;/i&gt;'));assert.ok(!html.includes('<i>X</i>'));
 assert.ok(html.includes('100,000 DT'));assert.ok(html.includes('Sans remboursement'));assert.ok(html.includes('Vérification…'));assert.equal((html.match(/Document PDF/g)||[]).length,2);assert.ok(html.includes('définitive'));
 assert.equal(renderToStaticMarkup(<CreditAdminHandoverPanel request={async()=>({})} busy={false} journal={{creditEvents:[]}}/>),'');
 assert.equal(renderToStaticMarkup(<CreditAdminHandoverPanel request={async()=>({})} busy={false} journal={null}/>),'');
});

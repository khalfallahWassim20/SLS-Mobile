import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import type {Pool} from 'pg';
import {schemaSql} from '../../../apps/api/src/schema.js';
import {saveCommercial,setCommercialCredentials} from '../../../apps/api/src/commercials.js';
import {loginCommercial} from '../../../apps/api/src/commercial-session.js';
import {readCreditNoteDocument,formatCreditNoteNumber,readSellerIdentity,isCreditDocumentValidated} from '../../../apps/api/src/credit-note-document.js';
import {JournalConflict,JournalAuthenticationError} from '../../../apps/api/src/journal-store.js';

const secret='secret fictif assez long pour les tests';
const env={SLS_SELLER_NAME:'Société Test',SLS_SELLER_TAX_ID:'1234567/A/M/000',SLS_SELLER_ADDRESS:'1 rue du Test, Tunis',SLS_SELLER_PHONE:'20356494'};
const saleLines=[{name:'Produit',code:'X',quantity:5,unitPrice:50000,discount:0,vat:1900}];
async function setup(){
 const db=new PGlite();await db.exec(schemaSql);await db.query("UPDATE tour_sync_mode SET mode='identified' WHERE id=1");
 const conn={query:(sql:string,params?:unknown[])=>sql.startsWith('SELECT pg_advisory_xact_lock')?Promise.resolve({rows:[]}):db.query(sql,params),release:()=>{}};
 const pool={connect:async()=>conn,query:conn.query} as unknown as Pool;
 const login=async(name:string,id:string)=>{const c=await saveCommercial(pool,'admin',{name,active:true});await setCommercialCredentials(pool,'admin',c.id,{login:id,password:'mot de passe fictif'});const s=await loginCommercial(pool,secret,{login:id,password:'mot de passe fictif'});assert.ok(s);return {id:c.id,token:s.token};};
 const owner=await login('Propriétaire','owner.test'),other=await login('Autre','other.test');
 const clientId=randomUUID();await db.query("INSERT INTO clients(id,name,tax_id,address) VALUES($1,'Client SARL','7654321/B/A/000','2 avenue du Client')",[clientId]);
 // received : instant de réception du serveur, qui fixe l'ordre de numérotation.
 const note=async(kind:'sale'|'preinvoice',received:string,over:Record<string,unknown>={})=>{
  const operationId=randomUUID(),invoiceId=randomUUID();await db.query('INSERT INTO credit_note_prototype_operation_ids(operation_id) VALUES($1)',[operationId]);
  if(kind==='sale'){
   await db.query("INSERT INTO credit_note_prototype_events(operation_id,invoice_id,event,received_at) VALUES($1,$2,'{}',$3)",[operationId,invoiceId,received]);
   await db.query("INSERT INTO identified_sale_events(operation_id,sale_id,version,client_id,commercial_id,journal_date,payload,payload_hash) VALUES($1,$2,1,$3,$4,'2026-01-01',$5,'h')",[randomUUID(),invoiceId,clientId,owner.id,JSON.stringify({sale:{lines:saleLines}})]);
  }else await db.query("INSERT INTO pre_invoice_credit_prototype_events(operation_id,invoice_id,event,received_at) VALUES($1,$2,'{}',$3)",[operationId,invoiceId,received]);
  return {kind,operationId,invoiceId,invoiceDay:'2026-01-01',recordedDay:'2026-01-02',clientId,clientName:'Client SARL',ownerId:owner.id,version:1,invoiceTotal:kind==='sale'?297500:500000,refund:kind==='sale'?100000:0,retainedCredit:kind==='sale'?0:200000,...over};
 };
 return {db,pool,owner,other,note};
}
const admin={kind:'admin' as const,actorId:'admin'};
const rejects=(p:Promise<unknown>,kind:typeof JournalConflict|typeof JournalAuthenticationError,re?:RegExp)=>assert.rejects(p,(e:unknown)=>e instanceof kind&&(!re||re.test((e as Error).message)));

test('numéro d’avoir : série continue dans l’ordre de réception, stable et définitive',async()=>{
 const {db,pool,note}=await setup();
 try{
  const a=await note('sale','2026-01-02T10:00:00Z'),b=await note('preinvoice','2026-01-02T09:00:00Z'),c=await note('sale','2026-01-02T11:00:00Z');
  const deps={env,readHistory:async()=>[a,b,c]};
  // La demande du dernier avoir numérote tout dans l'ordre de réception : b, a, c.
  assert.equal((await readCreditNoteDocument(pool,admin,c.operationId,deps)).number,'AV-000003');
  assert.equal((await readCreditNoteDocument(pool,admin,b.operationId,deps)).number,'AV-000001');
  assert.equal((await readCreditNoteDocument(pool,admin,a.operationId,deps)).number,'AV-000002');
  const later=await note('sale','2026-01-03T08:00:00Z');
  assert.equal((await readCreditNoteDocument(pool,admin,later.operationId,{env,readHistory:async()=>[a,b,c,later]})).number,'AV-000004');
  assert.equal((await readCreditNoteDocument(pool,admin,a.operationId,deps)).number,'AV-000002');
  const rows=(await db.query<{number:string}>('SELECT number::text AS number FROM credit_note_number ORDER BY number')).rows.map(r=>r.number);assert.deepEqual(rows,['1','2','3','4']);
  await assert.rejects(db.query("UPDATE credit_note_number SET number=99"),/ni être modifié ni supprimé/);
  await assert.rejects(db.query("DELETE FROM credit_note_number"),/ni être modifié ni supprimé/);
 }finally{await db.close();}
});

test('document d’avoir : vente détaillée, préétablie sans détail, projet tant que non validé',async()=>{
 const {db,pool,note}=await setup();
 try{
  const sale=await note('sale','2026-01-02T10:00:00Z'),pre=await note('preinvoice','2026-01-02T11:00:00Z');
  const deps={env,readHistory:async()=>[sale,pre]};
  const d=await readCreditNoteDocument(pool,admin,sale.operationId,deps);
  assert.equal(d.validated,false);assert.equal(d.number,'AV-000001');assert.equal(d.issuedDay,'2026-01-02');
  assert.deepEqual(d.seller,{name:'Société Test',taxId:'1234567/A/M/000',address:'1 rue du Test, Tunis',phone:'20356494'});
  assert.deepEqual(d.client,{name:'Client SARL',taxId:'7654321/B/A/000',address:'2 avenue du Client'});
  assert.deepEqual(d.origin,{kind:'sale',invoiceId:sale.invoiceId,day:'2026-01-01',version:1});
  assert.deepEqual(d.lines,[{name:'Produit',code:'X',quantity:5,unitPrice:50000,discountRate:0,vatRate:1900,net:250000}]);
  assert.deepEqual(d.vatByRate,[{rate:1900,base:250000,vat:47500}]);assert.deepEqual(d.totals,{ht:250000,vat:47500,total:297500});
  assert.deepEqual(d.treatment,{refund:100000,credit:0,choice:'refund'});
  const p=await readCreditNoteDocument(pool,admin,pre.operationId,deps);
  assert.equal(p.lines,null);assert.equal(p.vatByRate,null);assert.deepEqual(p.totals,{ht:null,vat:null,total:500000});assert.deepEqual(p.treatment,{refund:0,credit:200000,choice:'credit'});
  assert.equal((await readCreditNoteDocument(pool,admin,sale.operationId,{...deps,env:{...env,SLS_CREDIT_DOCUMENT_VALIDATED:'OUI_VALIDE_PAR_LE_COMPTABLE'}})).validated,true);
  assert.equal((await readCreditNoteDocument(pool,admin,sale.operationId,{...deps,env:{...env,SLS_CREDIT_DOCUMENT_VALIDATED:'oui'}})).validated,false);
 }finally{await db.close();}
});

test('document d’avoir : vendeur absent, détail incohérent, avoir inconnu et accès refusés',async()=>{
 const {db,pool,owner,other,note}=await setup();
 try{
  const sale=await note('sale','2026-01-02T10:00:00Z'),wrong=await note('sale','2026-01-02T11:00:00Z',{invoiceTotal:1});
  const deps={env,readHistory:async()=>[sale,wrong]};
  const as=(who:{token:string})=>({kind:'commercial' as const,secret,token:who.token});
  await rejects(readCreditNoteDocument(pool,admin,sale.operationId,{...deps,env:{SLS_SELLER_NAME:'X'}}),JournalConflict,/Identité du vendeur/);
  await rejects(readCreditNoteDocument(pool,admin,wrong.operationId,deps),JournalConflict,/ne correspond pas/);
  await rejects(readCreditNoteDocument(pool,admin,randomUUID(),deps),JournalConflict,/introuvable/);
  await rejects(readCreditNoteDocument(pool,as(other),sale.operationId,deps),JournalConflict,/propriétaire/);
  await rejects(readCreditNoteDocument(pool,{kind:'commercial',secret,token:'faux'},sale.operationId,deps),JournalAuthenticationError);
  assert.equal((await readCreditNoteDocument(pool,as(owner),sale.operationId,deps)).number,'AV-000001');
  assert.equal(formatCreditNoteNumber(12),'AV-000012');assert.throws(()=>formatCreditNoteNumber(0));
  assert.equal(readSellerIdentity({}),null);assert.equal(isCreditDocumentValidated({}),false);
 }finally{await db.close();}
});

test('numéro d’avoir : la remise à zéro des opérations de test vide aussi les numéros',async()=>{
 const {resetTestOperations}=await import('../../../apps/api/src/reset-test-operations.js');
 const {db,pool,note}=await setup();
 try{
  const a=await note('sale','2026-01-02T10:00:00Z');
  await readCreditNoteDocument(pool,admin,a.operationId,{env,readHistory:async()=>[a]});
  assert.equal((await db.query<{n:number}>('SELECT count(*)::int AS n FROM credit_note_number')).rows[0].n,1);
  await resetTestOperations(pool);
  assert.equal((await db.query<{n:number}>('SELECT count(*)::int AS n FROM credit_note_number')).rows[0].n,0);
 }finally{await db.close();}
});

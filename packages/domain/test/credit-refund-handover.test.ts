import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import type {Pool} from 'pg';
import {schemaSql} from '../../../apps/api/src/schema.js';
import {saveCommercial,setCommercialCredentials} from '../../../apps/api/src/commercials.js';
import {loginCommercial} from '../../../apps/api/src/commercial-session.js';
import {recordCreditRefundHandover,listCreditRefundHandovers} from '../../../apps/api/src/credit-refund-handover.js';
import {JournalConflict,JournalAuthenticationError} from '../../../apps/api/src/journal-store.js';

const secret='secret fictif assez long pour les tests',now=()=>new Date('2026-01-02T12:00:00.000Z');
async function setup(){
 const db=new PGlite();await db.exec(schemaSql);await db.query("UPDATE tour_sync_mode SET mode='identified' WHERE id=1");
 const conn={query:(sql:string,params?:unknown[])=>sql.startsWith('SELECT pg_advisory_xact_lock')?Promise.resolve({rows:[]}):db.query(sql,params),release:()=>{}};
 const pool={connect:async()=>conn,query:conn.query} as unknown as Pool;
 const login=async(name:string,id:string)=>{const c=await saveCommercial(pool,'admin',{name,active:true});await setCommercialCredentials(pool,'admin',c.id,{login:id,password:'mot de passe fictif'});const s=await loginCommercial(pool,secret,{login:id,password:'mot de passe fictif'});assert.ok(s);return {id:c.id,token:s.token};};
 const owner=await login('Propriétaire','owner.test'),other=await login('Autre','other.test');
 const clientId=randomUUID();await db.query("INSERT INTO clients(id,name) VALUES($1,'Client')",[clientId]);
 const note=async(refund:number,actor:{id:string;role:'commercial'|'admin'},assigned:string|null=null)=>{
  const operationId=randomUUID();await db.query('INSERT INTO credit_note_prototype_operation_ids(operation_id) VALUES($1)',[operationId]);
  return {operationId,clientId,ownerId:owner.id,recordedAt:'2026-01-01T10:00:00.000Z',refund,actor,cashAssignment:assigned===null?null:{commercialId:assigned}};
 };
 return {db,pool,owner,other,clientId,note};
}
const body=(noteOperationId:string,over:Record<string,unknown>={})=>({requestId:randomUUID(),noteOperationId,amount:300000,handedAt:'2026-01-01T15:00:00.000Z',proofKind:'signature',proofReference:'Reçu signé n° 12',...over});
const rejects=(p:Promise<unknown>,kind:typeof JournalConflict|typeof JournalAuthenticationError|typeof Error,re?:RegExp)=>assert.rejects(p,(e:unknown)=>e instanceof kind&&(!re||re.test((e as Error).message)));

test('remise du remboursement : enregistrement unique, idempotent et définitif',async()=>{
 const {db,pool,note,clientId}=await setup();
 try{
  const n=await note(300000,{id:randomUUID(),role:'commercial'}),readHistory=async()=>[n];
  const admin={kind:'admin' as const,actorId:'admin'},input=body(n.operationId);
  const first=await recordCreditRefundHandover(pool,input,admin,{now,readHistory});
  assert.equal(first.status,'received');assert.equal(first.beneficiaryClientId,clientId);
  const again=await recordCreditRefundHandover(pool,input,admin,{now,readHistory});assert.equal(again.status,'duplicate');
  await rejects(recordCreditRefundHandover(pool,body(n.operationId),admin,{now,readHistory}),JournalConflict,/déjà enregistrée/);
  await rejects(recordCreditRefundHandover(pool,{...input,proofReference:'autre pièce'},admin,{now,readHistory}),JournalConflict,/déjà enregistrée/);
  assert.equal((await db.query<{n:number}>('SELECT count(*)::int AS n FROM credit_refund_handover')).rows[0].n,1);
  await assert.rejects(db.query("UPDATE credit_refund_handover SET amount=1"),/ni être modifiée ni supprimée/);
  await assert.rejects(db.query("DELETE FROM credit_refund_handover"),/ni être modifiée ni supprimée/);
 }finally{await db.close();}
});

test('remise du remboursement : montant, date, avoir et justificatif contrôlés',async()=>{
 const {db,pool,note}=await setup();
 try{
  const n=await note(300000,{id:randomUUID(),role:'commercial'}),zero=await note(0,{id:randomUUID(),role:'commercial'}),admin={kind:'admin' as const,actorId:'admin'};
  const deps={now,readHistory:async()=>[n,zero]};
  await rejects(recordCreditRefundHandover(pool,body(n.operationId,{amount:299999}),admin,deps),JournalConflict,/égal au remboursement/);
  await rejects(recordCreditRefundHandover(pool,body(n.operationId,{handedAt:'2026-01-03T00:00:00.000Z'}),admin,deps),JournalConflict,/futur/);
  await rejects(recordCreditRefundHandover(pool,body(n.operationId,{handedAt:'2026-01-01T09:00:00.000Z'}),admin,deps),JournalConflict,/précéder/);
  await rejects(recordCreditRefundHandover(pool,body(zero.operationId,{amount:1}),admin,deps),JournalConflict,/aucun remboursement/);
  await rejects(recordCreditRefundHandover(pool,body(randomUUID()),admin,deps),JournalConflict,/introuvable/);
  await rejects(recordCreditRefundHandover(pool,body(n.operationId,{proofReference:'   '}),admin,deps),Error);
  await rejects(recordCreditRefundHandover(pool,body(n.operationId,{proofKind:'oral'}),admin,deps),Error);
  await rejects(recordCreditRefundHandover(pool,{...body(n.operationId),extra:1},admin,deps),Error);
  assert.equal((await db.query<{n:number}>('SELECT count(*)::int AS n FROM credit_refund_handover')).rows[0].n,0);
 }finally{await db.close();}
});

test('remise du remboursement : seul le commercial concerné ou l’administrateur peut la confirmer',async()=>{
 const {db,pool,owner,other,note}=await setup();
 try{
  const mine=await note(300000,{id:owner.id,role:'commercial'}),adminNote=await note(300000,{id:'admin',role:'admin'},owner.id),unassigned=await note(300000,{id:'admin',role:'admin'});
  const deps={now,readHistory:async()=>[mine,adminNote,unassigned]};
  const as=(who:{token:string})=>({kind:'commercial' as const,secret,token:who.token});
  await rejects(recordCreditRefundHandover(pool,body(mine.operationId),as(other),deps),JournalConflict,/commercial concerné/);
  await rejects(recordCreditRefundHandover(pool,body(unassigned.operationId),as(owner),deps),JournalConflict,/commercial concerné/);
  await rejects(recordCreditRefundHandover(pool,body(mine.operationId),{kind:'commercial',secret,token:'faux'},deps),JournalAuthenticationError);
  assert.equal((await recordCreditRefundHandover(pool,body(mine.operationId),as(owner),deps)).status,'received');
  assert.equal((await recordCreditRefundHandover(pool,body(adminNote.operationId),as(owner),deps)).status,'received');
  assert.equal((await recordCreditRefundHandover(pool,body(unassigned.operationId),{kind:'admin',actorId:'admin'},deps)).status,'received');
  const rows=(await db.query('SELECT recorded_by_kind,count(*)::int AS n FROM credit_refund_handover GROUP BY 1 ORDER BY 1')).rows;
  assert.deepEqual(rows,[{recorded_by_kind:'admin',n:1},{recorded_by_kind:'commercial',n:2}]);
 }finally{await db.close();}
});

test('remise du remboursement : la remise à zéro des opérations de test la vide malgré le verrou',async()=>{
 const {resetTestOperations}=await import('../../../apps/api/src/reset-test-operations.js');
 const {db,pool,note}=await setup();
 try{
  const n=await note(300000,{id:randomUUID(),role:'commercial'});
  await recordCreditRefundHandover(pool,body(n.operationId),{kind:'admin',actorId:'admin'},{now,readHistory:async()=>[n]});
  assert.equal((await db.query<{n:number}>('SELECT count(*)::int AS n FROM credit_refund_handover')).rows[0].n,1);
  await resetTestOperations(pool);
  assert.equal((await db.query<{n:number}>('SELECT count(*)::int AS n FROM credit_refund_handover')).rows[0].n,0);
  assert.equal((await db.query<{n:number}>('SELECT count(*)::int AS n FROM credit_note_prototype_operation_ids')).rows[0].n,0);
 }finally{await db.close();}
});

test('remise du remboursement : la liste ne montre que les remises que l’appelant peut confirmer',async()=>{
 const {db,pool,owner,other,note}=await setup();
 try{
  const mine=await note(300000,{id:owner.id,role:'commercial'}),theirs=await note(150000,{id:other.id,role:'commercial'});
  theirs.ownerId=other.id;
  const deps={now,readHistory:async()=>[mine,theirs]},admin={kind:'admin' as const,actorId:'admin'};
  const as=(who:{token:string})=>({kind:'commercial' as const,secret,token:who.token});
  assert.deepEqual((await listCreditRefundHandovers(pool,as(owner),deps)).handovers,[]);
  await recordCreditRefundHandover(pool,body(mine.operationId),as(owner),deps);
  await recordCreditRefundHandover(pool,body(theirs.operationId,{amount:150000,proofKind:'recu_papier'}),admin,deps);
  const mineOnly=(await listCreditRefundHandovers(pool,as(owner),deps)).handovers;
  assert.equal(mineOnly.length,1);assert.equal(mineOnly[0].noteOperationId,mine.operationId);assert.equal(mineOnly[0].amount,300000);assert.equal(mineOnly[0].proofKind,'signature');assert.equal(mineOnly[0].handedAt,'2026-01-01T15:00:00.000Z');
  assert.deepEqual((await listCreditRefundHandovers(pool,as(other),deps)).handovers.map(h=>h.noteOperationId),[theirs.operationId]);
  assert.equal((await listCreditRefundHandovers(pool,admin,deps)).handovers.length,2);
  await rejects(listCreditRefundHandovers(pool,{kind:'commercial',secret,token:'faux'},deps),JournalAuthenticationError);
 }finally{await db.close();}
});

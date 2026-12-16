import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {schemaSql} from '../../../apps/api/src/schema.js';
import {checkCreditPilot} from '../../../apps/api/src/credit-pilot-check.js';
const ack='J_ACCEPTE_UN_PILOTE_AVOIRS';
test('contrôle avant pilote : base prête, puis chaque défaut est signalé',async()=>{
 const db=new PGlite();
 try{
  await db.exec(schemaSql);
  const id=randomUUID();
  await db.query("INSERT INTO commercials(id,name,active) VALUES($1,'Pilote',true)",[id]);
  await db.query("INSERT INTO commercial_credentials(commercial_id,login,password_hash) VALUES($1,'pilote','x')",[id]);
  await db.query("UPDATE tour_sync_mode SET mode='identified' WHERE id=1");
  const env={SLS_V5_PILOT_COMMERCIAL_ID:id,SLS_V5_PILOT_ACK:ack,SLS_SELLER_NAME:'Société',SLS_SELLER_TAX_ID:'123'};
  const by=(checks:{id:string;status:string}[])=>Object.fromEntries(checks.map(c=>[c.id,c.status]));
  const ready=by(await checkCreditPilot(db,env));
  assert.deepEqual(ready,{configuration:'ok',commercial:'ok',mode:'ok',migration:'ok',vendeur:'ok',validation:'warn',https:'warn',avoirs:'ok'});
  assert.equal(by(await checkCreditPilot(db,{...env,SLS_CREDIT_DOCUMENT_VALIDATED:'OUI_VALIDE_PAR_LE_COMPTABLE'})).validation,'ok');
  assert.equal(by(await checkCreditPilot(db,{})).configuration,'ko');
  assert.equal(by(await checkCreditPilot(db,{SLS_V5_TEST_ONLY:'DONNEES_FICTIVES_ISOLEES'})).configuration,'ko');
  assert.equal(by(await checkCreditPilot(db,{...env,SLS_V5_PILOT_ACK:'oui'})).configuration,'ko');
  assert.equal(by(await checkCreditPilot(db,{...env,SLS_V5_PILOT_COMMERCIAL_ID:randomUUID()})).commercial,'ko');
  assert.equal(by(await checkCreditPilot(db,{...env,SLS_SELLER_TAX_ID:''})).vendeur,'warn');
  await db.query("UPDATE commercials SET active=false WHERE id=$1",[id]);assert.equal(by(await checkCreditPilot(db,env)).commercial,'ko');
  await db.query("UPDATE commercials SET active=true WHERE id=$1",[id]);await db.query("DELETE FROM commercial_credentials");assert.equal(by(await checkCreditPilot(db,env)).commercial,'ko');
  await db.query("UPDATE tour_sync_mode SET mode='legacy' WHERE id=1");assert.equal(by(await checkCreditPilot(db,env)).mode,'ko');
  const op=randomUUID();await db.query('INSERT INTO credit_note_prototype_operation_ids VALUES($1)',[op]);await db.query("INSERT INTO credit_note_prototype_events(operation_id,invoice_id,event) VALUES($1,$2,'{}')",[op,randomUUID()]);
  assert.equal(by(await checkCreditPilot(db,env)).avoirs,'warn');
  await db.exec('DROP TABLE credit_note_number');const broken=await checkCreditPilot(db,env);assert.equal(by(broken).migration,'ko');assert.ok(broken.find(c=>c.id==='migration')!.detail.includes('credit_note_number'));assert.ok(!broken.some(c=>c.id==='avoirs'));
 }finally{await db.close();}
});

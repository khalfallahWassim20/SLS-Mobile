import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {schemaSql} from '../src/schema.js';
import {saveCommercial,setCommercialCredentials} from '../src/commercials.js';
import {loginCommercial} from '../src/commercial-session.js';
import {storeTourExpense} from '../src/tour-expenses.js';
import {storeExpenseRevision} from '../src/tour-expense-revisions.js';
import {storeExpenseCancellation} from '../src/tour-expense-cancellations.js';
import {readExpenseSnapshot} from '../src/tour-expense-snapshot.js';
import {requestTourTransition} from '../src/tour-closure-store.js';
import {readIdentifiedJournalDay} from '../src/identified-journal-day.js';

const tunisDay=(iso:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Tunis',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(iso));

test('PostgreSQL : dépense et clôture concurrentes, reprise sans doublon',async()=>{
 const url=process.env.DATABASE_URL;if(!url)throw Error('DATABASE_URL manquante');
 const root=new pg.Pool({connectionString:url}),schema='sls_expense_'+randomUUID().replaceAll('-','');let pool:pg.Pool|undefined;
 try{
  await root.query(`CREATE SCHEMA "${schema}"`);pool=new pg.Pool({connectionString:url,options:`-c search_path=${schema}`});await pool.query(schemaSql);await pool.query("UPDATE tour_sync_mode SET mode='identified' WHERE id=1");
  const person=await saveCommercial(pool,'admin',{name:'Commercial fictif',active:true});await setCommercialCredentials(pool,'admin',person.id,{login:'expense.pg',password:'mot de passe fictif'});
  const secret='secret fictif assez long pour les tests',session=await loginCommercial(pool,secret,{login:'expense.pg',password:'mot de passe fictif'});assert.ok(session);
  const op={operationId:randomUUID(),createdAt:'2026-11-08T10:00:00.000Z',description:'Carburant',amount:25350},credentials={token:session.token,secret,enforceMode:true};
  // Une correction ou annulation est soumise aux clôtures du jour d'origine
  // et du jour d'enregistrement : un mouvement interjour ne contourne aucun gel.
  const crossDayRevisionOriginal={operationId:randomUUID(),createdAt:'2026-11-05T21:30:00.000Z',description:'Frais interjour',amount:10000},revisionAt='2026-11-06T00:30:00.000Z';
  assert.equal(tunisDay(crossDayRevisionOriginal.createdAt),'2026-11-05');assert.equal(tunisDay(revisionAt),'2026-11-06');
  assert.equal(await storeTourExpense(pool,crossDayRevisionOriginal,credentials),'received');
  await requestTourTransition(pool,{requestId:randomUUID(),day:'2026-11-06',expectedVersion:0},{kind:'commercial',token:session.token,secret},true);
  await assert.rejects(storeExpenseRevision(pool,{operationId:randomUUID(),expenseId:crossDayRevisionOriginal.operationId,version:2,recordedAt:revisionAt,previousDescription:crossDayRevisionOriginal.description,previousAmount:crossDayRevisionOriginal.amount,description:'Frais corrigés',amount:11000},credentials),/clôturé/);
  assert.equal(Number((await pool.query('SELECT count(*) n FROM identified_tour_expense_revisions WHERE expense_id=$1',[crossDayRevisionOriginal.operationId])).rows[0].n),0);
  const crossDayCancellationOriginal={operationId:randomUUID(),createdAt:'2026-11-04T10:00:00.000Z',description:'Achat fictif',amount:5000},cancellationAt='2026-11-05T10:00:00.000Z';
  assert.equal(tunisDay(crossDayCancellationOriginal.createdAt),'2026-11-04');assert.equal(tunisDay(cancellationAt),'2026-11-05');
  assert.equal(await storeTourExpense(pool,crossDayCancellationOriginal,credentials),'received');
  await requestTourTransition(pool,{requestId:randomUUID(),day:'2026-11-05',expectedVersion:0},{kind:'commercial',token:session.token,secret},true);
  await assert.rejects(storeExpenseCancellation(pool,{operationId:randomUUID(),expenseId:crossDayCancellationOriginal.operationId,version:1,recordedAt:cancellationAt,description:crossDayCancellationOriginal.description,amount:crossDayCancellationOriginal.amount,reason:'Essai interjour'},credentials),/clôturé/);
  assert.equal(Number((await pool.query('SELECT count(*) n FROM identified_tour_expense_cancellations WHERE expense_id=$1',[crossDayCancellationOriginal.operationId])).rows[0].n),0);
  const closedOriginCancellation={operationId:randomUUID(),createdAt:'2026-11-02T10:00:00.000Z',description:'Frais jour clôturé',amount:7000},laterCancellationAt='2026-11-03T10:00:00.000Z';
  assert.equal(tunisDay(closedOriginCancellation.createdAt),'2026-11-02');assert.equal(tunisDay(laterCancellationAt),'2026-11-03');
  assert.equal(await storeTourExpense(pool,closedOriginCancellation,credentials),'received');
  await requestTourTransition(pool,{requestId:randomUUID(),day:'2026-11-02',expectedVersion:0},{kind:'commercial',token:session.token,secret},true);
  await assert.rejects(storeExpenseCancellation(pool,{operationId:randomUUID(),expenseId:closedOriginCancellation.operationId,version:1,recordedAt:laterCancellationAt,description:closedOriginCancellation.description,amount:closedOriginCancellation.amount,reason:'Jour d’origine clôturé'},credentials),/clôturé/);
  assert.equal(Number((await pool.query('SELECT count(*) n FROM identified_tour_expense_cancellations WHERE expense_id=$1',[closedOriginCancellation.operationId])).rows[0].n),0);
  const original={...op,operationId:randomUUID(),createdAt:'2026-11-07T10:00:00.000Z'};assert.equal(await storeTourExpense(pool,original,credentials),'received');
  const first={operationId:randomUUID(),expenseId:original.operationId,version:2,recordedAt:'2026-11-07T11:00:00.000Z',previousDescription:'Carburant',previousAmount:25350,description:'Carburant corrigé',amount:30000};
  const second={...first,operationId:randomUUID(),amount:35000};
  const attempts=await Promise.allSettled([storeExpenseRevision(pool,first,credentials),storeExpenseRevision(pool,second,credentials)]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);assert.equal(attempts.filter(x=>x.status==='rejected').length,1);
  const accepted=attempts[0].status==='fulfilled'?first:second;assert.equal(await storeExpenseRevision(pool,accepted,credentials),'duplicate');
  const corrected=await readIdentifiedJournalDay(pool,person.id,'2026-11-07',true);assert.equal(corrected.expenseTotal,accepted.amount);assert.equal(corrected.expenseHistory.length,1);assert.equal(corrected.expenseHistory[0].previousAmount,25350);
  await requestTourTransition(pool,{requestId:randomUUID(),day:'2026-11-07',expectedVersion:0},{kind:'commercial',token:session.token,secret},true);
  const historical={operationId:randomUUID(),expenseId:original.operationId,version:3,recordedAt:'2026-11-09T11:00:00.000Z',previousDescription:accepted.description,previousAmount:accepted.amount,description:'Frais corrigés',amount:40000};
  await assert.rejects(storeExpenseRevision(pool,historical,credentials),/clôturé/);
  await requestTourTransition(pool,{requestId:randomUUID(),day:'2026-11-07',expectedVersion:1},{kind:'admin',actorId:'admin',commercialId:person.id},true);
  assert.equal(await storeExpenseRevision(pool,historical,credentials),'received');assert.equal(await storeExpenseRevision(pool,historical,credentials),'duplicate');
  const afterReopen=await readIdentifiedJournalDay(pool,person.id,'2026-11-07',true);assert.equal(afterReopen.expenseTotal,40000);assert.equal(afterReopen.expenseHistory.length,2);
  const cancel={operationId:randomUUID(),expenseId:original.operationId,version:3,recordedAt:'2026-11-09T12:00:00.000Z',description:historical.description,amount:40000,reason:'Doublon'};
  const concurrentRevision={operationId:randomUUID(),expenseId:original.operationId,version:4,recordedAt:'2026-11-09T12:00:00.000Z',previousDescription:historical.description,previousAmount:40000,description:'Encore corrigé',amount:41000};
  const racing=await Promise.allSettled([storeExpenseCancellation(pool,cancel,credentials),storeExpenseRevision(pool,concurrentRevision,credentials)]);
  assert.equal(racing.filter(x=>x.status==='fulfilled').length,1);assert.equal(racing.filter(x=>x.status==='rejected').length,1);
  let acceptedCancellation=cancel;
  if(racing[0].status==='fulfilled'){const j=await readIdentifiedJournalDay(pool,person.id,'2026-11-07',true);assert.equal(j.expenseTotal,0);assert.equal(j.expenseCancellations.length,1);}
  else {acceptedCancellation={...cancel,operationId:randomUUID(),version:4,description:concurrentRevision.description,amount:41000};assert.equal(await storeExpenseCancellation(pool,acceptedCancellation,credentials),'received');const j=await readIdentifiedJournalDay(pool,person.id,'2026-11-07',true);assert.equal(j.expenseTotal,0);assert.equal(j.expenseCancellations.length,1);}
  assert.equal(await storeExpenseCancellation(pool,acceptedCancellation,credentials),'duplicate');
  await assert.rejects(storeExpenseCancellation(pool,{...acceptedCancellation,reason:'Motif modifié'},credentials),/Identifiant d’annulation déjà utilisé/);
  assert.equal(Number((await pool.query('SELECT count(*) n FROM identified_tour_expenses WHERE operation_id=$1',[original.operationId])).rows[0].n),1);
  const snapshot=await readExpenseSnapshot(pool,'2026-11-07',credentials);assert.equal(snapshot.commercialId,person.id);assert.equal(snapshot.expenses.length,1);assert.equal(snapshot.expenses[0].operationId,original.operationId);assert.ok(snapshot.expenses[0].cancellation);assert.equal(snapshot.expenses[0].cancellation.reason,'Doublon');
  await assert.rejects(readExpenseSnapshot(pool,'2026-11-07',{...credentials,token:'incorrect'}),/Session invalide/);
  const [write,close]=await Promise.allSettled([storeTourExpense(pool,op,credentials),requestTourTransition(pool,{requestId:randomUUID(),day:'2026-11-08',expectedVersion:0},{kind:'commercial',token:session.token,secret},true)]);
  assert.equal(close.status,'fulfilled');const n=Number((await pool.query("SELECT count(*) AS n FROM identified_tour_expenses WHERE journal_date='2026-11-08'")).rows[0].n);
  if(write.status==='fulfilled'){assert.equal(write.value,'received');assert.equal(n,1);assert.equal(await storeTourExpense(pool,op,credentials),'duplicate');}else{assert.match(String(write.reason),/clôturé/);assert.equal(n,0);}
  const journal=await readIdentifiedJournalDay(pool,person.id,'2026-11-08',true);assert.equal(journal.expenseTotal,n?25350:0);assert.equal(journal.totalCollected,0);
  await assert.rejects(storeTourExpense(pool,{...op,operationId:randomUUID()},credentials),/clôturé/);
 }finally{if(pool)await pool.end();await root.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await root.end();}
});

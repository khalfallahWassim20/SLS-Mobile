import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditRefundHandovers,type RefundNoteRecord,type RefundHandoverRecord} from '../src/credit-note-audit.ts';
const note=(n:number,refund:number):RefundNoteRecord=>({operationId:`bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12,'0')}`,clientId:'cccccccc-cccc-4ccc-8ccc-000000000001',recordedAt:'2026-01-01T10:00:00.000Z',refund});
const handover=(n:RefundNoteRecord,over:Partial<RefundHandoverRecord>={}):RefundHandoverRecord=>({noteOperationId:n.operationId,beneficiaryClientId:n.clientId,amount:String(n.refund),handedAt:'2026-01-01T15:00:00.000Z',...over});
test('remises : un remboursement sans remise est « à confirmer », pas une anomalie',()=>{
 const a=note(1,300000),b=note(2,50000),c=note(3,0);
 const r=auditRefundHandovers([a,b,c],[handover(a)]);
 assert.deepEqual(r.issues,[]);assert.deepEqual(r.pending.map(n=>n.operationId),[b.operationId]);assert.equal(r.pendingTotal,50000);assert.equal(r.checked,1);
});
test('remises : montant, bénéficiaire, date, doublon et avoir inconnu sont signalés',()=>{
 const a=note(1,300000),zero=note(2,0),codes=(notes:RefundNoteRecord[],h:RefundHandoverRecord[])=>auditRefundHandovers(notes,h).issues.map(i=>i.code);
 assert.ok(codes([a],[handover(a,{amount:'299999'})]).includes('HANDOVER_AMOUNT_MISMATCH'));
 assert.ok(codes([a],[handover(a,{beneficiaryClientId:'autre'})]).includes('HANDOVER_BENEFICIARY_MISMATCH'));
 assert.ok(codes([a],[handover(a,{handedAt:'2026-01-01T09:00:00.000Z'})]).includes('HANDOVER_BEFORE_NOTE'));
 assert.ok(codes([a],[handover(a),handover(a)]).includes('HANDOVER_DUPLICATED'));
 assert.ok(codes([a],[handover(note(9,1))]).includes('HANDOVER_WITHOUT_NOTE'));
 assert.ok(codes([zero],[handover(zero,{amount:'1'})]).includes('HANDOVER_WITHOUT_REFUND'));
});

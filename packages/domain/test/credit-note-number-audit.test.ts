import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditCreditNoteNumbers} from '../src/credit-note-audit.ts';
const ids=['a','b','c'],num=(noteOperationId:string,number:string|number)=>({noteOperationId,number});
test('numéros d’avoir : série continue, avoirs non numérotés simplement listés',()=>{
 assert.deepEqual(auditCreditNoteNumbers(ids,[num('a','1'),num('b',2)]),{numbered:2,unnumbered:['c'],issues:[]});
 assert.deepEqual(auditCreditNoteNumbers([],[]),{numbered:0,unnumbered:[],issues:[]});
});
test('numéros d’avoir : trou, doublon, numéro invalide et avoir inconnu sont signalés',()=>{
 const codes=(n:{noteOperationId:string;number:string|number}[])=>auditCreditNoteNumbers(ids,n).issues.map(i=>i.code);
 assert.ok(codes([num('a',1),num('c',3)]).includes('NUMBER_GAP'));
 assert.ok(codes([num('a',2),num('b',3)]).includes('NUMBER_GAP'));
 assert.ok(codes([num('a',1),num('b',1)]).includes('NUMBER_DUPLICATED'));
 assert.ok(codes([num('a',1),num('a',2)]).includes('NUMBER_DUPLICATED'));
 assert.ok(codes([num('a',0)]).includes('NUMBER_INVALID'));assert.ok(codes([num('a','x')]).includes('NUMBER_INVALID'));
 assert.ok(codes([num('zzz',1)]).includes('NUMBER_WITHOUT_NOTE'));
});

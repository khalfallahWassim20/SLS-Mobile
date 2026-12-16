import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCreditNoteDocument,creditNoteDocumentHtml,shareCreditNoteDocument,escapeHtml,type CreditNoteDocument} from '../../../apps/mobile/credit-note-document.js';
const sale=():CreditNoteDocument=>({version:1,validated:false,number:'AV-000001',operationId:'bbbbbbbb-bbbb-4bbb-8bbb-000000000001',issuedDay:'2026-01-02',
 seller:{name:'Société Test',taxId:'1234567/A/M/000',address:'1 rue du Test, Tunis',phone:'20356494'},client:{name:'Client <b>SARL</b> & Fils',taxId:'7654321/B/A/000',address:'2 avenue'},
 origin:{kind:'sale',invoiceId:'cccccccc-cccc-4ccc-8ccc-000000000001',day:'2026-01-01',version:1},reason:'Annulation intégrale de la facture',
 lines:[{name:'Produit "A"',code:'X',quantity:5,unitPrice:50000,discountRate:0,vatRate:1900,net:250000}],vatByRate:[{rate:1900,base:250000,vat:47500}],totals:{ht:250000,vat:47500,total:297500},treatment:{refund:100000,credit:0,choice:'refund'}});
const pre=():CreditNoteDocument=>({...sale(),lines:null,vatByRate:null,totals:{ht:null,vat:null,total:500000},origin:{...sale().origin,kind:'preinvoice'},treatment:{refund:0,credit:200000,choice:'credit'}});
test('document d’avoir : la réponse du serveur est validée strictement',()=>{
 assert.deepEqual(parseCreditNoteDocument(sale()),sale());assert.deepEqual(parseCreditNoteDocument(pre()),pre());
 const bad=(mutate:(d:any)=>void)=>{const d:any=sale();mutate(d);assert.throws(()=>parseCreditNoteDocument(d),/invalide/);};
 bad(d=>{d.number='X-1';});bad(d=>{d.operationId='x';});bad(d=>{d.issuedDay='2026-13-40';});bad(d=>{d.validated='oui';});bad(d=>{d.seller.name='';});
 bad(d=>{d.totals.total=1;});bad(d=>{d.totals.vat=1;});bad(d=>{d.vatByRate[0].base=1;});bad(d=>{d.lines=[];});bad(d=>{d.lines[0].quantity=0;});bad(d=>{d.treatment.refund=999999999;});
 bad(d=>{d.treatment.choice='autre';});bad(d=>{d.origin.kind='x';});bad(d=>{d.lines=null;});
 assert.throws(()=>parseCreditNoteDocument(null),/invalide/);assert.throws(()=>parseCreditNoteDocument({...pre(),totals:{ht:1,vat:null,total:500000}}),/invalide/);
});
test('document d’avoir : HTML échappé, projet signalé, détail et montants affichés',()=>{
 const html=creditNoteDocumentHtml(sale());
 assert.ok(html.includes('AVOIR N° AV-000001'));assert.ok(html.includes('PROJET — document non validé'));
 assert.ok(!html.includes('<b>SARL</b>'));assert.ok(html.includes('Client &lt;b&gt;SARL&lt;/b&gt; &amp; Fils'));assert.ok(html.includes('Produit &quot;A&quot;'));
 assert.ok(html.includes('1234567/A/M/000'));assert.ok(html.includes('2026-01-01'));assert.ok(html.includes('250,000 DT'));assert.ok(html.includes('47,500 DT'));assert.ok(html.includes('297,500 DT'));assert.ok(html.includes('19 %'));
 assert.ok(html.includes('Remboursement au client : 100,000 DT'));
 const validated=creditNoteDocumentHtml({...sale(),validated:true});assert.ok(!validated.includes('PROJET'));
 const p=creditNoteDocumentHtml(pre());assert.ok(p.includes('facture préétablie du système principal'));assert.ok(p.includes('Crédit conservé au nom du client : 200,000 DT'));assert.ok(p.includes('500,000 DT'));
 assert.equal(escapeHtml(`<a href="x">'&'</a>`),'&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});
test('document d’avoir : le partage valide avant d’écrire et produit un PDF',async()=>{
 const calls:string[]=[];
 const io=(over:Record<string,unknown>={})=>({cacheDirectory:'file:///cache/',available:async()=>true,print:async(h:string)=>{calls.push('print');assert.ok(h.includes('AV-000001'));return {base64:'UERG'};},write:async(u:string,d:string,enc:'base64')=>{calls.push(`write:${u}:${d}:${enc}`);},share:async(u:string,o:{mimeType:string;dialogTitle:string;UTI:string})=>{calls.push(`share:${u}:${o.mimeType}:${o.dialogTitle}`);},now:()=>1700000000000,...over});
 assert.equal(await shareCreditNoteDocument(sale(),io()),'file:///cache/AV-000001-1700000000000.pdf');
 assert.deepEqual(calls,['print','write:file:///cache/AV-000001-1700000000000.pdf:UERG:base64','share:file:///cache/AV-000001-1700000000000.pdf:application/pdf:Avoir AV-000001']);
 calls.length=0;
 await assert.rejects(shareCreditNoteDocument({...sale(),number:'AV-1'},io()),/invalide/);
 await assert.rejects(shareCreditNoteDocument(sale(),io({available:async()=>false})),/partage de fichiers/);
 await assert.rejects(shareCreditNoteDocument(sale(),io({cacheDirectory:null})),/Stockage/);
 await assert.rejects(shareCreditNoteDocument(sale(),io({print:async()=>({})})),/vide/);
 await assert.rejects(shareCreditNoteDocument(sale(),io({now:()=>-1})),/Date d’export/);
 assert.deepEqual(calls,[]);
});

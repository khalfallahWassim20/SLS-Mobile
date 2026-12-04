import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCreditNoteDocumentClient} from '../../../apps/mobile/credit-note-document-client.js';
const op='bbbbbbbb-bbbb-4bbb-8bbb-000000000001';
const session={id:'11111111-1111-4111-8111-111111111111',name:'Commercial',serverOrigin:'https://sls.example.test',token:'jeton',expiresAt:new Date(Date.now()+60000).toISOString()};
const doc=()=>({version:1,validated:false,number:'AV-000001',operationId:op,issuedDay:'2026-01-02',seller:{name:'S',taxId:'1',address:'',phone:''},client:{name:'C',taxId:'',address:''},
 origin:{kind:'preinvoice',invoiceId:'cccccccc-cccc-4ccc-8ccc-000000000001',day:'2026-01-01',version:1},reason:'Annulation intégrale de la facture',lines:null,vatByRate:null,totals:{ht:null,vat:null,total:500000},treatment:{refund:0,credit:200000,choice:'credit'}});
const reply=(status:number,body:unknown,seen:{url:string;headers:Record<string,string>}[]=[])=>async(url:string,options:{method:'GET';headers:Record<string,string>})=>{seen.push({url,headers:options.headers});return {ok:status>=200&&status<300,status,json:async()=>body};};
test('client de document d’avoir : requête authentifiée et réponse revalidée',async()=>{
 const seen:{url:string;headers:Record<string,string>}[]=[];let unauthorized=0;
 const d=await createCreditNoteDocumentClient(session,reply(200,doc(),seen),()=>{unauthorized++;}).fetch(op);
 assert.equal(d.number,'AV-000001');assert.equal(seen[0].url,`${session.serverOrigin}/api/mobile/identified/credit-notes/documents/${op}`);
 assert.equal(seen[0].headers.Authorization,'Bearer jeton');assert.equal(seen[0].headers['X-SLS-Reference-Version'],'5');
 await assert.rejects(createCreditNoteDocumentClient(session,reply(200,{...doc(),operationId:'dddddddd-dddd-4ddd-8ddd-000000000009'}),()=>{}).fetch(op),/invalide/);
 await assert.rejects(createCreditNoteDocumentClient(session,reply(200,{...doc(),number:'X'}),()=>{}).fetch(op),/invalide/);
 await assert.rejects(createCreditNoteDocumentClient(session,reply(409,{error:'Identité du vendeur non configurée : définissez SLS_SELLER_NAME et SLS_SELLER_TAX_ID sur le serveur.'}),()=>{}).fetch(op),/Identité du vendeur/);
 await assert.rejects(createCreditNoteDocumentClient(session,reply(401,{}),()=>{unauthorized++;}).fetch(op),/reconnectez-vous/);assert.equal(unauthorized,1);
 await assert.rejects(createCreditNoteDocumentClient(session,reply(500,{}),()=>{}).fetch(op),/indisponible \(500\)/);
 await assert.rejects(createCreditNoteDocumentClient(session,reply(200,doc()),()=>{}).fetch('x'),/Identifiant/);
 await assert.rejects(createCreditNoteDocumentClient(session,reply(200,doc()),()=>{},()=>false).fetch(op),/Session expirée/);
 await assert.rejects(createCreditNoteDocumentClient({...session,expiresAt:new Date(Date.now()-1000).toISOString()},reply(200,doc()),()=>{}).fetch(op),/Session expirée/);
 await assert.rejects(createCreditNoteDocumentClient(session,async()=>{throw Error('hors ligne');},()=>{}).fetch(op),/hors ligne/);
});

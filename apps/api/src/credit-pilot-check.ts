/** Contrôle avant pilote des avoirs, en LECTURE SEULE : configuration, commercial pilote, mode du
 * serveur, migration de la base, identité du vendeur. Ne modifie rien et ne prouve pas à lui seul
 * qu'un pilote est sûr : la sauvegarde et les téléphones se vérifient avec la liste de contrôle. */
import {parseCreditProtocolConfig} from './credit-pilot-config.js';
import {readSellerIdentity,isCreditDocumentValidated} from './credit-note-document.js';
import {readTransportConfig} from './https-config.js';
type Db={query:(sql:string,params?:unknown[])=>Promise<{rows:any[]}>};
type Env=Record<string,string|undefined>;
export type PilotCheck={id:string;status:'ok'|'ko'|'warn';detail:string};
export const CREDIT_TABLES=['credit_note_prototype_operation_ids','credit_note_prototype_events','credit_note_prototype_movements','pre_invoice_credit_prototype_events','pre_invoice_credit_prototype_movements','credit_refund_assignment_prototype','credit_refund_handover','credit_note_number'] as const;
export async function checkCreditPilot(db:Db,env:Env):Promise<PilotCheck[]>{
 const out:PilotCheck[]=[],add=(id:string,status:PilotCheck['status'],detail:string)=>out.push({id,status,detail});
 let pilotId:string|null=null;
 try{
  const config=parseCreditProtocolConfig(env);
  if(config.mode==='pilot'){pilotId=config.pilotCommercialId;add('configuration','ok','Pilote configuré pour un seul commercial.');}
  else add('configuration','ko',config.mode==='test'?'Le serveur est en mode d’essai fictif (SLS_V5_TEST_ONLY) : retirez-le et configurez le pilote.':'Pilote non configuré : définissez SLS_V5_PILOT_COMMERCIAL_ID et SLS_V5_PILOT_ACK.');
 }catch(e){add('configuration','ko',e instanceof Error?e.message:'Configuration invalide.');}
 if(pilotId){
  const r=(await db.query(`SELECT c.name,c.active,c.deleted_at,EXISTS(SELECT 1 FROM commercial_credentials k WHERE k.commercial_id=c.id) AS credentials FROM commercials c WHERE c.id=$1`,[pilotId])).rows[0];
  if(!r)add('commercial','ko','Le commercial pilote n’existe pas dans cette base : vérifiez son identifiant.');
  else if(r.deleted_at!==null||r.active!==true)add('commercial','ko',`Le commercial « ${r.name} » est inactif ou supprimé.`);
  else if(r.credentials!==true)add('commercial','ko',`Le commercial « ${r.name} » n’a pas d’identifiants de connexion mobile.`);
  else add('commercial','ok',`Commercial pilote : « ${r.name} », actif, avec identifiants.`);
 }
 const mode=(await db.query('SELECT mode FROM tour_sync_mode WHERE id=1')).rows[0]?.mode;
 add('mode',mode==='identified'?'ok':'ko',mode==='identified'?'Tournées individuelles activées.':'Le serveur n’est pas en mode tournées individuelles : les avoirs restent indisponibles.');
 const present=(await db.query('SELECT name,to_regclass(name) IS NOT NULL AS present FROM unnest($1::text[]) AS name',[[...CREDIT_TABLES]])).rows,missing=present.filter(r=>r.present!==true).map(r=>r.name as string);
 add('migration',missing.length?'ko':'ok',missing.length?`Tables manquantes (lancez npm run migrate) : ${missing.join(', ')}.`:'Tables des avoirs présentes.');
 const seller=readSellerIdentity(env);
 add('vendeur',seller?'ok':'warn',seller?`Identité du vendeur configurée (${seller.name}).`:'Identité du vendeur non configurée : aucun document PDF ne pourra être produit (SLS_SELLER_NAME, SLS_SELLER_TAX_ID).');
 add('validation',isCreditDocumentValidated(env)?'ok':'warn',isCreditDocumentValidated(env)?'Documents attestés validés par le comptable : ils ne porteront plus le bandeau « projet ».':'Documents générés comme PROJET (non validés) : ne les remettez pas aux clients.');
 try{const t=readTransportConfig(env);add('https',t.tls?'ok':'warn',t.tls?'HTTPS servi par l’application.':'L’application ne sert pas HTTPS elle-même : vérifiez qu’un proxy HTTPS est devant, sinon ne pas utiliser de données réelles.');}
 catch(e){add('https','ko',e instanceof Error?e.message:'Configuration HTTPS invalide.');}
 if(missing.length===0){
  const n=(await db.query(`SELECT (SELECT count(*) FROM credit_note_prototype_events)::int+(SELECT count(*) FROM pre_invoice_credit_prototype_events)::int AS n`)).rows[0].n as number;
  add('avoirs',n===0?'ok':'warn',n===0?'Aucun avoir enregistré : base vierge pour le pilote.':`${n} avoir(s) déjà enregistré(s) : s’ils viennent d’essais fictifs, vérifiez-les avant le pilote.`);
 }
 return out;
}

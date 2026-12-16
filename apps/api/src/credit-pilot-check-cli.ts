/** Contrôle avant pilote des avoirs (lecture seule). Usage : npm run verifier:pilote-avoirs
 * Code de sortie 0 : rien à corriger (des avertissements peuvent subsister) ; 2 : à corriger ; 1 : impossible. */
import dotenv from 'dotenv';
dotenv.config({path:'apps/api/.env'});
import pg from 'pg';
import {checkCreditPilot} from './credit-pilot-check.js';
if(!process.env.DATABASE_URL){console.error('DATABASE_URL manquante dans apps/api/.env.');process.exit(1);}
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
let code=0;
try{
 const checks=await checkCreditPilot(pool,process.env);
 const label={ok:'[OK]         ',warn:'[ATTENTION]  ',ko:'[À CORRIGER] '} as const;
 for(const c of checks)console.log(`${label[c.status]}${c.id} : ${c.detail}`);
 const ko=checks.filter(c=>c.status==='ko').length,warn=checks.filter(c=>c.status==='warn').length;
 console.log(ko?`${ko} point(s) à corriger avant le pilote.`:`Aucun point bloquant${warn?` (${warn} avertissement(s))`:''}. Vérifiez encore la sauvegarde et les téléphones (docs/avoir-pilote.md).`);
 if(ko)code=2;
}catch(e){console.error('Contrôle impossible :',e instanceof Error?e.message:e);code=1;}
finally{await pool.end();}
process.exit(code);

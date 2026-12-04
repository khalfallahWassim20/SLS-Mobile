import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';

/** Usage exclusif en maintenance, avec API arrêtée et tous les téléphones déconnectés.
 * Ne supprime ni les fiches, ni les comptes, ni l'audit, ni les soldes initiaux. */
export async function resetTestOperations(pool:Pool):Promise<void> {
 const db=await pool.connect();
 try {
  await db.query('BEGIN');
  await db.query("SET LOCAL lock_timeout = '5s'");
  // Verrou exclusif aussi utilisé par la bascule ; ne remplace pas l'arrêt de l'API.
  await db.query('SELECT mode FROM tour_sync_mode WHERE id=1 FOR UPDATE');
  const creditNames=['credit_note_number','credit_refund_handover','credit_refund_assignment_prototype','credit_note_prototype_movements','credit_note_prototype_events','pre_invoice_credit_prototype_movements','pre_invoice_credit_prototype_events','credit_note_abandon_prototype','credit_note_prototype_operation_ids'];
  const creditTables=await db.query('SELECT to_regclass(name) IS NOT NULL AS present FROM unnest($1::text[]) AS name',[creditNames]);
  const present=creditTables.rows.map(r=>r.present);
  if(present.length!==creditNames.length||present.some(v=>typeof v!=='boolean')||(present.some(Boolean)&&!present.every(Boolean)))throw Error('Migration des avoirs incomplète : nettoyage refusé.');
  // La remise d'un remboursement et les numéros d'avoir sont protégés contre DELETE ; seul ce nettoyage fictif les vide.
  if(present.every(Boolean))for(const table of creditNames)await db.query(table==='credit_refund_handover'||table==='credit_note_number'?`TRUNCATE ${table}`:`DELETE FROM ${table}`);
  const remote=await db.query("SELECT to_regclass('remote_sale_abandon_prototype') IS NOT NULL AS present");
  if(typeof remote.rows[0]?.present!=='boolean')throw Error('État des révisions indisponible.');
  if(remote.rows[0].present)await db.query('DELETE FROM remote_sale_abandon_prototype');
  const unified=await db.query("SELECT to_regclass('identified_day_invoice_payments') IS NOT NULL AS present");
  if(typeof unified.rows[0]?.present!=='boolean')throw Error('État facture du jour indisponible.');
  const debts=await db.query("SELECT to_regclass('identified_day_invoice_old_debt') IS NOT NULL AS present");
  if(typeof debts.rows[0]?.present!=='boolean')throw Error('État ancienne dette indisponible.');
  if(debts.rows[0].present)await db.query('DELETE FROM identified_day_invoice_old_debt');
  if(unified.rows[0].present)await db.query('DELETE FROM identified_day_invoice_payments');
  // Nettoyage fictif uniquement : les reçus figés dépendent des compensations,
  // elles-mêmes liées aux événements de vente qu'on efface ensuite.
  const compensation=await db.query("SELECT to_regclass('identified_day_invoice_compensations') IS NOT NULL AS present, to_regclass('identified_day_invoice_compensation_receipts') IS NOT NULL AS receipts");
  if(typeof compensation.rows[0]?.present!=='boolean'||typeof compensation.rows[0]?.receipts!=='boolean'||(!compensation.rows[0].present&&compensation.rows[0].receipts))throw Error('Migration de compensation incomplète : nettoyage refusé.');
  if(compensation.rows[0].receipts)await db.query('DELETE FROM identified_day_invoice_compensation_receipts');
  if(compensation.rows[0].present)await db.query('DELETE FROM identified_day_invoice_compensations');
  for(const table of [
   'tour_close_abandoned_requests','tour_closure_requests','tour_closure_events','tour_closures',
   'identified_journal_events','identified_journal_receipt_ids','identified_journal_invoices',
   'sync_journal_events','sync_journal_receipt_ids','sync_journal_invoices',
   'demo_journal_events','demo_journal_receipt_ids','demo_journal_invoices',
   'identified_tour_expense_cancellations','identified_tour_expense_revisions','identified_tour_expenses','identified_sale_events','identified_settlements','demo_sale_events','demo_settlements'
  ]) await db.query(`DELETE FROM ${table}`);
  await db.query(`INSERT INTO audit_log(id,actor,action,entity,entity_id,entity_name,changed_fields)
   VALUES($1,'maintenance locale','nettoyage','opérations fictives',$2,'Historique des opérations','{}')`,[randomUUID(),randomUUID()]);
  await db.query('COMMIT');
 } catch(error) {await db.query('ROLLBACK');throw error;} finally {db.release();}
}

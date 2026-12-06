# Export v6 du journal du jour (trop-perçus compensés)

Patch **incrémental** (5 fichiers) à appliquer **après** `patches/v6-cumulative`. Même méthode : xz + base64, 3 morceaux.

## Appliquer

```bash
git checkout arena/32d72cbd-sls-mobile
git checkout -b v6-travail
bash patches/v6-cumulative/apply.sh     # d'abord
bash patches/v6-export/apply.sh         # ensuite
npm ci && npm run typecheck && npm test
```

## Contenu

- `apps/mobile/journal-export.ts` : section des trop-perçus compensés dans le CSV et dans le rendu HTML/PDF ;
  total remboursé (sorties de caisse), total porté en crédit (sans sortie de caisse), encaissé local après
  remboursements de modifications et de trop-perçu, note de prudence. Validation stricte de chaque compensation.
  Sans compensation, l'export est strictement inchangé.
- `apps/mobile/day-invoice-journal-export.ts` : la capture accepte les compensations figées, les lit depuis les vues
  locales et refuse l'export tant qu'une compensation n'est pas confirmée par le serveur.
- Tests : `packages/domain/test/day-invoice-sale-create.test.ts` (CSV, HTML, totaux, échappement, validations) et
  `apps/api/test/day-invoice-compensation-continue-postgres.test.ts` (bout en bout, remboursement et crédit).
- Documentation : `docs/facture-jour-migration.md`.

## Vérifications (cumulatif + export, basé sur c579095)

- Domaine : 438 tests sur 438. Serveur PostgreSQL : 59 sur 59.
- Administration (23), HTTPS (11), scripts (2), bundles mobiles (2) : tout passe. Typecheck propre.

## Limites

- Aucune validation sur téléphone réel. Le total facturé affiche l'état actuel de la vente modifiée, pas son historique.

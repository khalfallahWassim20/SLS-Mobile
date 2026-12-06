# Travail v6 : dépenses, trop-perçu, clôture, références

Ce dossier contient le travail sous forme de **patch** (56 fichiers), car il n'a pas pu être poussé commit par commit.
Le patch est compressé (xz) puis encodé en base64, découpé en 14 morceaux de 4 Ko (`part-00.b64` à `part-13.b64`).

**L'export v6 du journal du jour est dans `patches/v6-export/`, à appliquer après ce patch.**

## Appliquer

```bash
git checkout arena/32d72cbd-sls-mobile      # base : d2bef07 ; s'applique aussi sur c579095
git checkout -b v6-travail
bash patches/v6-cumulative/apply.sh         # reconstruit, vérifie le SHA-256, applique
bash patches/v6-export/apply.sh             # ensuite : export du journal du jour
npm ci && npm run typecheck && npm test
```

Intégrité : `PATCH_SHA256` donne la somme du patch décompressé ; `SHA256SUMS` celle de chaque morceau.

## Contenu

- **Clôture v6 avec dépenses** : preuve de caisse complète, vérifiée côté serveur ; l'ancienne preuve est refusée.
- **Trop-perçu (remboursement ou crédit)** : inclus dans la preuve de clôture, côté serveur et téléphone ;
  référence serveur lisible après compensation (le remboursement s'ajoute au solde) ; cache téléphone
  remplaçable si chaque compensation a sa photographie figée.
- **Portée de la compensation** : seule la journée de facture compensée du client est figée (client + jour de Tunis).
  Les autres clients, et le même client un autre jour, restent utilisables. L'ancienne dette du client compensé reste figée.
- **Branchement dans l'application normale, désactivé par défaut** : interrupteur de compilation
  `EXPO_PUBLIC_SLS_DAY_INVOICE_COMPENSATION=ACTIVER_TROP_PERCU` et interrupteur serveur
  `SLS_DAY_INVOICE_COMPENSATION_ENABLED=1` ; le téléphone lit `/capabilities` (champ `dayInvoiceCompensation`).
- **Corrections de tests périmés** et nouveaux tests (domaine, serveur PostgreSQL, bout en bout téléphone + serveur).
- Documentation : `docs/facture-jour-migration.md`, `apps/api/.env.example`.

## Vérifications (état rebasé sur d2bef07)

- Domaine : 423 tests sur 423.
- Serveur PostgreSQL : 59 tests sur 59.
- Administration (23), HTTPS (11), scripts (2), bundles mobiles (2) : tout passe. Typecheck propre.

## Limites connues

- Les écrans de l'application n'ont été vérifiés que par le typecheck et les tests de bout en bout du banc ;
  **aucune validation sur téléphone réel**. Ne pas activer les interrupteurs sur des données réelles avant cette validation.
- Le client compensé reste figé pour la journée compensée ; la lecture serveur ordinaire du journal du jour reste refusée après une compensation (l'administration utilise la synthèse compensée).

# Plan de validation sur téléphone : trop-perçu (remboursement ou crédit)

Ce plan reprend les comportements établis par les tests automatiques. Il vérifie ce qu'ils ne peuvent pas
vérifier : les écrans réels, le réseau réel, deux appareils, les redémarrages. **Tant qu'il n'est pas
réussi, les deux interrupteurs restent désactivés sur toute donnée réelle.**

Les montants sont en millimes affichés avec séparateur (`600,000`). Les valeurs attendues sont calculées
à partir d'un solde d'ouverture de 0 ; sinon, ajoutez le solde d'ouverture.

## 1. Préparation

**Serveur de test, base séparée de la production.** Faire une sauvegarde avant chaque série.
- `SLS_DAY_INVOICE_ENABLED=1` et `SLS_DAY_INVOICE_COMPENSATION_ENABLED=1`.

**Application de test** compilée avec `EXPO_PUBLIC_SLS_DAY_INVOICE_COMPENSATION=ACTIVER_TROP_PERCU`.

**Données fictives** : un commercial de test, trois clients X, Y, Z (solde d'ouverture 0), un article.
Deux téléphones (T1, T2) liés au même commercial pour les scénarios multi-appareils.

**Relevé initial** : noter pour X, Y, Z le solde affiché sur le téléphone et le solde de la référence serveur.

## 2. Scénarios

Pour chaque scénario : noter *Réussi / Échec*, joindre une capture d'écran, et copier tout message d'erreur.

### A. Disponibilité du choix

| # | Étapes | Résultat attendu |
|---|---|---|
| A1 | Serveur **sans** `SLS_DAY_INVOICE_COMPENSATION_ENABLED`. Se connecter, modifier une vente déjà trop payée. | Le choix remboursement/crédit n'est **pas** proposé. |
| A2 | Serveur avec l'interrupteur. Lancer l'application **hors ligne**, modifier une vente trop payée. | Le choix n'est pas proposé (le serveur n'a pas confirmé). |
| A3 | Même chose en ligne. | Le choix est proposé. |

### B. Remboursement et crédit

| # | Étapes | Résultat attendu |
|---|---|---|
| B1 | Client X : préétablie 600,000, vente 250,000, règlements 500,000 puis 300,000 (total payé 800,000). Modifier la vente à 150,000 (total 750,000). | Trop-perçu **50,000** annoncé. |
| B2 | Choisir **Remboursement**, confirmer, synchroniser. | Reçu confirmé par le serveur. Solde de X = solde initial (750,000 dû − 800,000 payé + 50,000 remboursé). |
| B3 | Client Y, mêmes opérations, choisir **Crédit**. | Solde de Y = solde initial **− 50,000** (crédit, négatif). |
| B4 | Sur le serveur, compter les compensations de X et de Y. | Une seule par client. |

### C. Ce qui reste figé et ce qui continue

| # | Étapes | Résultat attendu |
|---|---|---|
| C1 | Le même jour, nouvelle vente, règlement ou modification pour **X**. | **Refusé** (« rapprochement requis »), aussi bien sur le téléphone que côté serveur. |
| C2 | Le même jour, vente et règlement pour **Z** (jamais compensé). | Accepté, synchronisation correcte. |
| C3 | Le lendemain, vente 250,000 et règlement 100,000 pour **X**. | Accepté. Solde de X = solde après B2 + 150,000. |
| C4 | Règlement d'**ancienne dette** pour X (n'importe quel jour). | **Refusé** (comportement actuel voulu). Pour Z : accepté. |
| C5 | Ajouter une dépense, puis synchroniser. | Accepté. |

### D. Export et clôture

| # | Étapes | Résultat attendu |
|---|---|---|
| D1 | Exporter le journal du jour de B2 (CSV et PDF). | Section « Trop-perçus compensés » avec client, type, jour de facture, montant. Total remboursé = 50,000. **Encaissé après = encaissé avant − 50,000.** Note rappelant que le remboursement ne prouve pas la remise physique. |
| D2 | Même export pour le cas crédit (Y). | Total porté en crédit = 50,000. L'encaissé n'est **pas** réduit. |
| D3 | Exporter le journal d'un jour **sans** compensation (C3). | Export identique à celui d'avant (aucune section trop-perçu). |
| D4 | Clôturer le jour de B2. | Clôture acceptée ; le serveur passe le jour à « clôturé ». |
| D5 | Écrire une dépense non synchronisée puis tenter la clôture. | Refusée (caisse différente) tant que tout n'est pas synchronisé. |
| D6 | Clôturer le lendemain (C3). | Acceptée ; la compensation de la veille n'y figure pas. |

### E. Réseau, redémarrage, deux appareils

| # | Étapes | Résultat attendu |
|---|---|---|
| E1 | Confirmer une compensation, puis passer en mode avion **avant** la synchronisation. Tenter l'export et la lecture de l'espace. | Refusés avec un message explicite (compensation non confirmée). |
| E2 | Rétablir le réseau, synchroniser. | Tout redevient disponible. |
| E3 | Mode avion juste après avoir appuyé sur « confirmer » (réponse perdue), puis réseau rétabli. | **Aucun doublon** : une seule compensation côté serveur. |
| E4 | Fermer et rouvrir l'application entre la confirmation et la synchronisation. | La reprise propose de synchroniser ; pas de perte, pas de doublon. |
| E5 | T2 fait une opération pour Z pendant que T1 compense X, T2 non synchronisé. Clôturer sur T1. | Refus (caisse différente) ; après synchronisation de T2, clôture acceptée. |

### F. Cas à observer et à noter (comportement non garanti)

- Désactiver l'interrupteur de compilation sur un téléphone qui a une compensation locale : noter ce que l'écran affiche.
- Retirer `SLS_DAY_INVOICE_COMPENSATION_ENABLED` côté serveur alors qu'une compensation locale est non synchronisée : noter le message.

## 3. Contrôles côté serveur après chaque série

```sql
-- une compensation au plus par client ; vérifier les montants
SELECT operation_id, client_id, invoice_day, event_day FROM identified_day_invoice_compensations ORDER BY event_day;
-- aucune clôture ne doit rester « ouverte » après D4 / D6
SELECT journal_date, status FROM tour_closures ORDER BY journal_date;
```

Comparer aussi le solde de la référence serveur et le solde affiché sur le téléphone pour X, Y, Z : **l'écart doit être nul**.

## 4. Critères de réussite (tout est obligatoire)

1. Tous les scénarios A à E sont réussis, sans exception.
2. Aucun écart de solde entre téléphone et serveur.
3. Aucun doublon de compensation, de vente ou de règlement.
4. Les exports sont cohérents avec les chiffres vus à l'écran.
5. Aucune fermeture inattendue de l'application.

Un seul échec bloque l'activation : ouvrir une anomalie (tableau ci-dessous) et rejouer le scénario après correction.

## 5. Journal d'anomalies

| Scénario | Date | Téléphone | Ce qui s'est passé | Capture | Gravité |
|---|---|---|---|---|---|
| | | | | | |

## 6. Après une validation réussie : activation progressive

1. Un seul commercial pilote, pendant une semaine, avec sauvegarde quotidienne de la base.
2. Relevé quotidien des écarts de solde et des clôtures refusées.
3. Pour revenir en arrière : retirer d'abord l'interrupteur **serveur**, puis uniquement après avoir vérifié que
   **plus aucune compensation locale n'est en attente** sur les téléphones du pilote.
4. Étendre aux autres commerciaux seulement après la semaine pilote sans anomalie.

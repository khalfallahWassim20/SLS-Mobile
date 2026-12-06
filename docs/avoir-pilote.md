# Pilote des avoirs — un seul commercial

Le pilote permet d'essayer les avoirs avec des données réelles pour **un seul commercial** nommé. Les autres téléphones gardent l'ancien parcours. Le passage d'un téléphone est **à sens unique** : les anciennes écritures sont bloquées ensuite.

Ce pilote ne remplace pas la validation métier, comptable et fiscale du document d'avoir. Tant que ce document n'est pas défini, ne remettre aucun avoir au client.

## Activation sur le serveur

Dans `apps/api/.env`, sans `SLS_V5_TEST_ONLY` :

```
SLS_V5_PILOT_COMMERCIAL_ID=<identifiant du commercial, visible dans l'administration>
SLS_V5_PILOT_ACK=J_ACCEPTE_UN_PILOTE_AVOIRS
```

Le serveur refuse de démarrer si l'identifiant est invalide, si la confirmation manque, ou si le pilote est combiné au mode d'essai fictif. Le serveur doit être en mode tournées individuelles et en HTTPS (`docs/https-api.md`).

## Liste de contrôle

**A. Avant**
1. Sauvegarde `pg_dump -Fc` vers un nouveau fichier hors du dépôt (`docs/sauvegardes.md`).
2. Contrôle : code de retour 0, taille non nulle, `pg_restore --list`, empreinte SHA-256 notée, copie sur un autre support.
3. Serveur redémarré avec les deux variables ci-dessus, et l'identité du vendeur configurée pour les documents (voir « Numéro officiel et document PDF »).

**B. Téléphone du pilote**
4. Même application, même identifiant ; ne rien désinstaller (Expo Go et APK ont des bases locales distinctes).
5. Aucune opération en attente (ventes, règlements, journal, dépenses).
6. Tous les autres téléphones du même commercial sont synchronisés.
7. Journée dans un état clair (ouverte ou clôturée). Connexion stable, application ouverte pendant la vérification.

**C. Passage**
8. Le bouton « Passer aux avoirs » n'apparaît que chez le pilote. S'il apparaît ailleurs : arrêter. Tant que le correctif de `apps/mobile/App.tsx` (fichier `avoirs-pilote-ecran.patch`) n'est pas appliqué, le bouton et l'alerte affichent encore « essai fictif » : ignorer ce libellé, les données sont bien réelles.
9. Valider l'alerte et attendre le message « Espace avoirs activé ».

**D. Premier essai réel**
10. Un seul avoir, sur une vente de faible montant ; noter le solde du client avant et après.
11. Solde, historique, journal et exports PDF/CSV concordent.
12. Un nouvel essai de la même opération ne crée pas un deuxième avoir.
13. Clôture de la tournée : comparer la caisse et le journal.
14. Lancer `npm run audit:avoirs -- <idCommercial> <AAAA-MM-JJ>` (jour de l'avoir) : le résultat attendu est « Anomalies : 0 » pour les ventes, les préétablies, les remises et le journal. Si un remboursement a été remis au client, il apparaît dans « à confirmer » tant que sa remise n'est pas enregistrée.

## Remise effective du remboursement

Un avoir qui choisit « remboursement » ne prouve pas que l'argent a été remis. Chaque remboursement doit donc être confirmé une seule fois, après la remise, par un enregistrement définitif : montant, date de remise, justificatif, bénéficiaire et auteur. Une fois enregistré, il ne peut plus être modifié ni supprimé.

Règles contrôlées par le serveur :
- le montant remis est exactement le remboursement de l'avoir (pas de remise partielle) ;
- la date n'est pas dans le futur et ne précède pas l'avoir ;
- le justificatif est obligatoire : type (`signature`, `recu_papier`, `virement`, `autre`) et référence (jusqu'à 200 caractères). La liste des types est à valider avec le comptable ;
- seuls le commercial concerné (celui de l'avoir, ou celui à qui l'administrateur a attribué la caisse) ou l'administrateur peuvent confirmer ;
- renvoyer la même demande (même `requestId`) est sans effet ; une demande différente pour le même avoir est refusée.

Appels (JSON : `requestId`, `noteOperationId`, `amount`, `handedAt`, `proofKind`, `proofReference`) :
- commercial : `POST /api/mobile/identified/credit-notes/refund-handovers` ;
- administrateur : `POST /api/identified-tour-actions/credit-notes/refund-handover`.

Les deux exigent l'en-tête `X-SLS-Reference-Version: 5`. `GET` sur les mêmes chemins (`refund-handovers`) liste les remises déjà confirmées que l'appelant peut voir.

**Sur le téléphone** : onglet « Journal » de l'espace avoirs, carte « Remises de remboursement » sous « Avoirs créés ce jour ». Pour chaque avoir avec remboursement, une fois synchronisé :
1. « Confirmer la remise » ;
2. choisir le justificatif (signature du client, reçu papier, virement, autre) ;
3. saisir sa référence (n° du reçu, nom du signataire…) ;
4. « Confirmer la remise », puis valider l'alerte. La confirmation est définitive.

Le montant est celui de l'avoir, il n'est pas saisi ; la date est celle de la confirmation, à faire **au moment où le client reçoit réellement l'argent**. Un avoir pas encore synchronisé demande d'abord « Synchroniser ».

**Côté administration** : onglet « avoirs v5 » (visible quand le serveur est en mode pilote), choisir le commercial et la date, « Afficher ». Sous le journal, le panneau « Remises de remboursement et documents d'avoir » liste les avoirs du jour : « Confirmer la remise » (type de justificatif, référence, confirmation définitive) et « Document PDF ». Les appels directs ci-dessus restent possibles.

`npm run audit:avoirs` liste les remboursements « à confirmer » (remise non enregistrée). Cet enregistrement ne modifie ni les soldes, ni le journal, ni la clôture.

## Numéro officiel et document PDF de l'avoir

**Ce n'est pas encore un document fiscal validé.** Le comptable n'a validé ni la numérotation, ni la liste des mentions, ni le traitement de la TVA et du timbre, ni le circuit de facturation électronique. Le PDF est donc toujours généré comme **PROJET**, avec un bandeau rouge « non validé — ne pas remettre au client », tant que le serveur n'atteste pas la validation.

Configuration du serveur (`apps/api/.env`) :

```
SLS_SELLER_NAME=<raison sociale du vendeur>
SLS_SELLER_TAX_ID=<matricule fiscal du vendeur>
SLS_SELLER_ADDRESS=<adresse>        (facultatif)
SLS_SELLER_PHONE=<téléphone>        (facultatif)
SLS_CREDIT_DOCUMENT_VALIDATED=OUI_VALIDE_PAR_LE_COMPTABLE   (seulement après validation écrite du comptable)
```

Sans `SLS_SELLER_NAME` et `SLS_SELLER_TAX_ID`, le serveur refuse de produire un document : l'identité du vendeur n'est jamais devinée.

**Numéro** : `AV-000001`, `AV-000002`… Une seule série continue, distincte de celle des factures, sans trou, attribuée par le serveur dans l'ordre de réception des avoirs (ventes et préétablies confondues). Un numéro n'est attribué qu'à la première demande du document de l'avoir, mais toujours dans l'ordre de réception : demander d'abord le dernier avoir numérote tous les précédents avant lui. Un numéro attribué ne change jamais et ne peut pas être supprimé. Le format, l'absence de remise à zéro par année et le fait que la série soit unique pour ventes et préétablies sont à valider avec le comptable.

**Sur le téléphone** : journal de l'espace avoirs, carte « Documents d'avoir ». Il faut avoir synchronisé l'avoir ; « Document PDF » récupère le document, avertit s'il s'agit d'un projet, puis ouvre le partage du PDF. Hors ligne, il n'y a pas de numéro : l'avoir reste identifié par son identifiant interne.

Contenu : mention « Avoir » et numéro, date de l'avoir, vendeur et client (matricule fiscal si renseigné), facture d'origine (type, date, référence interne), motif, articles annulés avec HT, TVA par taux et total TTC, traitement du montant (remboursement ou crédit conservé).

Limites connues :
- une **préétablie** n'a que son montant total dans l'application : pas de détail d'articles ni de TVA, signalé sur le PDF ; le détail est dans le système principal ;
- le **motif** est un texte fixe (« Annulation intégrale de la facture ») : l'application ne mémorise pas de motif saisi ;
- la « référence » de la facture d'origine est son identifiant interne, pas un numéro de facture lisible ;
- le **timbre fiscal** n'est pas géré, et rien n'est transmis au système de facturation électronique : un PDF de l'application n'est pas automatiquement un document fiscal valide ;
- seul le commercial propriétaire de la facture, ou l'administrateur, peut obtenir le document. Côté administration, « Document PDF » (même panneau) ouvre une fenêtre d'impression : choisir « Enregistrer au format PDF » ; appel direct possible : `GET /api/identified-tour-actions/credit-notes/documents/<id>`.

## Audit des avoirs

`npm run audit:avoirs` relit, en lecture seule, chaque avoir enregistré (ventes et factures préétablies), le recalcule avec les règles du domaine et le rapproche de ses mouvements de solde. Code de sortie 0 : aucune anomalie ; 2 : anomalies listées ; 1 : audit impossible.

Pour une préétablie, il contrôle aussi que seul le paiement de la facture est remboursé ou conservé en crédit (jamais un règlement d'ancienne dette), que l'avoir n'est pas daté avant la facture ou un paiement, et que le mouvement d'annulation vaut −montant si la facture était déclarée, 0 sinon.

Avec `-- <idCommercial> <AAAA-MM-JJ>`, il vérifie aussi que les totaux du journal de ce jour découlent de leurs lignes : encaissé = préétablie + ancienne dette + ventes, facturé après avoirs = facturé − avoirs, encaissé après remboursements = encaissé − remboursements d'avoirs − remboursements de ventes. Des totaux « après avoirs » négatifs sont normaux quand l'avoir annule la facture d'un autre jour.

Il rapproche aussi chaque remise enregistrée de son avoir (montant, bénéficiaire, date, doublon) ; un remboursement sans remise n'est pas une anomalie, il est listé « à confirmer ». Il vérifie enfin que les numéros d'avoir forment une série continue (1…N), sans doublon ni trou ; un avoir encore sans numéro est simplement listé.

Il ne vérifie pas la clôture de tournée elle-même, ni la caisse physique, ni la correction de la facture dans le système externe : une préétablie doit être corrigée séparément là-bas.

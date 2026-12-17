# Spécification de Sécurité Firestore — S.I.G.R.H Multi-Entreprises

## 1. Invariants de Données et d'Isolation

1. **Isolation stricte par locataire (`entrepriseId`)** : Aucun utilisateur authentifié ne peut lire, lister, créer, modifier ou supprimer un document appartenant à une autre entreprise que celle référencée dans son document actif `/entreprises/{entrepriseId}/utilisateurs/{uid}`.
2. **Source de vérité des rôles en base** : Les rôles (`admin`, `comptable`, `rh`, `dg`, `dt`, `guerite`) et le statut `actif` ne sont jamais lus depuis des claims clients ou des paramètres de requête ; ils sont systématiquement vérifiés par lecture serveur (`get()`) du document `/entreprises/{entrepriseId}/utilisateurs/{request.auth.uid}`.
3. **Isolation des salaires (`salaries_remuneration`)** : Le Directeur Technique (`dt`) a un accès en lecture aux dossiers administratifs (`salaries`), mais l'accès à `salaries_remuneration` lui est strictement refusé par les règles Firestore (ainsi qu'à la Guérite).
4. **Rôles lecture seule (`dg`, `dt`)** : Aucune mutation (`create`, `update`, `delete`) n'est autorisée pour `dg` ou `dt` sur les modules métier.
5. **Guérite cantonnée et non-destructive** : Le rôle `guerite` n'a accès qu'à `annuaire_guerite` (lecture), `guerite` (lecture/création/sortie uniquement) et `presences` (alimentation automatique à l'entrée/sortie). Il ne peut ni modifier les données d'un passage déjà saisi (hors enregistrement de l'heure de sortie serveur), ni supprimer un passage.
6. **Journal d'audit immuable** : Les entrées `audit` ne peuvent être ni modifiées ni supprimées (`allow update, delete: if false`), et ne sont lisibles que par l'Administrateur de l'entreprise.
7. **Atomicité à l'inscription** : La création d'une entreprise vérifie par `existsAfter` / `getAfter` que l'administrateur fondateur crée simultanément son profil `/users/{uid}` et `/entreprises/{entrepriseId}/utilisateurs/{uid}` avec le rôle `admin`.

## 2. Les 12 Payloads Malveillants ("Dirty Dozen")

1. **Cross-Tenant Read** : Utilisateur de l'entreprise A tentant `get` ou `list` sur `/entreprises/entreprise-B/salaries`. -> `PERMISSION_DENIED`.
2. **Self-Role Escalation on `/users/{uid}`** : Utilisateur créant `/users/{uid}` avec `role: "admin"` sur une `entrepriseId` existante sans batch de création d'entreprise (`ownerId == uid`). -> `PERMISSION_DENIED`.
3. **Salary Leak to DT** : Utilisateur avec rôle `dt` tentant `get` ou `list` sur `/entreprises/{id}/salaries_remuneration`. -> `PERMISSION_DENIED`.
4. **Read-Only DG Mutation** : Utilisateur avec rôle `dg` tentant `create` ou `update` sur `/entreprises/{id}/salaries/{salarieId}`. -> `PERMISSION_DENIED`.
5. **Guerite Accessing Salaries or Audit** : Utilisateur avec rôle `guerite` tentant `list` sur `/entreprises/{id}/salaries` ou `/entreprises/{id}/audit`. -> `PERMISSION_DENIED`.
6. **Guerite Tampering / Deleting Entry** : Utilisateur avec rôle `guerite` tentant `delete` sur `/entreprises/{id}/guerite/{passageId}` ou `update` modifiant `nom`, `categorie` ou `heureEntree`. -> `PERMISSION_DENIED`.
7. **Deactivated User Access** : Utilisateur dont `actif: false` tentant une lecture ou écriture dans sa propre entreprise. -> `PERMISSION_DENIED`.
8. **Shadow Field Injection** : Utilisateur `rh` envoyant un champ non autorisé `isSuperAdmin: true` lors de la création d'un salarié. -> `PERMISSION_DENIED` (`keys().hasOnly(...)`).
9. **Client Timestamp Spoofing** : Utilisateur envoyant `createdAt` ou `updatedAt` antidaté au lieu de `serverTimestamp()` (`request.time`). -> `PERMISSION_DENIED`.
10. **ID Poisoning** : Envoi d'un identifiant de document de 500 caractères ou contenant `/` ou des caractères spéciaux. -> `PERMISSION_DENIED` (`isValidId()`).
11. **Audit Log Tampering** : Administrateur tentant `update` ou `delete` sur `/entreprises/{id}/audit/{auditId}`. -> `PERMISSION_DENIED`.
12. **Unauthenticated List Scraping** : Requête `list` sur `/users` ou `/entreprises` sans filtre ou sans authentification. -> `PERMISSION_DENIED`.

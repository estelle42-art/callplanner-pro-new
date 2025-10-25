# CallPlanner PRO — 8 unités × 12 collaborateurs (FR)
## Lancer en local (optionnel)
```bash
npm install
node server.js
# Ouvrir http://localhost:4000
```
## Déployer sur Render
- Build command: `npm install`
- Start command: `node server.js`
## Pages
- `/` Accueil
- `/planning.html` Planning auto-généré
- `/agent.html` Espace collaborateur (souhaits)
- `/manager.html` Espace manager (alertes, validations, couverture, statistiques)
> Données de démo en mémoire. Pour une base de données: PostgreSQL + Prisma/Knex.

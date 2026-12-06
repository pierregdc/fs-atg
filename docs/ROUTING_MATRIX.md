# Matrice de Routage France Student [ATG] (`v2.10.0`)

Ce document récapitule le **routage piloté par l’effort de raisonnement** (`Auto`, `Standard`, `Approfondi`, `Maximum`) sur **12 catégories de tâches**, les **cascades complètes de repli du meilleur au moins bon**, la **voie Mistral hors-quota (0 %) séparée** et les **modèles officiels de génération d’images IA** récupérés en direct depuis l’API Swagger de France Student (`https://api.francestudent.ai/v3/api-docs`).

---

## 1. Impact réel du mode de Raisonnement sur le choix du modèle

| Mode | Point de départ dans la catégorie | Comportement de la cascade & Test IA | Usage recommandé |
| :--- | :--- | :--- | :--- |
| **Maximum (`max`)** | **#1 meilleur modèle absolu** de la catégorie (`Fort / Flagship`) | Descend dans l’ordre strict du meilleur au moins bon sur tous les modèles à quota disponibles (jusqu’à 15 modèles) | Architecture critique, algorithmes durs, recherche approfondie, visuels 4K |
| **Approfondi (`deep`)** | **Meilleur modèle Équilibré économe** (`Medium / Workhorse`) | Démarre au meilleur équilibré de la catégorie puis descend vers les modèles légers (ne monte pas inutilement vers Opus/Astra) | Développement quotidien (backend, frontend, API, UI, débogage, 3D) |
| **Standard (`standard`)** | **Meilleur modèle Léger / Mistral 0 %** (`Light` ou `Hors-quota`) | Démarre sur les modèles légers les plus rapides (ou Mistral 0 % sur les catégories éligibles) puis repli économique | Questions rapides, rédaction courte, recherche simple, triage de fichiers |
| **Auto (`auto`)** | **Adaptatif par catégorie, complexité et budget** | Choisit automatiquement `standard`, `deep` ou `max` selon la tâche tout en appliquant exactement le même classement par catégorie | Mode par défaut recommandé pour équilibrer qualité et quota |

> **Ordre de l’analyse de disponibilité (`Test IA`)** :
> - En mode **`Maximum`** ou **`Auto`** → teste du **meilleur vers le moins bon** (`Fort → Équilibré → Léger`), puis **Mistral 0 % séparément**.
> - En mode **`Approfondi`** → teste du **meilleur Approfondi vers le moins bon** (`Équilibré → Léger`), puis **Mistral 0 % séparément**.
> - En mode **`Standard`** → teste du **meilleur Standard vers le moins bon** (`Léger → Équilibré éco`), puis **Mistral 0 % séparément**.

---

## 2. Tableau récapitulatif complet (12 catégories × 4 modes de raisonnement)

| # | Catégorie | Maximum (`#1` absolu) | Approfondi (`Équilibré` économe) | Standard (`Léger` / `0 %`) | Auto (par défaut) | Justification / Benchmarks |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Code & Architecture** (`code_arch`) | `claude-opus-5-5` | `claude-sonnet-5-5` | `claude-haiku-5-5` | `claude-opus-5-5` *(ou `sonnet` si court)* | Claude Opus 5.5 leader SWE / architecture multi-fichiers (1M ctx, `$4/$20`) ; Sonnet 5.5 meilleur ratio coût/qualité (`$2/$10`). |
| 2 | **Backend, Debug & Algos** (`code_backend`) | `gpt-6.2-astra` | `gpt-6.2-sol` | `gpt-6-luna` | `gpt-6.2-sol` | GPT-6.2 Astra leader logique & debug complexe (`$8/$40`) ; GPT-6.2 Sol référence équilibrée SQL/API/scripts (`$2/$10`). |
| 3 | **Frontend, UI/UX & Canvas** (`code_frontend`) | `claude-opus-5-5` | `claude-sonnet-5-5` | `claude-haiku-5-5` | `claude-sonnet-5-5` | Famille Claude 5.5 référence design UI/CSS/Canvas ; GPT-6.2 Sol & GPT-6.1 Terra en repli solide. |
| 4 | **Recherche Web & Veille** (`web_research`) | `gpt-6.2-astra` | `gpt-6.2-sol` | `ministral-14b-latest` *(0 %)* / `gpt-6-luna` | `gpt-6.2-sol` *(ou `ministral` si rapide)* | GPT-6.2 surpasse Opus en recherche web multi-sources, fraîcheur et synthèse sourcée ; Mistral 0 % suffit sur une veille simple. |
| 5 | **Texte, Docs & Rédaction** (`text_writing`) | `claude-opus-5-5` | `claude-sonnet-5-5` | `ministral-14b-latest` *(0 %)* / `claude-haiku-5-5` | `ministral-14b-latest` *(0 %)* | Claude excelle en rédaction longue, clarté et style ; Mistral 0 % couvre gratuitement résumés, traductions et corrections. |
| 6 | **Intégration, API & DevOps** (`integration_devops`) | `gpt-6.2-astra` | `gpt-6.2-sol` | `gpt-6-luna` | `gpt-6.2-sol` | GPT-6.2 Astra/Sol très fiables sur contrats OpenAPI/Swagger, CI/CD, Docker, webhooks, MCP et auth OAuth/JWT. |
| 7 | **Vision, OCR & Bureau** (`vision_computer`) | `gpt-6.2-astra` | `gpt-6.1-terra` | `gpt-6-luna` | `gpt-6.1-terra` | GPT-6.2 Astra leader précision visuelle ; GPT-6.1 Terra (`$1/$5`, 3× plus rapide) optimal en boucle Computer Use / captures d’écran. |
| 8 | **Données, Maths & Sécurité** (`data_math`) | `gpt-6.2-astra` | `gpt-6.2-sol` | `gpt-6-luna` | `gpt-6.2-astra` | GPT-6.2 Astra référence preuves formelles, cryptographie, statistiques et audits sécurité ; GPT-6.2 Sol pour analyses courantes. |
| 9 | **Génération d’Images IA** (`image_generation`) | `gpt-6.2-astra` + **`gpt-image-2.6-sunburst`** | `gpt-6.2-sol` + **`gpt-image-2.6-flare`** | `gpt-6-luna` + **`gpt-image-2.5-flare`** | `gpt-6.2-sol` + **`2.6-flare` / `2.6-sunburst`** | Pilote texte + sélection automatique du modèle d’image officiel synchronisé sur `/user/instructions`. |
| 10 | **Exploration & Triage rapide** (`code_search`) | `gpt-6.2-astra` | `gpt-6.1-terra` | `ministral-14b-latest` *(0 %)* / `gpt-6-luna` | `ministral-14b-latest` *(0 %)* | Exploration lecture seule, grep/localisation de symboles : vitesse maximale et coût minimal. |
| 11 | **3D Blender, Vidéo & Médias** (`creative_3d`) | `claude-opus-5-5` | `claude-sonnet-5-5` | `claude-haiku-5-5` | `claude-sonnet-5-5` | Génération de scripts Python `bpy`, shaders, montages FFmpeg et projets vidéo HyperFrames. |
| 12 | **Polyvalent / Général** (`general`) | `gpt-6.2-astra` | `gpt-6.2-sol` | `ministral-14b-latest` *(0 %)* / `gpt-6-luna` | `ministral-14b-latest` *(0 %)* | Assistance générale quotidienne, questions variées et planification. |

---

## 3. Cascades complètes ordonnées (exemple Mode `Maximum` — du #1 au dernier modèle)

Chaque catégorie dispose d’une **cascade complète ordonnée** qui essaie le modèle #1, puis en cas d’indisponibilité/refus passe automatiquement au #2, #3, … jusqu’au dernier modèle autorisé (tout en nettoyant chaque chat orphelin créé lors d’un échec) :

- **Code & Architecture / Frontend UI / Texte** :
  `claude-opus-5-5` → `claude-fable-5-2` → `gpt-6.2-astra` → `gpt-6-astra` → `claude-sonnet-5-5` → `gpt-6.2-sol` → `gpt-6.1-sol` → `gpt-6-sol` → `gpt-5.6-sol` → `gpt-6.1-terra` → `gpt-5.6-terra` → `claude-haiku-5-5` → `gpt-6-luna` → `gpt-5.6-luna`
- **Backend / Debug / Intégration DevOps / Données & Maths** :
  `gpt-6.2-astra` → `claude-opus-5-5` → `gpt-6-astra` → `claude-fable-5-2` → `gpt-6.2-sol` → `claude-sonnet-5-5` → `gpt-6.1-sol` → `gpt-6-sol` → `gpt-6.1-terra` → `gpt-5.6-sol` → `gpt-5.6-terra` → `gpt-6-luna` → `claude-haiku-5-5` → `gpt-5.6-luna`
- **Recherche Web & Veille** :
  `gpt-6.2-astra` → `claude-opus-5-5` → `gpt-6-astra` → `claude-fable-5-2` → `gpt-6.2-sol` → `gpt-6.1-sol` → `claude-sonnet-5-5` → `gpt-6.1-terra` → `gpt-6-sol` → `gpt-5.6-sol` → `gpt-5.6-terra` → `gpt-6-luna` → `claude-haiku-5-5` → `gpt-5.6-luna`
- **Vision, OCR & Computer Use** :
  `gpt-6.2-astra` → `gpt-6-astra` → `claude-opus-5-5` → `claude-fable-5-2` → `gpt-6.1-terra` → `gpt-6.2-sol` → `claude-sonnet-5-5` → `gpt-6.1-sol` → `gpt-6-sol` → `gpt-5.6-terra` → `gpt-5.6-sol` → `gpt-6-luna` → `claude-haiku-5-5` → `gpt-5.6-luna`

En mode **Approfondi (`deep`)**, la cascade démarre directement au **meilleur modèle Équilibré** de la catégorie (`claude-sonnet-5-5`, `gpt-6.2-sol` ou `gpt-6.1-terra`) et descend vers les modèles légers.  
En mode **Standard (`standard`)**, la cascade démarre au **meilleur modèle Léger** (`gpt-6-luna` ou `claude-haiku-5-5`, ou **Mistral 0 %** sur les 4 catégories éligibles) puis replie vers les modèles équilibrés économiques si besoin.

---

## 4. Voie séparée : Mistral Hors-Quota (`0 %` budget)

Mistral est **strictement isolé** des cascades de modèles à quota payant :

- **Modèles détectés** : `ministral-14b-latest` (262k contexte, 0 % quota), ainsi que tout futur modèle `mistral-*`, `codestral-*`, `devstral-*`, `pixtral-*`, `magistral-*`.
- **Règles de séparation** :
  1. Jamais mélangé au milieu des classements payants (`Maximum` ou `Approfondi`).
  2. Activé automatiquement sur les catégories simples éligibles en mode `Standard` (`web_research`, `text_writing`, `code_search`, `general`) lorsque l’option `mistralFirstForSimple` est active.
  3. Utilisé exclusivement comme voie de secours sans quota lorsque le budget chat atteint `0 %`, passe sous le coupe-circuit (`cutoffPercent`), ou renvoie `429 CHAT_BUDGET_EXHAUSTED`.

---

## 5. Modèles officiels de génération d’images IA (API Swagger France Student)

Découverts automatiquement via `GET https://api.francestudent.ai/v3/api-docs` (`components.schemas.UserPersonalizationDto.properties.imageGenerationModel.enum`) et synchronisés avec `GET/PATCH /user/instructions` (+ téléchargement natif via `GET /chats/{chatId}/messages/{messageId}/images/{imageId}`) :

| Rang | Identifiant API | Palier | Mode associé | Capacités & Cas d’usage |
| :---: | :--- | :--- | :--- | :--- |
| **#1** | `gpt-image-2.6-sunburst` | **Fort · 4K** | `Maximum` (et `Auto` si affiche/logo/typo/SVG/4K) | Qualité production maximale, typographie dense, SVG, GIF animés, édition fine 4K |
| **#2** | `gpt-image-2.6-flare` | **Équilibré** | `Approfondi` / `Auto` par défaut | Génération 2.6 ultra-rapide (~6 s), illustrations soignées, concepts et maquettes |
| **#3** | `gpt-image-2.5-sunburst` | **Équilibré** | Repli haute fidélité | Cohérence produit/personnage, retouches multi-tours |
| **#4** | `gpt-image-2.5-flare` | **Léger** | `Standard` | Prototypage rapide, esquisses et itérations à faible latence |
| **#5** | `gpt-image-2` | **Léger** | Repli universel | Modèle standard de compatibilité |

---

## 6. Tarifs de référence API France Student (`/v1/models`)

| Modèle | Palier | Contexte | Coût indicatif (entrée / sortie par 1M tok) |
| :--- | :--- | :---: | :---: |
| `gpt-6-astra` | Fort | 400k | `$10 / $50` |
| `gpt-6.2-astra` | Fort | 400k | `$8 / $40` |
| `claude-opus-5-5` | Fort | 1 000k | `$4 / $20` |
| `gpt-6.2-sol` | Équilibré | 400k | `$2 / $10` |
| `claude-sonnet-5-5` | Équilibré | 1 000k | `$2 / $10` |
| `gpt-6.1-sol` / `gpt-6-sol` | Équilibré | 400k | `$2 / $10` |
| `gpt-6.1-terra` | Équilibré (rapide) | 400k | `$1 / $5` |
| `claude-haiku-5-5` | Léger | 1 000k | `$0.10 / $0.50` |
| `gpt-6-luna` | Léger | 400k | `$0.10 / $0.50` |
| `ministral-14b-latest` | **Hors-quota (séparé)** | 262k | **0 % budget** |

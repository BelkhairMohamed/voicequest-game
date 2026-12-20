<div align="center">

# VoiceQuest

**Un jeu de labyrinthe qui se contrôle à la voix.**

Projet de Machine Learning (ESTC) : un classifieur de commandes vocales entraîné avec scikit-learn,
puis exécuté directement dans le navigateur en JavaScript, sans serveur.

<br>

<a href="https://voicequest-estc.netlify.app/">
  <img src="https://img.shields.io/badge/Jouer-voicequest--estc.netlify.app-ffd23f?style=for-the-badge&labelColor=1b1f3b" alt="Jouer à VoiceQuest">
</a>

<br><br>

![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-F7931E?style=flat-square&logo=scikitlearn&logoColor=white)
![librosa](https://img.shields.io/badge/librosa-audio-8A2BE2?style=flat-square)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![Web Audio API](https://img.shields.io/badge/Web%20Audio-API-ff5a4e?style=flat-square)
![Netlify](https://img.shields.io/badge/Netlify-00C7B7?style=flat-square&logo=netlify&logoColor=white)

</div>

---

## Présentation

VoiceQuest est un projet de classification multiclasse supervisée. Le joueur prononce une commande,
le modèle la reconnaît dans le navigateur et le personnage se déplace dans un labyrinthe généré
aléatoirement. Le but est de ramasser toutes les gemmes du niveau.

**Démo en ligne : [voicequest-estc.netlify.app](https://voicequest-estc.netlify.app/)**
(cliquer sur « Activer le micro » puis autoriser l'accès au microphone).

### Commandes

| Mot | Action |
|:---|:---|
| `up`, `down`, `left`, `right` | Le personnage avance jusqu'au prochain mur ou croisement |
| `go` | Démarrer ou reprendre |
| `stop` | Pause |

---

## Fonctionnalités

- Labyrinthes générés par un parcours en profondeur aléatoire. Les premiers niveaux ont des passages en plus, puis la difficulté augmente.
- Écoute continue du micro via un `AudioWorklet`, avec détection automatique des mots isolés.
- Extraction des MFCC et classifieur réécrits en JavaScript (`ml.js`), avec les mêmes paramètres que le notebook Python.
- Version V5 entraînée sur des audios propres et bruités, avec une classe `unknown` pour les autres mots.
- Si la marge de décision est trop faible, le jeu demande de répéter le mot.
- Onglet « Tester » pour mesurer la reconnaissance mot par mot avec sa propre voix.
- Modèle exporté dans un fichier `model.bin` compact (projection ACP et quantification sur 8 bits).

---

## Fonctionnement

```mermaid
flowchart LR
    A[Microphone] --> B[AudioWorklet<br/>recorder.js]
    B --> C[Segmentation des mots<br/>mic.js]
    C --> D[Découpage, normalisation<br/>16 kHz]
    D --> E[981 features<br/>MFCC, deltas, stats, durée]
    E --> F[Classifieur<br/>model.bin]
    F --> G{Marge suffisante ?}
    G -- oui --> H[Déplacement<br/>game.js]
    G -- non --> I[Demande de répéter]
```

### Caractéristiques audio

Chaque mot est représenté par un vecteur de 981 valeurs :

- 20 coefficients MFCC alignés sur 24 positions (FFT 512, fenêtre 400, pas 160, 40 bandes mel) ;
- leurs différences, moyennes et écarts-types ;
- la durée du mot après suppression des silences.

Ces constantes sont identiques dans le notebook et dans `ml.js`. Il ne faut pas les modifier d'un seul côté.

### Augmentation par le bruit (V5)

La V4 obtenait 85,52 % d'accuracy sur Test, mais fonctionnait mal en classe à cause du bruit ambiant.
Pour la V5, les audios d'entraînement sont mélangés avec :

- les bruits de fond fournis avec Speech Commands ;
- un brouhaha obtenu en superposant plusieurs voix ;
- éventuellement, un enregistrement du bruit de la salle.

Le niveau de bruit est contrôlé par le rapport signal sur bruit :

$$SNR_{dB}=10\log_{10}\frac{P_{voix}}{P_{bruit}}$$

Pour éviter les fuites de données, les locuteurs sont séparés entre Train, Validation et Test,
et chaque fichier de bruit est découpé dans le temps (60 % / 20 % / 20 %).

---

## Entraînement

```mermaid
flowchart LR
    A[Speech Commands<br/>6 commandes + autres mots] --> C[Augmentation<br/>bruit à plusieurs SNR]
    B[Bruits de fond<br/>brouhaha, salle] --> C
    C --> D[981 features]
    D --> E[3 modèles<br/>scikit-learn]
    E --> F[Sélection<br/>sur Validation]
    F --> G[Test final]
    F --> H[export_model.py<br/>model.bin]
    H --> I[Jeu web]
```

## Modèles comparés

| Modèle | Principe |
|:---|:---|
| Régression logistique | Modèle linéaire, softmax sur les scores de chaque classe |
| Random Forest | Plusieurs arbres sur des échantillons bootstrap, vote moyen |
| SVM à noyau RBF | Frontières non linéaires à grande marge |

Le choix du modèle se fait sur Validation, avec le même poids pour le calme et le bruit :

$$Score=\frac{F1_{macro}(propre)+F1_{macro}(bruit)}{2}$$

Le jeu de Test n'est utilisé qu'une fois le modèle choisi, sans bruit puis à plusieurs niveaux de bruit.

---

## Résultats (V4, enregistrements sans bruit)

22 971 enregistrements de 2 421 locuteurs, répartis selon la séparation officielle :
18 355 en Train, 2 164 en Validation et 2 452 en Test.

```mermaid
xychart-beta
    title "Accuracy sur Validation (%)"
    x-axis ["Régression logistique", "Random Forest", "SVM RBF"]
    y-axis "Accuracy (%)" 75 --> 90
    bar [80.22, 82.99, 86.18]
```

| Modèle | Meilleure configuration | Accuracy | F1 macro |
|:---|:---|---:|---:|
| Régression logistique | C = 0,01 | 80,22 % | 80,27 % |
| Random Forest | 150 arbres, profondeur 20 | 82,99 % | 83,08 % |
| **SVM RBF** | **C = 10, gamma = scale** | **86,18 %** | **86,17 %** |

Le SVM est retenu. Sur le jeu de Test, utilisé une seule fois, il obtient **85,52 % d'accuracy**
(F1 macro 85,59 %). Le Random Forest atteint 99,99 % sur Train contre 82,99 % sur Validation,
soit un surapprentissage de 17 points.

F1 du SVM sur Test, par commande :

| `go` | `stop` | `up` | `down` | `left` | `right` |
|:---:|:---:|:---:|:---:|:---:|:---:|
| 0,85 | 0,89 | 0,84 | 0,84 | 0,83 | 0,89 |

---

## Structure du projet

```
ML_Project/
├── VoiceQuest_V5.ipynb        Notebook : données, features, augmentation, entraînement, export
├── tools/
│   └── export_model.py        Conversion .pkl -> model.bin
├── voicequest-game/           Jeu déployé
│   ├── index.html             Interface (onglets Jouer / Tester)
│   ├── style.css
│   ├── game.js                Labyrinthe, affichage, logique du jeu
│   ├── mic.js                 Capture du micro et segmentation
│   ├── recorder.js            Processeur AudioWorklet
│   ├── ml.js                  Features et classifieurs en JavaScript
│   └── model.bin              Modèle exporté
├── voicequest-game-v5/        Version V5 (y copier le nouveau model.bin)
└── presentation/              Diaporama et vidéo de démonstration
```

---

## Lancer le jeu en local

Le jeu est un site statique. Le micro ne fonctionne qu'en `localhost` ou en HTTPS.

```bash
cd voicequest-game
python -m http.server 8000
```

Puis ouvrir http://localhost:8000 dans Chrome, Edge ou Firefox.

### Réentraîner le modèle

1. Ouvrir `VoiceQuest_V5.ipynb` dans Google Colab ou Jupyter et exécuter toutes les cellules.
2. Le notebook télécharge Speech Commands, extrait les features, entraîne et compare les modèles, puis exporte `model.bin`.
3. Copier `model.bin` dans `voicequest-game-v5/`.
4. Déployer le dossier sur Netlify et comparer V4 et V5 dans l'onglet « Tester », avec la même voix et au même endroit.

---

## Données

[Google Speech Commands](https://www.tensorflow.org/datasets/catalog/speech_commands) : des milliers d'enregistrements
d'une seconde prononcés par de nombreux locuteurs. Le projet utilise les six commandes, le dossier
`_background_noise_` et une partie des autres mots pour la classe `unknown`.

---

## Remerciements

Un grand merci à **M. Mbarek Iaousse** pour les connaissances transmises durant le module de Machine Learning, que nous avons pu mettre en pratique avec VoiceQuest.

---

<div align="center">

<a href="https://voicequest-estc.netlify.app/">
  <img src="https://img.shields.io/badge/Lancer%20VoiceQuest-ff5a4e?style=for-the-badge&labelColor=1b1f3b" alt="Lancer VoiceQuest">
</a>

<br><br>

Projet de Machine Learning, ESTC

</div>

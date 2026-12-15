// SafeDrop - envoi par glisser-déposer avec progression, dates relatives, copie des liens,
// et le mode 2003 (thème goofy, bouton Valider qui s'enfuit, étincelles).

const TAILLE_MAX = 10 * 1024 * 1024; // 10 Mo, comme Nginx et Flask

const racine = document.documentElement;
const form = document.getElementById("form-depot");
const sas = document.getElementById("sas");
const input = document.getElementById("fichier");
const titre = document.getElementById("sas-titre");
const detail = document.getElementById("sas-detail");
const message = document.getElementById("message");
const valider = document.getElementById("valider");
const bascule = document.getElementById("bascule");

const TEXTE_TITRE = titre.textContent;
const TEXTE_DETAIL = detail.textContent;
const mouvementsReduits = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const estGoofy = () => racine.dataset.theme === "goofy";

function memoriser(cle, valeur) {
  try { localStorage.setItem(cle, valeur); } catch (e) { /* stockage indisponible : tant pis */ }
}
function lire(cle) {
  try { return localStorage.getItem(cle); } catch (e) { return null; }
}

/* ================= Envoi des fichiers ================= */

function afficher(texte, erreur = false) {
  message.textContent = texte;
  message.classList.toggle("erreur", erreur);
}

function reinitialiser() {
  sas.classList.remove("envoi", "fait", "erreur");
  sas.style.setProperty("--p", 0);
  titre.textContent = TEXTE_TITRE;
  detail.textContent = TEXTE_DETAIL;
  input.value = "";
  cacherValider();
}

function echec(texte) {
  sas.classList.remove("envoi");
  sas.classList.add("erreur");
  titre.textContent = "Envoi refusé";
  detail.textContent = "Choisissez un autre fichier";
  afficher(texte, true);
  input.value = "";
}

// Point d'entrée : un fichier vient d'être choisi ou déposé
function recevoir(fichier) {
  if (!fichier || sas.classList.contains("envoi")) return;

  reinitialiser();
  afficher("");

  if (fichier.size > TAILLE_MAX) {
    echec(`« ${fichier.name} » dépasse 10 Mo. Choisissez un fichier plus léger.`);
    return;
  }

  if (estGoofy()) {
    preparer(fichier); // en mode 2003, il faut cliquer sur Valider... si on y arrive
  } else {
    televerser(fichier);
  }
}

function televerser(fichier) {
  const donnees = new FormData();
  donnees.append("fichier", fichier);

  const requete = new XMLHttpRequest();
  requete.open("POST", form.action);

  sas.classList.add("envoi");
  titre.textContent = estGoofy() ? "Chargement..." : "Envoi en cours";
  detail.textContent = fichier.name;

  requete.upload.addEventListener("progress", (e) => {
    if (!e.lengthComputable) return;
    const p = e.loaded / e.total;
    sas.style.setProperty("--p", p);
    titre.textContent = `${Math.round(p * 100)} %`;
  });

  requete.addEventListener("load", () => {
    if (requete.status === 413) {
      echec(`« ${fichier.name} » dépasse 10 Mo. Choisissez un fichier plus léger.`);
    } else if (requete.status >= 200 && requete.status < 400) {
      sas.classList.remove("envoi");
      sas.classList.add("fait");
      sas.style.setProperty("--p", 1);
      titre.textContent = estGoofy() ? "Trop fort !!!" : "Fichier envoyé";
      setTimeout(() => {
        window.location.assign("/?envoye=" + encodeURIComponent(fichier.name));
      }, estGoofy() ? 1200 : 600);
    } else {
      echec(`L'envoi a échoué (erreur ${requete.status}). Réessayez dans un instant.`);
    }
  });

  requete.addEventListener("error", () => {
    echec("L'envoi a échoué. Vérifiez votre connexion puis réessayez.");
  });

  requete.send(donnees);
}

// Choix par clic
input.addEventListener("change", () => recevoir(input.files[0]));

// Glisser-déposer
["dragenter", "dragover"].forEach((type) =>
  sas.addEventListener(type, (e) => {
    e.preventDefault();
    sas.classList.add("survol");
  })
);
["dragleave", "drop"].forEach((type) =>
  sas.addEventListener(type, (e) => {
    e.preventDefault();
    sas.classList.remove("survol");
  })
);
sas.addEventListener("drop", (e) => recevoir(e.dataTransfer.files[0]));

// Empêche le navigateur d'ouvrir un fichier lâché à côté du sas
["dragover", "drop"].forEach((type) =>
  window.addEventListener(type, (e) => e.preventDefault())
);

/* ================= Le bouton Valider qui s'enfuit ================= */

const FUITES_MAX = 7;   // après 7 fuites, il abandonne
const DISTANCE = 110;   // en pixels : la souris est « trop près »
const MOQUERIES = [
  "Raté !", "Trop lent !", "Hihi", "Par ici !", "Presque...", "Essaie encore", "Pfff...",
];

let fichierEnAttente = null;
let fuites = 0;
let derniereFuite = 0;

function preparer(fichier) {
  fichierEnAttente = fichier;
  fuites = 0;
  titre.textContent = "Fichier chargé !";
  detail.textContent = fichier.name;
  valider.textContent = "Valider";
  valider.hidden = false;
  afficher("Cliquez sur Valider pour envoyer le fichier.");
}

function cacherValider() {
  fichierEnAttente = null;
  valider.hidden = true;
  valider.classList.remove("en-fuite");
  valider.style.left = "";
  valider.style.top = "";
}

function fuir(sourisX, sourisY) {
  const largeur = valider.offsetWidth;
  const hauteur = valider.offsetHeight;
  const marge = 16;
  let x, y, essais = 0;

  // Une position au hasard dans la fenêtre, assez loin de la souris
  do {
    x = marge + Math.random() * (window.innerWidth - largeur - 2 * marge);
    y = marge + Math.random() * (window.innerHeight - hauteur - 2 * marge);
    essais++;
  } while (Math.hypot(x + largeur / 2 - sourisX, y + hauteur / 2 - sourisY) < 250 && essais < 20);

  if (!valider.classList.contains("en-fuite")) {
    // Point de départ = sa position actuelle, pour que la transition parte de là
    const r = valider.getBoundingClientRect();
    valider.style.left = `${r.left}px`;
    valider.style.top = `${r.top}px`;
    valider.classList.add("en-fuite");
    valider.getBoundingClientRect(); // force le navigateur à prendre en compte le départ
  }
  valider.style.left = `${x}px`;
  valider.style.top = `${y}px`;

  fuites++;
  derniereFuite = performance.now();
  valider.textContent = fuites >= FUITES_MAX
    ? "Bon, d'accord... Valider"
    : MOQUERIES[(fuites - 1) % MOQUERIES.length];
}

document.addEventListener("pointermove", (e) => {
  // Seulement avec une souris : au doigt ou au clavier, le bouton se laisse faire
  if (e.pointerType !== "mouse" || valider.hidden || !estGoofy() || fuites >= FUITES_MAX) return;
  if (performance.now() - derniereFuite < 300) return; // le temps qu'il finisse de s'enfuir

  const r = valider.getBoundingClientRect();
  const distance = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
  if (distance < DISTANCE) fuir(e.clientX, e.clientY);
});

valider.addEventListener("click", () => {
  const fichier = fichierEnAttente;
  cacherValider();
  if (fichier) {
    afficher("");
    televerser(fichier);
  }
});

/* ================= Bascule futur / 2003 ================= */

function appliquerTheme(theme) {
  racine.dataset.theme = theme;
  const goofy = theme === "goofy";
  bascule.textContent = goofy ? "Retour vers le futur" : "Mode 2003";
  bascule.setAttribute("aria-pressed", String(goofy));
  memoriser("safedrop-theme", theme);

  // Un fichier en attente de validation ? En mode futur, on l'envoie directement.
  if (!goofy && fichierEnAttente) {
    const fichier = fichierEnAttente;
    cacherValider();
    afficher("");
    televerser(fichier);
  }
}

bascule.addEventListener("click", () => appliquerTheme(estGoofy() ? "futur" : "goofy"));
appliquerTheme(estGoofy() ? "goofy" : "futur");

/* ================= Les petits plus du mode 2003 ================= */

// Étincelles qui suivent la souris
let derniereEtincelle = 0;
document.addEventListener("pointermove", (e) => {
  if (!estGoofy() || mouvementsReduits || e.pointerType !== "mouse") return;
  const maintenant = performance.now();
  if (maintenant - derniereEtincelle < 45) return;
  derniereEtincelle = maintenant;

  const etincelle = document.createElement("span");
  etincelle.className = "etincelle";
  etincelle.textContent = ["✦", "★", "✧", "✨"][Math.floor(Math.random() * 4)];
  etincelle.style.left = `${e.pageX + 6}px`;
  etincelle.style.top = `${e.pageY + 6}px`;
  etincelle.style.color = `hsl(${Math.floor(Math.random() * 360)} 100% 50%)`;
  etincelle.setAttribute("aria-hidden", "true");
  etincelle.addEventListener("animationend", () => etincelle.remove());
  document.body.appendChild(etincelle);
});

// Compteur de visiteurs (100 % authentique, garanti sur l'honneur)
const visites = Number(lire("safedrop-visites") || 0) + 1;
memoriser("safedrop-visites", visites);
document.getElementById("compteur").textContent = String(1336 + visites).padStart(6, "0");

/* ================= Liste des fichiers ================= */

// Copier le lien de téléchargement
document.querySelectorAll("[data-chemin]").forEach((bouton) => {
  bouton.addEventListener("click", async () => {
    const lien = window.location.origin + bouton.dataset.chemin;
    try {
      await navigator.clipboard.writeText(lien);
      bouton.textContent = "Lien copié";
      bouton.classList.add("copie");
    } catch {
      window.prompt("Copiez ce lien :", lien);
      return;
    }
    setTimeout(() => {
      bouton.textContent = "Copier le lien";
      bouton.classList.remove("copie");
    }, 2000);
  });
});

// Dates relatives : « il y a 5 minutes »
const relatif = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
const UNITES = [
  ["year", 31536000], ["month", 2592000], ["week", 604800],
  ["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1],
];
document.querySelectorAll("time[data-age]").forEach((el) => {
  const secondes = -Number(el.dataset.age); // négatif = dans le passé
  if (Number.isNaN(secondes)) return;
  for (const [unite, duree] of UNITES) {
    if (Math.abs(secondes) >= duree || unite === "second") {
      el.textContent = Math.abs(secondes) < 45
        ? "à l'instant"
        : relatif.format(Math.round(secondes / duree), unite);
      break;
    }
  }
});

// Après un envoi : confirmer et mettre en avant le nouveau fichier
const params = new URLSearchParams(window.location.search);
if (params.has("envoye")) {
  afficher(estGoofy()
    ? `« ${params.get("envoye")} » a été envoyé !!! Trop bien !!!`
    : `« ${params.get("envoye")} » a été envoyé.`);
  document.querySelector(".ligne")?.classList.add("nouveau");
  history.replaceState(null, "", "/");
}

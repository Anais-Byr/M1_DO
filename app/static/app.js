// SafeDrop - envoi par glisser-déposer avec progression, dates relatives, copie des liens.

const TAILLE_MAX = 10 * 1024 * 1024; // 10 Mo, comme Nginx et Flask

const form = document.getElementById("form-depot");
const sas = document.getElementById("sas");
const input = document.getElementById("fichier");
const titre = document.getElementById("sas-titre");
const detail = document.getElementById("sas-detail");
const message = document.getElementById("message");

const TEXTE_TITRE = titre.textContent;
const TEXTE_DETAIL = detail.textContent;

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
}

function echec(texte) {
  sas.classList.remove("envoi");
  sas.classList.add("erreur");
  titre.textContent = "Envoi refusé";
  detail.textContent = "Choisissez un autre fichier";
  afficher(texte, true);
  input.value = "";
}

function envoyer(fichier) {
  if (!fichier || sas.classList.contains("envoi")) return;

  reinitialiser();
  afficher("");

  if (fichier.size > TAILLE_MAX) {
    echec(`« ${fichier.name} » dépasse 10 Mo. Choisissez un fichier plus léger.`);
    return;
  }

  const donnees = new FormData();
  donnees.append("fichier", fichier);

  const requete = new XMLHttpRequest();
  requete.open("POST", form.action);

  sas.classList.add("envoi");
  titre.textContent = "Envoi en cours";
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
      titre.textContent = "Fichier envoyé";
      setTimeout(() => {
        window.location.assign("/?envoye=" + encodeURIComponent(fichier.name));
      }, 600);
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
input.addEventListener("change", () => envoyer(input.files[0]));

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
sas.addEventListener("drop", (e) => envoyer(e.dataTransfer.files[0]));

// Empêche le navigateur d'ouvrir un fichier lâché à côté du sas
["dragover", "drop"].forEach((type) =>
  window.addEventListener(type, (e) => e.preventDefault())
);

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
  afficher(`« ${params.get("envoye")} » a été envoyé.`);
  document.querySelector(".ligne")?.classList.add("nouveau");
  history.replaceState(null, "", "/");
}

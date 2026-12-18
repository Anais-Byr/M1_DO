// SafeDrop - commun à toutes les pages : bascule futur / mode 2003, étincelles, compteur.

const racine = document.documentElement;
const bascule = document.getElementById("bascule");
const mouvementsReduits = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const estGoofy = () => racine.dataset.theme === "goofy";

function memoriser(cle, valeur) {
  try { localStorage.setItem(cle, valeur); } catch (e) { /* stockage indisponible : tant pis */ }
}
function lire(cle) {
  try { return localStorage.getItem(cle); } catch (e) { return null; }
}

function appliquerTheme(theme) {
  racine.dataset.theme = theme;
  const goofy = theme === "goofy";
  bascule.textContent = goofy ? "Retour vers le futur" : "Mode 2003";
  bascule.setAttribute("aria-pressed", String(goofy));
  memoriser("safedrop-theme", theme);
  // Prévient les autres scripts de la page (ex. le bouton Valider dans depot.js)
  document.dispatchEvent(new CustomEvent("safedrop:theme", { detail: { theme } }));
}

bascule.addEventListener("click", () => appliquerTheme(estGoofy() ? "futur" : "goofy"));
appliquerTheme(estGoofy() ? "goofy" : "futur");

// Étincelles qui suivent la souris (mode 2003)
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

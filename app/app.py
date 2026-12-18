"""SafeDrop - application Flask.

Chaque utilisateur a son compte : il ne voit et ne télécharge que ses propres fichiers.
Pour partager un fichier, on donne son lien de partage (un jeton aléatoire impossible à deviner).
"""

import os
import re
import secrets
import uuid
from datetime import timedelta
from functools import wraps

import psycopg
from flask import (Flask, abort, flash, g, redirect, render_template, request,
                   send_from_directory, session, url_for)
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.utils import secure_filename

UPLOAD_DIR = "/app/uploads"

app = Flask(__name__)
app.config.update(
    MAX_CONTENT_LENGTH=10 * 1024 * 1024,      # 10 Mo, comme dans Nginx
    SECRET_KEY=os.environ["SECRET_KEY"],      # signe le cookie de session : sans elle, pas de connexion
    SESSION_COOKIE_HTTPONLY=True,             # le JavaScript de la page ne peut pas lire le cookie
    SESSION_COOKIE_SAMESITE="Lax",            # le cookie n'est pas envoyé par les formulaires d'autres sites
    SESSION_COOKIE_SECURE=os.environ.get("COOKIE_SECURE", "false") == "true",  # HTTPS uniquement en prod
    PERMANENT_SESSION_LIFETIME=timedelta(days=7),
)

IDENTIFIANT_VALIDE = re.compile(r"^[A-Za-z0-9_.-]{3,30}$")


# ---------------------------------------------------------------- Base de données

def get_db():
    """Ouvre une connexion à PostgreSQL avec les infos passées par docker-compose."""
    return psycopg.connect(
        host=os.environ["DB_HOST"],
        port=os.environ.get("DB_PORT", "5432"),
        dbname=os.environ["DB_NAME"],
        user=os.environ["DB_USER"],
        password=os.environ["DB_PASSWORD"],
    )


def init_db():
    """Crée les tables au démarrage, et ajoute les nouvelles colonnes à une base existante."""
    with get_db() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS utilisateurs (
                id                SERIAL PRIMARY KEY,
                identifiant       TEXT NOT NULL UNIQUE,
                mot_de_passe_hash TEXT NOT NULL,
                cree_le           TIMESTAMP NOT NULL DEFAULT NOW()
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS fichiers (
                id           SERIAL PRIMARY KEY,
                nom          TEXT NOT NULL,
                nom_stockage TEXT NOT NULL UNIQUE,
                taille       INTEGER NOT NULL,
                date_envoi   TIMESTAMP NOT NULL DEFAULT NOW()
            )
        """)
        # Colonnes ajoutées avec les comptes (sans effet si elles existent déjà)
        conn.execute("""
            ALTER TABLE fichiers
            ADD COLUMN IF NOT EXISTS utilisateur_id INTEGER REFERENCES utilisateurs(id) ON DELETE CASCADE
        """)
        conn.execute("ALTER TABLE fichiers ADD COLUMN IF NOT EXISTS jeton TEXT UNIQUE")


# ---------------------------------------------------------------- Sessions

@app.before_request
def charger_utilisateur():
    """Avant chaque requête : qui est connecté ? (None si personne)"""
    g.utilisateur = None
    if "utilisateur_id" in session:
        with get_db() as conn:
            row = conn.execute(
                "SELECT id, identifiant FROM utilisateurs WHERE id = %s",
                (session["utilisateur_id"],),
            ).fetchone()
        if row:
            g.utilisateur = {"id": row[0], "identifiant": row[1]}
        else:
            session.clear()  # compte supprimé entre-temps


def connexion_requise(vue):
    """Décorateur : redirige vers la page de connexion si personne n'est connecté."""
    @wraps(vue)
    def enveloppe(*args, **kwargs):
        if g.utilisateur is None:
            return redirect(url_for("connexion"))
        return vue(*args, **kwargs)
    return enveloppe


def ouvrir_session(utilisateur_id):
    session.clear()  # nouvelle session à chaque connexion
    session.permanent = True
    session["utilisateur_id"] = utilisateur_id


@app.route("/inscription", methods=["GET", "POST"])
def inscription():
    if g.utilisateur:
        return redirect(url_for("index"))

    if request.method == "POST":
        identifiant = request.form.get("identifiant", "").strip()
        mot_de_passe = request.form.get("mot_de_passe", "")

        if not IDENTIFIANT_VALIDE.match(identifiant):
            flash("L'identifiant doit faire 3 à 30 caractères : lettres, chiffres, point, tiret ou tiret bas.", "erreur")
        elif len(mot_de_passe) < 8:
            flash("Le mot de passe doit faire au moins 8 caractères.", "erreur")
        else:
            try:
                with get_db() as conn:
                    row = conn.execute(
                        "INSERT INTO utilisateurs (identifiant, mot_de_passe_hash) VALUES (%s, %s) RETURNING id",
                        (identifiant, generate_password_hash(mot_de_passe)),
                    ).fetchone()
            except psycopg.errors.UniqueViolation:
                flash("Cet identifiant est déjà pris. Choisissez-en un autre.", "erreur")
            else:
                ouvrir_session(row[0])
                return redirect(url_for("index"))

    return render_template("auth.html", mode="inscription")


@app.route("/connexion", methods=["GET", "POST"])
def connexion():
    if g.utilisateur:
        return redirect(url_for("index"))

    if request.method == "POST":
        identifiant = request.form.get("identifiant", "").strip()
        mot_de_passe = request.form.get("mot_de_passe", "")
        with get_db() as conn:
            row = conn.execute(
                "SELECT id, mot_de_passe_hash FROM utilisateurs WHERE identifiant = %s",
                (identifiant,),
            ).fetchone()
        if row and check_password_hash(row[1], mot_de_passe):
            ouvrir_session(row[0])
            return redirect(url_for("index"))
        # Même message dans les deux cas : on ne révèle pas si le compte existe
        flash("Identifiant ou mot de passe incorrect.", "erreur")

    return render_template("auth.html", mode="connexion")


@app.post("/deconnexion")
def deconnexion():
    session.clear()
    return redirect(url_for("connexion"))


# ---------------------------------------------------------------- Fichiers

def taille_lisible(octets):
    """1536 -> '1,5 Ko'."""
    if octets < 1024:
        return f"{octets} o"
    if octets < 1024 * 1024:
        return f"{octets / 1024:.1f} Ko".replace(".", ",")
    return f"{octets / 1024 / 1024:.1f} Mo".replace(".", ",")


@app.get("/")
@connexion_requise
def index():
    with get_db() as conn:
        # L'âge (en secondes) est calculé par PostgreSQL avec sa propre horloge :
        # pas de souci de fuseau horaire entre la base, l'app et le navigateur.
        rows = conn.execute("""
            SELECT id, nom, taille, date_envoi, jeton,
                   EXTRACT(EPOCH FROM (NOW()::timestamp - date_envoi))::int
            FROM fichiers
            WHERE utilisateur_id = %s
            ORDER BY date_envoi DESC
        """, (g.utilisateur["id"],)).fetchall()

    fichiers = [
        {
            "id": id_,
            "nom": nom,
            "extension": (nom.rsplit(".", 1)[1][:4] if "." in nom else "?"),
            "taille": taille_lisible(taille),
            "date_txt": date.strftime("%d/%m/%Y %H:%M"),
            "jeton": jeton,
            "age": age,
        }
        for id_, nom, taille, date, jeton, age in rows
    ]
    return render_template("index.html", fichiers=fichiers)


@app.post("/upload")
@connexion_requise
def upload():
    f = request.files.get("fichier")
    if not f or f.filename == "":
        return redirect(url_for("index"))

    nom = secure_filename(f.filename) or "fichier"  # nettoie le nom envoyé
    nom_stockage = uuid.uuid4().hex                # nom unique sur le disque
    chemin = os.path.join(UPLOAD_DIR, nom_stockage)
    f.save(chemin)

    with get_db() as conn:
        conn.execute(
            """INSERT INTO fichiers (nom, nom_stockage, taille, utilisateur_id, jeton)
               VALUES (%s, %s, %s, %s, %s)""",
            (nom, nom_stockage, os.path.getsize(chemin), g.utilisateur["id"],
             secrets.token_urlsafe(16)),  # jeton de partage : 22 caractères aléatoires
        )
    return redirect(url_for("index"))


@app.get("/download/<int:fichier_id>")
@connexion_requise
def download(fichier_id):
    """Téléchargement par le propriétaire uniquement."""
    with get_db() as conn:
        row = conn.execute(
            "SELECT nom, nom_stockage FROM fichiers WHERE id = %s AND utilisateur_id = %s",
            (fichier_id, g.utilisateur["id"]),
        ).fetchone()
    if row is None:
        abort(404)  # 404 et pas 403 : on ne dit pas aux autres que le fichier existe
    nom, nom_stockage = row
    return send_from_directory(UPLOAD_DIR, nom_stockage, as_attachment=True, download_name=nom)


@app.get("/partage/<jeton>")
def partage(jeton):
    """Lien de partage : n'importe qui ayant le lien peut télécharger, sans compte."""
    with get_db() as conn:
        row = conn.execute(
            "SELECT nom, nom_stockage FROM fichiers WHERE jeton = %s", (jeton,)
        ).fetchone()
    if row is None:
        abort(404)
    nom, nom_stockage = row
    return send_from_directory(UPLOAD_DIR, nom_stockage, as_attachment=True, download_name=nom)


@app.post("/supprimer-tout")
@connexion_requise
def supprimer_tout():
    """Supprime tous les fichiers de l'utilisateur connecté (en base et sur le disque)."""
    with get_db() as conn:
        rows = conn.execute(
            "DELETE FROM fichiers WHERE utilisateur_id = %s RETURNING nom_stockage",
            (g.utilisateur["id"],),
        ).fetchall()

    for (nom_stockage,) in rows:
        try:
            os.remove(os.path.join(UPLOAD_DIR, nom_stockage))
        except FileNotFoundError:
            pass  # déjà absent du disque : rien à faire

    n = len(rows)
    flash(f"{n} fichier{'s' if n > 1 else ''} supprimé{'s' if n > 1 else ''}.", "info")
    return redirect(url_for("index"))


@app.get("/health")
def health():
    return "ok"


init_db()

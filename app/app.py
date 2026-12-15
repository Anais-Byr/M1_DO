"""SafeDrop - application Flask (partie 2 : fichiers sur disque + infos dans PostgreSQL)."""

import os
import uuid

import psycopg
from flask import (Flask, abort, redirect, render_template, request,
                   send_from_directory, url_for)
from werkzeug.utils import secure_filename

UPLOAD_DIR = "/app/uploads"

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024  # 10 Mo, comme dans Nginx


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
    """Crée la table au démarrage si elle n'existe pas encore."""
    with get_db() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS fichiers (
                id           SERIAL PRIMARY KEY,
                nom          TEXT NOT NULL,
                nom_stockage TEXT NOT NULL UNIQUE,
                taille       INTEGER NOT NULL,
                date_envoi   TIMESTAMP NOT NULL DEFAULT NOW()
            )
        """)


def taille_lisible(octets):
    """1536 -> '1,5 Ko'."""
    if octets < 1024:
        return f"{octets} o"
    if octets < 1024 * 1024:
        return f"{octets / 1024:.1f} Ko".replace(".", ",")
    return f"{octets / 1024 / 1024:.1f} Mo".replace(".", ",")


@app.get("/")
def index():
    with get_db() as conn:
        # L'âge (en secondes) est calculé par PostgreSQL avec sa propre horloge :
        # pas de souci de fuseau horaire entre la base, l'app et le navigateur.
        rows = conn.execute("""
            SELECT id, nom, taille, date_envoi,
                   EXTRACT(EPOCH FROM (NOW()::timestamp - date_envoi))::int
            FROM fichiers ORDER BY date_envoi DESC
        """).fetchall()

    fichiers = [
        {
            "id": id_,
            "nom": nom,
            "extension": (nom.rsplit(".", 1)[1][:4] if "." in nom else "?"),
            "taille": taille_lisible(taille),
            "date_txt": date.strftime("%d/%m/%Y %H:%M"),
            "age": age,
        }
        for id_, nom, taille, date, age in rows
    ]
    return render_template("index.html", fichiers=fichiers)


@app.post("/upload")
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
            "INSERT INTO fichiers (nom, nom_stockage, taille) VALUES (%s, %s, %s)",
            (nom, nom_stockage, os.path.getsize(chemin)),
        )
    return redirect(url_for("index"))


@app.get("/download/<int:fichier_id>")
def download(fichier_id):
    with get_db() as conn:
        row = conn.execute(
            "SELECT nom, nom_stockage FROM fichiers WHERE id = %s", (fichier_id,)
        ).fetchone()
    if row is None:
        abort(404)
    nom, nom_stockage = row
    return send_from_directory(UPLOAD_DIR, nom_stockage, as_attachment=True, download_name=nom)


@app.get("/health")
def health():
    return "ok"


init_db()

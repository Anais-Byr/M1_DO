"""SafeDrop - application Flask (partie 2 : fichiers sur disque + infos dans PostgreSQL)."""

import os
import uuid

import psycopg
from flask import (Flask, abort, redirect, render_template_string, request,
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


PAGE = """
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <title>SafeDrop</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 20px; }
    table { width: 100%; border-collapse: collapse; margin-top: 24px; }
    th, td { text-align: left; padding: 8px; border-bottom: 1px solid #ddd; }
  </style>
</head>
<body>
  <h1>SafeDrop</h1>
  <form action="{{ url_for('upload') }}" method="post" enctype="multipart/form-data">
    <input type="file" name="fichier" required>
    <button type="submit">Envoyer</button>
  </form>

  <table>
    <tr><th>Fichier</th><th>Taille</th><th>Envoyé le</th><th></th></tr>
    {% for f in fichiers %}
    <tr>
      <td>{{ f[1] }}</td>
      <td>{{ (f[2] / 1024) | round(1) }} Ko</td>
      <td>{{ f[3].strftime('%d/%m/%Y %H:%M') }}</td>
      <td><a href="{{ url_for('download', fichier_id=f[0]) }}">Télécharger</a></td>
    </tr>
    {% else %}
    <tr><td colspan="4">Aucun fichier pour l'instant.</td></tr>
    {% endfor %}
  </table>
</body>
</html>
"""


@app.get("/")
def index():
    with get_db() as conn:
        fichiers = conn.execute(
            "SELECT id, nom, taille, date_envoi FROM fichiers ORDER BY date_envoi DESC"
        ).fetchall()
    return render_template_string(PAGE, fichiers=fichiers)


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

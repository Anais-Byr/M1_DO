FROM python:3.12-slim

# Pas de fichiers .pyc, logs affichés immédiatement
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# 1) Dépendances d'abord (mises en cache tant que requirements.txt ne change pas)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 2) Puis le code et le front
COPY app.py .
COPY templates/ templates/
COPY static/ static/

# 3) Utilisateur sans droits root + dossier des fichiers envoyés
RUN useradd --create-home appuser \
    && mkdir -p /app/uploads \
    && chown appuser:appuser /app/uploads
USER appuser

EXPOSE 5000

# Gunicorn : serveur web fait pour la production (le serveur intégré de Flask ne l'est pas)
CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "2", "--preload", "app:app"]

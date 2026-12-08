FROM python:3.12-slim

WORKDIR /app

# Dépendances d'abord (cache de couche).
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Utilisateur non-root (bonne pratique conteneur).
RUN useradd --create-home app && chown -R app /app
USER app

# La commande (producer.py / consumer.py) est fournie par docker-compose.
CMD ["python", "producer.py"]

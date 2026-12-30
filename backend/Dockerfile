FROM python:3.12-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

# For the backups. The same version as the database: dumps of a newer pg_dump may not restore into it.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates postgresql-common \
    && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
    && apt-get install -y --no-install-recommends postgresql-client-16 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
RUN useradd --system app
USER app

EXPOSE 5000
CMD ["sh", "-c", "flask --app wsgi:app db upgrade && exec gunicorn wsgi:app --bind 0.0.0.0:5000 --workers 2 --threads 4 --access-logfile -"]

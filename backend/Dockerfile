FROM python:3.12-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
RUN useradd --system app
USER app

EXPOSE 5000
CMD ["sh", "-c", "flask --app wsgi:app db upgrade && exec gunicorn wsgi:app --bind 0.0.0.0:5000 --workers 2 --threads 4 --access-logfile -"]

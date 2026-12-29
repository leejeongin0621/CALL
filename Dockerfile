FROM python:3.13-slim
WORKDIR /app
RUN pip install --no-cache-dir gunicorn==23.0.0
COPY server.py dal_prompt.py dal_prompt.json ./
COPY public/ ./public/
ENV HOST=0.0.0.0 PORT=8000 SURVEY_DB=/data/surveys.sqlite3
EXPOSE 8000
CMD ["sh", "-c", "exec gunicorn --bind 0.0.0.0:\"$PORT\" --threads 8 --timeout 45 server:application"]

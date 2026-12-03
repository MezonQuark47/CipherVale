# Ciphervale bot service for a Hugging Face Docker Space (free "CPU basic": 2 vCPU, 16 GB RAM).
# The Space only holds this file and README.md; the code is cloned from the public GitHub repo.
FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
# Rebuild whenever main moves (the file changes with every commit).
ADD https://api.github.com/repos/mezonquark47/ciphervale/git/refs/heads/main /tmp/main.json
RUN git clone --depth 1 https://github.com/mezonquark47/ciphervale.git repo

WORKDIR /app/repo/bots
RUN npm ci && chown -R 1000:1000 /app

# Spaces run the container as uid 1000 and route traffic to app_port.
USER 1000
ENV PORT=7860
EXPOSE 7860
CMD ["npm", "run", "serve"]

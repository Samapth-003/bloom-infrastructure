FROM node:24-slim
WORKDIR /app
COPY package.json bloom.js ./
COPY gateway ./gateway
COPY docs ./docs
RUN mkdir /state && chown node:node /state
ENV NODE_ENV=production BIND=0.0.0.0 PORT=8300 STATE=/state
USER node
VOLUME /state
EXPOSE 8300
HEALTHCHECK --interval=30s --timeout=5s CMD ["node", "-e", "fetch('http://127.0.0.1:8300/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "bloom.js", "start", "--no-open"]
